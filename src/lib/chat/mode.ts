/**
 * Turn execution mode — Plan vs Execute, and Execute's auto vs ask-first.
 *
 * Sent from the composer as `body.mode` on /api/chat and persisted per
 * conversation. The mode changes agent behavior on the server, not just the
 * prompt:
 *
 *  - **plan**: the agent only gets READ tools (the same `readTools` branch used
 *    when no GitHub token is present) plus a planning instruction, so it is
 *    physically unable to write — not merely asked not to. No sandbox starts.
 *  - **execute/auto**: full read+write tool set, no confirmation.
 *  - **execute/ask**: full tool set, but every write tool gets
 *    `needsApproval: true` so the SDK emits an approval request and never runs
 *    the tool's `execute` until the user approves in the UI.
 */
export type AgentPhaseMode = "plan" | "execute";
export type ExecApprovalMode = "auto" | "ask";

export type TurnMode = {
  phase: AgentPhaseMode;
  exec: ExecApprovalMode;
};

/** Default when a conversation has no stored mode: execute + auto (unchanged behavior). */
export const DEFAULT_TURN_MODE: TurnMode = { phase: "execute", exec: "auto" };

/** Repo-write tools that ALWAYS need approval in "ask" mode. */
export const REPO_WRITE_TOOL_NAMES = new Set([
  "write_file",
  "write_files",
  "edit_file",
  "delete_file",
  "create_pull_request",
]);

/** Sandbox execution + write tools — gated only when the command looks risky. */
export const SANDBOX_TOOL_NAMES = new Set([
  "run_command",
  "execute_code",
  "sandbox_write_file",
  "sandbox_write_files",
]);

/** Tool names that mutate state and therefore need approval in "ask" mode. */
export const WRITE_TOOL_NAMES = new Set([
  ...REPO_WRITE_TOOL_NAMES,
  ...SANDBOX_TOOL_NAMES,
]);

/**
 * Shell patterns that always mark a sandbox command as risky (mutating, network,
 * code execution, environment dump, redirection, or shell expansion).
 */
const RISKY_COMMAND_PATTERNS = [
  /\brm\b/, /\bmv\b/, /\bcp\b/, /\bmkdir\b/, /\btouch\b/, /\bchmod\b/, /\bchown\b/,
  /\bgit\b[\s\S]*\b(push|commit|merge|rebase|reset|checkout|switch|restore|clean|apply|am|tag|remote|config|branch\s+-[dDmM]|stash\s+(drop|clear|pop|apply))\b/,
  /\bnpm\s+(install|i|ci|uninstall|remove|update|publish|link|exec)\b/,
  /\byarn\s+(add|remove|install|publish|dlx)\b/, /\bpnpm\s+(add|remove|install|publish|dlx)\b/,
  /\bpip3?\s+install\b/, /\bapt(-get)?\s+(install|remove|purge)\b/,
  /\bcurl\b/, /\bwget\b/, /\bnc\b/, /\bncat\b/, /\bsocat\b/, /\bssh\b/, /\bscp\b/, /\brsync\b/,
  /\bnode\b/, /\bpython3?\b/, /\btsx\b/, /\bts-node\b/, /\bperl\b/, /\bruby\b/, /\bphp\b/,
  /\b(sh|bash|zsh|dash|ksh)\b/, /\beval\b/, /\bexec\b/, /\benv\b/, /\bprintenv\b/, /\bexport\b/,
  /\bsed\b[\s\S]*\s-i\b/,
  /\bfind\b[\s\S]*\s-(exec|execdir|ok|okdir|delete|fprint|fls)\b/,
  />\s*[^|]|>>|<|\$\(|`|<\(|>\(|[\r\n]/,
  /\btee\b/, /\bdd\b/, /\bkill\b/, /\bpkill\b/, /\bshutdown\b/, /\breboot\b/,
  /\bwrite_file\b|\bdeploy\b/,
];

const SAFE_READONLY_COMMANDS = new Set([
  "ls", "cat", "head", "tail", "wc", "pwd", "whoami", "uname", "date",
  "stat", "file", "du", "df", "which", "echo", "grep", "egrep", "fgrep",
  "rg", "sort", "uniq", "cut", "tr", "diff", "find",
]);

const SAFE_GIT_SUBCOMMANDS = new Set([
  "status", "diff", "log", "show", "rev-parse", "ls-files", "blame",
  "shortlog", "describe",
]);

function isSafeSingleReadOnlySegment(segment: string): boolean {
  const trimmed = segment.trim();
  if (!trimmed) return false;
  const tokens = trimmed.split(/\s+/);
  const bin = tokens[0];

  if (bin === "git") {
    let i = 1;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok === "-C" || tok === "-c" || tok === "--git-dir" || tok === "--work-tree") {
        i += 2;
        continue;
      }
      if (tok === "--no-pager" || tok === "-P" || tok === "--bare") {
        i += 1;
        continue;
      }
      if (tok.startsWith("-")) return false;
      return SAFE_GIT_SUBCOMMANDS.has(tok);
    }
    return false;
  }

  return SAFE_READONLY_COMMANDS.has(bin);
}

/**
 * True when a sandbox command looks mutating, unsafe, or outside the strict
 * read-only command allowlist. Unknown binaries and chained control operators
 * (`;`, `&&`, `||`) require explicit approval in Ask-first mode.
 */
export function isRiskyCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return true;
  if (RISKY_COMMAND_PATTERNS.some((re) => re.test(trimmed))) return true;
  if (/[;&]/.test(trimmed)) return true;

  const segments = trimmed.split("|");
  return !segments.every(isSafeSingleReadOnlySegment);
}

function approvalKey(toolName: string, input: unknown): string {
  try {
    return `${toolName}:${JSON.stringify(input ?? null)}`;
  } catch {
    return `${toolName}:[unserializable]`;
  }
}

/**
 * True if this tool invocation inherently requires explicit user approval in
 * "ask" mode (ignoring any prior approval memory).
 */
export function requiresApproval(toolName: string, input: unknown): boolean {
  if (REPO_WRITE_TOOL_NAMES.has(toolName)) return true;
  if (!SANDBOX_TOOL_NAMES.has(toolName)) return false;
  if (toolName === "run_command") {
    const cmd =
      input && typeof input === "object" && "command" in input
        ? String((input as { command?: unknown }).command ?? "")
        : "";
    return isRiskyCommand(cmd);
  }
  return true;
}

/**
 * Per-turn approval memory for ask-first mode.
 *
 * Security invariant:
 *  - Read-only `run_command` executions (where `requiresApproval` is false)
 *    NEVER record approval.
 *  - Approving one risky command or file write NEVER blanket-approves
 *    subsequent calls with different inputs/paths. Only identical exact-input
 *    replays of an already-approved sandbox call may skip re-prompting.
 *  - Repo-write tools always prompt on every call.
 */
export function makeApprovalDecider() {
  const approvedSandboxInputs = new Set<string>();

  function needsApproval(toolName: string, input: unknown): boolean {
    if (!requiresApproval(toolName, input)) return false;
    if (REPO_WRITE_TOOL_NAMES.has(toolName)) return true;
    return !approvedSandboxInputs.has(approvalKey(toolName, input));
  }

  function recordApproval(toolName: string, input: unknown) {
    if (!SANDBOX_TOOL_NAMES.has(toolName) || REPO_WRITE_TOOL_NAMES.has(toolName)) {
      return;
    }
    if (!requiresApproval(toolName, input)) {
      return;
    }
    approvedSandboxInputs.add(approvalKey(toolName, input));
  }

  return { needsApproval, recordApproval };
}

/** Parse an untrusted /api/chat body.mode into a TurnMode, falling back to default. */
export function parseTurnMode(raw: unknown): TurnMode {
  if (!raw || typeof raw !== "object") return DEFAULT_TURN_MODE;
  const o = raw as Record<string, unknown>;
  const phase: AgentPhaseMode = o.phase === "plan" ? "plan" : "execute";
  const exec: ExecApprovalMode = o.exec === "ask" ? "ask" : "auto";
  return { phase, exec };
}

/**
 * Ask-first gate. In "ask" mode each write tool gets a `needsApproval` function:
 *  - Read-only `run_command` calls pass silently without poisoning approval memory.
 *  - Risky `run_command` calls, `execute_code`, `sandbox_write_file*`, and all
 *    repo-write tools require explicit user approval.
 *  - Only exact-input replays of an explicitly approved sandbox call bypass
 *    re-prompting in the same turn.
 */
export function gateWriteToolsForApproval<T extends Record<string, unknown>>(
  tools: T,
  exec: ExecApprovalMode,
): T {
  if (exec !== "ask") return tools;
  const decider = makeApprovalDecider();
  const out: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(tools)) {
    if (WRITE_TOOL_NAMES.has(name) && def && typeof def === "object") {
      const original = def as {
        execute?: (input: unknown, opts?: unknown) => unknown;
      };
      out[name] = {
        ...(def as object),
        needsApproval: (input: unknown) => decider.needsApproval(name, input),
        ...(original.execute
          ? {
              execute: async (input: unknown, opts?: unknown) => {
                // Only record approval when this exact call actually required
                // approval (meaning the SDK only reached execute post-approval).
                if (requiresApproval(name, input)) {
                  decider.recordApproval(name, input);
                }
                return original.execute!(input, opts);
              },
            }
          : {}),
      };
    } else {
      out[name] = def;
    }
  }
  return out as T;
}
