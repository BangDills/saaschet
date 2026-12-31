import crypto from "crypto";
import { tool, jsonSchema } from "ai";
import type { Sandbox } from "@daytona/sdk";
// Relative, not "@/...": sandbox-heal.selfcheck.ts imports this module and
// `npm test` runs selfchecks through tsx, where no existing selfcheck exercises
// the tsconfig path alias.
import { createLogger } from "../logger";

const sandboxLog = createLogger("sandbox");

const REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/** Single-quote a string safely for POSIX shells. */
export function shellQuote(value: string): string {
  if (value.includes("\0")) {
    throw new Error("Null byte is not allowed in shell argument");
  }
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/** Strict GitHub `owner/repo` validator (rejects shell metacharacters, flags, and traversal). */
export function validateRepoSlug(slug: string): {
  owner: string;
  repo: string;
  normalized: string;
} {
  const trimmed = slug.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed) || /\s/.test(trimmed)) {
    throw new Error("Invalid repository slug");
  }
  const parts = trimmed.split("/");
  if (parts.length !== 2) {
    throw new Error("Repository slug must be in 'owner/repo' format");
  }
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  for (const seg of [owner, repo]) {
    if (
      !REPO_SEGMENT_RE.test(seg) ||
      seg === "." ||
      seg === ".." ||
      seg.startsWith("-")
    ) {
      throw new Error("Invalid repository owner or name");
    }
  }
  return { owner, repo, normalized: `${owner}/${repo}` };
}

/** Validate and normalize a path strictly inside `workspace/repo`. */
export function resolveSandboxRepoPath(
  rawPath: string,
  opts?: { allowEmpty?: boolean; forbidGitInternal?: boolean },
): string {
  if (typeof rawPath !== "string") {
    throw new Error("Path must be a string");
  }
  if (CONTROL_CHAR_RE.test(rawPath) || rawPath.includes("\\")) {
    throw new Error("Invalid characters in sandbox path");
  }
  const trimmed = rawPath.trim();
  if (trimmed === "" || trimmed === ".") {
    if (opts?.allowEmpty) return "workspace/repo";
    throw new Error("Path is required");
  }
  if (trimmed.startsWith("/") || trimmed.startsWith("~")) {
    throw new Error("Absolute or home-relative paths are not allowed");
  }
  const segments = trimmed.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error("Path traversal is not allowed");
    }
  }
  if (opts?.forbidGitInternal && segments[0] === ".git") {
    throw new Error("Modifying .git internals is not allowed");
  }
  return `workspace/repo/${segments.join("/")}`;
}

/** Validate optional `cwd` for `run_command` so it stays within `workspace/repo`. */
export function validateSandboxCwd(rawCwd?: string): string {
  if (!rawCwd) return "workspace/repo";
  const trimmed = rawCwd.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "workspace/repo") {
    return "workspace/repo";
  }
  if (trimmed.startsWith("workspace/repo/")) {
    return resolveSandboxRepoPath(trimmed.slice("workspace/repo/".length), {
      allowEmpty: true,
    });
  }
  return resolveSandboxRepoPath(trimmed, { allowEmpty: true });
}

/**
 * Context for sandbox tools — the sandbox instance is created in the
 * chat route and shared across the agent's multi-step loop.
 *
 * Mutable on purpose: `sandbox` is replaced in place when a lost sandbox is
 * healed, and the chat route holds this same object by reference so its cleanup
 * deletes whichever sandbox is current rather than a dead id.
 */
export type SandboxContext = {
  /**
   * The live sandbox, or null until something actually needs one.
   *
   * Provisioning used to happen up front for every agent turn. Measured in
   * production, a code review of a 4-file repo held a 2 vCPU / 4 GB box for
   * 219.7s and never issued a single command against it: the reply was built
   * entirely from the GitHub read tools, and the absence of any clone line in
   * the logs proved no sandbox tool ran. Turns that only read — review,
   * explain, audit — are a large share of agent usage and none of them need a
   * machine. So the box is now started on first use; see ensureSandbox.
   */
  sandbox: Sandbox | null;
  /** "owner/repo" for git clone */
  repoSlug: string;
  /** GitHub token for private repo cloning */
  githubToken: string;
  /** Whether the repo has been cloned into the sandbox already */
  repoCloned: boolean;
  /** Mutex: in-flight clone promise to prevent concurrent clones */
  _clonePromise?: Promise<void>;
  /**
   * Create a replacement sandbox. Supplied by the chat route; when absent,
   * a lost sandbox simply fails the turn as it did before.
   */
  provisionSandbox?: () => Promise<Sandbox>;
  /**
   * Told the id of the sandbox that died and the one that replaced it, so the
   * route can retarget its cleanup and tombstone the corpse.
   */
  onSandboxReplaced?: (next: Sandbox, deadId: string) => void;
  /**
   * Told about the sandbox created on first use.
   *
   * Not optional in practice: the route deletes whatever id it is holding, so
   * a sandbox it never learned about is never cleaned up and simply bills
   * until Daytona reaps it. That exact bug already happened once here with
   * onSandboxReplaced — a leak is silent, nothing fails, nothing logs red.
   */
  onSandboxCreated?: (sandbox: Sandbox) => void;
  /** Mutex: in-flight first provision, so parallel tool calls start one box. */
  _provisioning?: Promise<void>;
  /** Mutex: in-flight heal, so parallel tool calls recreate once, not N times. */
  _healing?: Promise<void>;
  /** A sandbox has already been replaced this turn; never heal twice. */
  _healed?: boolean;
};

/**
 * Did this error mean the sandbox itself is gone?
 *
 * Deliberately narrow. A clean 404 means the request never reached a container,
 * so the command did not run and replaying it is safe. A sandbox that dies
 * mid-command surfaces as a connection reset or timeout instead — replaying
 * that could execute side effects twice (a push, a migration), so it is left
 * to fail.
 */
export function isSandboxGone(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { statusCode?: number; errorCode?: string; message?: string };
  if (e.statusCode === 404 || e.errorCode === "NOT_FOUND") return true;
  const message = typeof e.message === "string" ? e.message.toLowerCase() : "";
  return message.includes("sandbox") && message.includes("not found");
}

/**
 * Swap in a replacement sandbox — at most once per turn.
 *
 * Provisioning ONLY. Re-cloning deliberately happens outside this mutex,
 * because the clone issues its own commands through execCommand: cloning in
 * here would mean a caller that fails mid-clone re-enters healSandbox, finds
 * the in-flight `_healing` promise, and awaits the very promise it is already
 * running inside — a deadlock. A short mutex also lets concurrent tool calls
 * wait only for the provision and then share one clone via ensureCloned.
 */
export async function healSandbox(ctx: SandboxContext): Promise<void> {
  if (ctx._healing) {
    await ctx._healing;
    return;
  }
  if (!ctx.provisionSandbox) {
    throw new Error("sandbox is gone and no provisioner was supplied");
  }
  if (ctx._healed) {
    throw new Error("sandbox was lost twice in one turn — not retrying again");
  }

  // Unreachable in practice — a command can only report 404 against a sandbox
  // that existed a moment ago — but the field is nullable now, and silently
  // treating "never started" as "died" would hide a real ordering bug.
  if (!ctx.sandbox) {
    throw new Error("cannot heal a sandbox that was never provisioned");
  }

  const deadId = ctx.sandbox.id;
  ctx._healing = (async () => {
    sandboxLog.warn("sandbox vanished — provisioning a replacement", { deadSandboxId: deadId });
    const next = await ctx.provisionSandbox!();
    ctx.sandbox = next;
    // A fresh sandbox is empty, so the repo has to be cloned into it again.
    ctx.repoCloned = false;
    ctx._clonePromise = undefined;
    ctx._healed = true;
    ctx.onSandboxReplaced?.(next, deadId);
    sandboxLog.info("sandbox replaced", { deadSandboxId: deadId, sandboxId: next.id });
  })().finally(() => {
    ctx._healing = undefined;
  });

  await ctx._healing;
}

/**
 * Single choke point for every command this module runs in the sandbox.
 *
 * Routing all 18 call sites through here is what makes healing possible at all:
 * the sandbox reference lives on ctx, so a replacement is picked up by whatever
 * runs next without threading a new handle through every tool.
 */
/**
 * Start the sandbox if this turn has not needed one until now.
 *
 * Provisioning ONLY, and deliberately never cloning — the same split
 * healSandbox uses, for the same reason. cloneRepo issues its commands through
 * execCommand, which calls this function, so cloning inside the mutex would
 * have the clone await the very promise it is running inside.
 *
 * The mutex matters because tool calls can arrive in parallel: without it two
 * callers both see null, both provision, and one machine is orphaned with
 * nothing holding its id.
 */
export async function ensureSandbox(ctx: SandboxContext): Promise<Sandbox> {
  if (ctx.sandbox) return ctx.sandbox;

  if (ctx._provisioning) {
    await ctx._provisioning;
    if (!ctx.sandbox) throw new Error("sandbox provisioning failed");
    return ctx.sandbox;
  }

  if (!ctx.provisionSandbox) {
    throw new Error("no sandbox and no provisioner was supplied");
  }

  ctx._provisioning = (async () => {
    sandboxLog.info("first sandbox tool call — starting a sandbox");
    const next = await ctx.provisionSandbox!();
    ctx.sandbox = next;
    // Tell the route before anything can throw. It deletes the id it holds, so
    // a sandbox it never heard about would run until Daytona reaps it.
    ctx.onSandboxCreated?.(next);
  })().finally(() => {
    // Cleared either way: a failed provision must be retryable rather than
    // leaving every later caller awaiting a rejected promise.
    ctx._provisioning = undefined;
  });

  await ctx._provisioning;
  if (!ctx.sandbox) throw new Error("sandbox provisioning failed");
  return ctx.sandbox;
}

export async function execCommand(
  ctx: SandboxContext,
  command: string,
  cwd?: string,
  env?: Record<string, string>,
  timeoutSec?: number,
) {
  const sandbox = await ensureSandbox(ctx);

  try {
    return await sandbox.process.executeCommand(command, cwd, env, timeoutSec);
  } catch (err) {
    if (!isSandboxGone(err)) throw err;

    await healSandbox(ctx);
    // Re-clone here rather than inside healSandbox — see the deadlock note
    // there. By this point `_healing` has settled, so a clone that loses the
    // sandbox again reaches the `_healed` guard and throws instead of looping.
    await ensureCloned(ctx);

    // Deliberately re-read from ctx: healSandbox swapped in a different box,
    // so the local `sandbox` above is the corpse.
    return await ctx.sandbox!.process.executeCommand(command, cwd, env, timeoutSec);
  }
}

function schema<T>(s: object) {
  return jsonSchema<T>(s as never);
}

const MAX_OUTPUT = 8_000;

function truncate(s: string, max = MAX_OUTPUT): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n\n… [truncated, ${s.length - max} chars omitted]`;
}

/**
 * Standard tool result contract. Every sandbox tool returns this shape so the
 * model can't infer success from prose — it must read `success`. `stage` makes
 * the workflow traceable; `error` is present only on failure. Field additions
 * are additive (old fields like `output`/`exitCode` are kept where they were).
 */
type ToolResult = {
  success: boolean;
  stage: string;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  error?: string;
  data?: unknown;
  metadata?: Record<string, unknown>;
};

/**
 * Run a shell command in the sandbox with stdout/stderr SPLIT and an explicit
 * exit code. We wrap the command so its streams go to temp files, then print a
 * sentinel `__EXIT__:<code>` on stdout that we parse — this is the only way to
 * get a reliable exit code and separated streams from Daytona's executeCommand
 * (which otherwise merges them into `result`).
 *
 * Never throws: any exception becomes { success:false, exitCode:-1, error }.
 */
async function runStructured(
  ctx: SandboxContext,
  command: string,
  cwd: string | undefined,
  timeout: number,
  stage: string,
): Promise<ToolResult> {
  const startedAt = Date.now();
  let safeCwd: string;
  try {
    safeCwd = validateSandboxCwd(cwd);
  } catch (err) {
    return {
      success: false,
      stage,
      exitCode: -1,
      error: err instanceof Error ? err.message : "Invalid working directory",
      metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt },
    };
  }
  const runId = crypto.randomUUID();
  const outFile = `/tmp/_celiuz_out_${runId}`;
  const errFile = `/tmp/_celiuz_err_${runId}`;
  // Newline before `)` prevents a trailing `# comment` in `command` from
  // swallowing the closing subshell delimiter.
  const wrapped = `(\n${command}\n) 1>${outFile} 2>${errFile}; echo "__EXIT__:$?"`;
  try {
    const resp = await execCommand(
      ctx,
      wrapped,
      safeCwd,
      undefined,
      timeout,
    );
    const combined = resp.result || "";
    const m = combined.match(/__EXIT__:(-?\d+)\s*$/);
    const exitCode = m ? Number(m[1]) : resp.exitCode;
    let stdout = "";
    let stderr = "";
    try {
      const o = await execCommand(ctx, `cat -- ${shellQuote(outFile)} 2>/dev/null`);
      stdout = o.result || "";
    } catch {
      /* ignore */
    }
    try {
      const e = await execCommand(ctx, `cat -- ${shellQuote(errFile)} 2>/dev/null`);
      stderr = e.result || "";
    } catch {
      /* ignore */
    }
    try {
      await execCommand(ctx, `rm -f -- ${shellQuote(outFile)} ${shellQuote(errFile)}`);
    } catch {
      /* best-effort cleanup */
    }
    const success = exitCode === 0;
    return {
      success,
      stage,
      exitCode,
      stdout: truncate(stdout),
      stderr: truncate(stderr),
      ...(success ? {} : { error: truncate(stderr || stdout || `Command exited ${exitCode}`) }),
      metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt },
    } as ToolResult & { output?: string };
  } catch (err) {
    try {
      await execCommand(ctx, `rm -f -- ${shellQuote(outFile)} ${shellQuote(errFile)}`);
    } catch {
      /* best-effort cleanup */
    }
    return {
      success: false,
      stage,
      exitCode: -1,
      error: err instanceof Error ? err.message : String(err),
      metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt },
    };
  }
}

/**
 * Creates agent tools that execute inside a sandbox.
 */
export function createSandboxTools(ctx: SandboxContext) {
  return {
    run_command: tool({
      description:
        "Execute a shell command inside the sandbox environment. " +
        "Use this to run build commands (npm install, npm test), " +
        "check output, list files, or any other terminal operation. " +
        "The repo is cloned at workspace/repo.",
      inputSchema: schema<{
        command: string;
        cwd?: string;
        timeout?: number;
      }>({
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "Shell command to execute (e.g. 'npm test', 'ls -la').",
          },
          cwd: {
            type: "string",
            description:
              "Working directory relative to sandbox root. " +
              "Default: workspace/repo (the cloned repo).",
          },
          timeout: {
            type: "number",
            description: "Timeout in seconds. Default: 30.",
          },
        },
        required: ["command"],
        additionalProperties: false,
      }),
      execute: async ({
        command,
        cwd,
        timeout,
      }: {
        command: string;
        cwd?: string;
        timeout?: number;
      }) => {
        await ensureCloned(ctx);
        const result = await runStructured(
          ctx,
          command,
          cwd,
          timeout || 30,
          "run_command",
        );
        // Keep legacy `output` field for backward compatibility.
        return { ...result, output: result.stdout ?? result.error ?? "" };
      },
    }),

    execute_code: tool({
      description:
        "Execute a code snippet directly in the sandbox. " +
        "Supports TypeScript. Good for quick scripts or testing logic.",
      inputSchema: schema<{
        code: string;
        timeout?: number;
      }>({
        type: "object",
        properties: {
          code: {
            type: "string",
            description: "The code to execute.",
          },
          timeout: {
            type: "number",
            description: "Timeout in seconds. Default: 15.",
          },
        },
        required: ["code"],
        additionalProperties: false,
      }),
      execute: async ({
        code,
        timeout,
      }: {
        code: string;
        timeout?: number;
      }) => {
        const startedAt = Date.now();
        try {
          // codeRun bypasses execCommand, so this is the one call site that has
          // to reach for the sandbox itself. It was already outside the healing
          // path for the same reason; a null sandbox would now fault here too.
          // No ensureCloned: running a snippet never needed the repo, and that
          // stays true.
          const sandbox = await ensureSandbox(ctx);
          const response = await sandbox.process.codeRun(
            code,
            undefined,
            timeout || 15,
          );
          const exitCode = response.exitCode;
          const stdout = truncate(response.result || "");
          const success = exitCode === 0;
          return {
            success,
            stage: "execute_code",
            exitCode,
            stdout,
            stderr: "",
            ...(success ? {} : { error: stdout || `Code exited ${exitCode}` }),
            output: stdout, // legacy field
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt },
          } as ToolResult & { output: string };
        } catch (err) {
          return {
            success: false,
            stage: "execute_code",
            exitCode: -1,
            error: err instanceof Error ? err.message : String(err),
            output: "",
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt },
          } as ToolResult & { output: string };
        }
      },
    }),

    sandbox_read_file: tool({
      description:
        "Read the contents of a file from the sandbox filesystem. " +
        "Path is relative to the repo root (workspace/repo/).",
      inputSchema: schema<{ path: string }>({
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "File path relative to repo root.",
          },
        },
        required: ["path"],
        additionalProperties: false,
      }),
      execute: async ({ path }: { path: string }) => {
        await ensureCloned(ctx);
        const startedAt = Date.now();
        try {
          const fullPath = resolveSandboxRepoPath(path);
          const response = await execCommand(
            ctx,
            `cat -- ${shellQuote(fullPath)}`,
          );
          if (response.exitCode !== 0) {
            return {
              success: false,
              stage: "sandbox_read_file",
              exitCode: response.exitCode,
              error: `File not found or unreadable: ${path}`,
              content: "",
              metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
            } as ToolResult & { content: string };
          }
          return {
            success: true,
            stage: "sandbox_read_file",
            exitCode: 0,
            content: truncate(response.result || ""),
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
          } as ToolResult & { content: string };
        } catch (err) {
          return {
            success: false,
            stage: "sandbox_read_file",
            exitCode: -1,
            error: `Failed to read ${path}: ${err instanceof Error ? err.message : String(err)}`,
            content: "",
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
          } as ToolResult & { content: string };
        }
      },
    }),

    sandbox_write_file: tool({
      description:
        "Write content to a file in the sandbox filesystem. " +
        "Creates the file if it doesn't exist. " +
        "Path is relative to the repo root (workspace/repo/). " +
        "For writing MULTIPLE files at once, prefer sandbox_write_files instead.",
      inputSchema: schema<{ path: string; content: string }>({
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "File path relative to repo root.",
          },
          content: {
            type: "string",
            description: "File content to write.",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      }),
      execute: async ({ path, content }: { path: string; content: string }) => {
        await ensureCloned(ctx);
        const startedAt = Date.now();
        try {
          const fullPath = resolveSandboxRepoPath(path, { forbidGitInternal: true });
          const dir = fullPath.substring(0, fullPath.lastIndexOf("/"));
          if (dir) {
            const mkdirRes = await execCommand(ctx, `mkdir -p -- ${shellQuote(dir)}`);
            if (mkdirRes.exitCode !== 0) {
              return {
                success: false,
                stage: "sandbox_write_file",
                exitCode: mkdirRes.exitCode,
                error: `Failed to create directory ${dir}: ${truncate(mkdirRes.result || "")}`,
                path,
                metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
              } as ToolResult & { path: string };
            }
          }
          // Use base64 + single-quoted POSIX printf to safely transfer arbitrary content
          const b64 = Buffer.from(content).toString("base64");
          const writeRes = await execCommand(
            ctx,
            `printf '%s' ${shellQuote(b64)} | base64 -d > ${shellQuote(fullPath)}`,
          );
          if (writeRes.exitCode !== 0) {
            return {
              success: false,
              stage: "sandbox_write_file",
              exitCode: writeRes.exitCode,
              error: `Failed to write ${path}: ${truncate(writeRes.result || "")}`,
              path,
              metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
            } as ToolResult & { path: string };
          }
          return {
            success: true,
            stage: "sandbox_write_file",
            exitCode: 0,
            path,
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
          } as ToolResult & { path: string };
        } catch (err) {
          return {
            success: false,
            stage: "sandbox_write_file",
            exitCode: -1,
            error: `Failed to write ${path}: ${err instanceof Error ? err.message : String(err)}`,
            path,
            metadata: { durationMs: Date.now() - startedAt, timestamp: startedAt, path },
          } as ToolResult & { path: string };
        }
      },
    }),

    sandbox_write_files: tool({
      description:
        "Write MULTIPLE files in a SINGLE tool call. " +
        "Much faster than calling sandbox_write_file repeatedly. " +
        "Use this whenever you need to create 2+ files (e.g. scaffolding a project). " +
        "Each file has a path (relative to repo root) and content.",
      inputSchema: schema<{
        files: { path: string; content: string }[];
      }>({
        type: "object",
        properties: {
          files: {
            type: "array",
            description: "Array of files to write.",
            items: {
              type: "object",
              properties: {
                path: {
                  type: "string",
                  description: "File path relative to repo root.",
                },
                content: {
                  type: "string",
                  description: "File content to write.",
                },
              },
              required: ["path", "content"],
            },
          },
        },
        required: ["files"],
        additionalProperties: false,
      }),
      execute: async ({
        files,
      }: {
        files: { path: string; content: string }[];
      }) => {
        await ensureCloned(ctx);

        const results: { path: string; success: boolean; error?: string }[] = [];

        // Write all files in parallel for maximum speed
        await Promise.all(
          files.map(async ({ path, content }) => {
            try {
              const fullPath = resolveSandboxRepoPath(path, { forbidGitInternal: true });
              const dir = fullPath.substring(0, fullPath.lastIndexOf("/"));
              if (dir) {
                const mkdirRes = await execCommand(ctx, `mkdir -p -- ${shellQuote(dir)}`);
                if (mkdirRes.exitCode !== 0) {
                  results.push({
                    path,
                    success: false,
                    error: `Failed to create directory ${dir}: ${truncate(mkdirRes.result || "")}`,
                  });
                  return;
                }
              }
              const b64 = Buffer.from(content).toString("base64");
              const writeRes = await execCommand(
                ctx,
                `printf '%s' ${shellQuote(b64)} | base64 -d > ${shellQuote(fullPath)}`,
              );
              if (writeRes.exitCode !== 0) {
                results.push({
                  path,
                  success: false,
                  error: `Failed to write ${path}: ${truncate(writeRes.result || "")}`,
                });
                return;
              }
              results.push({ path, success: true });
            } catch (err) {
              results.push({
                path,
                success: false,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }),
        );

        const ok = results.filter((r) => r.success).length;
        const fail = results.filter((r) => !r.success).length;
        return {
          summary: `${ok} written, ${fail} failed`,
          files: results,
        };
      },
    }),

    sandbox_list_files: tool({
      description:
        "List files and directories in the sandbox filesystem. " +
        "Path is relative to the repo root.",
      inputSchema: schema<{ path?: string }>({
        type: "object",
        properties: {
          path: {
            type: "string",
            description:
              "Directory path relative to repo root. Default: '.' (root).",
          },
        },
        additionalProperties: false,
      }),
      execute: async ({ path }: { path?: string }) => {
        await ensureCloned(ctx);
        try {
          const dir = resolveSandboxRepoPath(path ?? "", { allowEmpty: true });
          const response = await execCommand(
            ctx,
            `find ${shellQuote(dir)} -maxdepth 2 -not -path '*/node_modules/*' -not -path '*/.git/*' | head -100`,
          );
          return { files: response.result || "" };
        } catch (err) {
          return {
            error: `Failed to list: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    report_state: tool({
      description:
        "Report the SEMANTIC context of the current task. Call this once at the " +
        "end of a turn so the UI can show relevant next-step actions. Send ONLY " +
        "semantic info — do NOT report success/failure/exitCode/tool status; the " +
        "orchestrator derives those from actual tool results. Be honest and concise.",
      inputSchema: schema<{
        taskType: string;
        objective: string;
        summary: string;
      }>({
        type: "object",
        properties: {
          taskType: {
            type: "string",
            description:
              "Category of work: 'audit', 'ui', 'debugging', 'git', 'deploy', " +
              "'feature', 'refactor', 'test', 'docs', or a short custom label. " +
              "Describes WHAT kind of task, not whether it succeeded.",
          },
          objective: {
            type: "string",
            description: "The user's actual goal for this task (one sentence).",
          },
          summary: {
            type: "string",
            description: "What you did / found this turn (1-2 sentences, factual).",
          },
        },
        required: ["taskType", "objective", "summary"],
        additionalProperties: false,
      }),
      execute: async ({
        taskType,
        objective,
        summary,
      }: {
        taskType: string;
        objective: string;
        summary: string;
      }) => {
        // Same contract as the GitHub agent's report_state. LLM provides only
        // semantic context; the orchestrator merges execution-derived status.
        return {
          success: true,
          stage: "report_state",
          taskType,
          objective,
          summary,
        };
      },
    }),
  };
}

/**
 * Ensure the repo is cloned exactly once — concurrent callers wait on the
 * same in-flight promise instead of spawning duplicate `git clone` processes.
 */
async function ensureCloned(ctx: SandboxContext): Promise<void> {
  if (ctx.repoCloned) return;

  // If another tool call already started cloning, piggy-back on that promise.
  if (ctx._clonePromise) {
    await ctx._clonePromise;
    return;
  }

  // We are the first caller — start the clone and store the promise so
  // concurrent callers can await the same work.
  ctx._clonePromise = cloneRepo(ctx).finally(() => {
    // Clear the mutex so that a failed clone can be retried on the next call.
    if (!ctx.repoCloned) {
      ctx._clonePromise = undefined;
    }
  });

  await ctx._clonePromise;
}

/**
 * Clone the user's repo into the sandbox on first use.
 */
async function cloneRepo(ctx: SandboxContext): Promise<void> {
  const { owner, repo, normalized } = validateRepoSlug(ctx.repoSlug);

  // Clean token check: detect if token is empty, undefined, or string literal "undefined"/"null"
  const cleanToken = (ctx.githubToken || "").trim();
  const hasValidToken =
    cleanToken !== "" &&
    cleanToken !== "undefined" &&
    cleanToken !== "null";

  const publicCloneUrl = `https://github.com/${owner}/${repo}.git`;
  const basicAuth = hasValidToken
    ? Buffer.from(`x-access-token:${cleanToken}`).toString("base64")
    : "";
  // Pass credentials strictly via ephemeral per-command git config env vars so
  // the installation token never appears in shell command strings or .git/config.
  const gitAuthEnv: Record<string, string> = hasValidToken
    ? {
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
        GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basicAuth}`,
      }
    : { GIT_TERMINAL_PROMPT: "0" };

  const scrubSecrets = (msg: string): string => {
    let out = msg;
    if (cleanToken) out = out.replaceAll(cleanToken, "[REDACTED]");
    if (basicAuth) out = out.replaceAll(basicAuth, "[REDACTED]");
    return out;
  };

  // A reused sandbox (same conversation, later turn) already has the repo —
  // cloning into a non-empty directory would fail, so refresh it instead.
  try {
    const existing = await execCommand(
      ctx,
      "test -d workspace/repo/.git && echo EXISTS || echo MISSING",
      undefined,
      undefined,
      10,
    );
    if ((existing.result || "").includes("EXISTS")) {
      // Scrub any legacy credential-bearing origin URL before refreshing.
      await execCommand(
        ctx,
        `git -C workspace/repo remote set-url origin ${shellQuote(publicCloneUrl)}`,
        undefined,
        undefined,
        10,
      );
      await execCommand(
        ctx,
        "git -C workspace/repo fetch --all --prune && git -C workspace/repo pull --ff-only || true",
        undefined,
        gitAuthEnv,
        60,
      );
      ctx.repoCloned = true;
      console.log(`[sandbox] Repo already present in reused sandbox — refreshed via git pull`);
      return;
    }
  } catch (refreshErr) {
    // Fall through to a normal clone attempt.
    console.warn(
      "[sandbox] Repo presence check failed, attempting clone:",
      scrubSecrets(refreshErr instanceof Error ? refreshErr.message : String(refreshErr)),
    );
  }

  try {
    // 1. Create workspace directory
    await execCommand(
      ctx,
      "mkdir -p workspace",
      undefined,
      undefined,
      10,
    );

    // 2. Unset any pre-installed global credential helper in the sandbox.
    console.log(`[sandbox] Unsetting global git credential helper in sandbox`);
    await execCommand(ctx, "git config --global --unset credential.helper || true");

    console.log(`[sandbox] Attempting git clone for ${normalized} (Auth: ${hasValidToken ? "yes" : "no"})`);

    let cloneResponse = await execCommand(
      ctx,
      `git clone --depth 50 -- ${shellQuote(publicCloneUrl)} workspace/repo`,
      undefined,
      gitAuthEnv,
      60,
    );

    // Fallback: If authenticated clone fails, attempt a public clone in case it is a public repository
    if (cloneResponse.exitCode !== 0 && hasValidToken) {
      console.log(`[sandbox] Authenticated clone failed. Retrying with public clone URL as fallback.`);

      await execCommand(ctx, "rm -rf workspace/repo");

      cloneResponse = await execCommand(
        ctx,
        `git clone --depth 50 -- ${shellQuote(publicCloneUrl)} workspace/repo`,
        undefined,
        { GIT_TERMINAL_PROMPT: "0" },
        60,
      );
    }

    if (cloneResponse.exitCode !== 0) {
      const errorMsg = scrubSecrets(cloneResponse.result || "Unknown git clone error");
      const lowerMsg = errorMsg.toLowerCase();
      if (
        lowerMsg.includes("authentication") ||
        lowerMsg.includes("unauthorized") ||
        lowerMsg.includes("credentials") ||
        lowerMsg.includes("401") ||
        lowerMsg.includes("403")
      ) {
        throw new Error(
          "GitHub authentication failed. Your access token may have expired or is invalid. Please go to 'Profile Settings' and reconnect your GitHub account to refresh the token.",
        );
      }
      throw new Error(errorMsg);
    }

    // Explicitly ensure origin uses the clean credential-free URL.
    await execCommand(
      ctx,
      `git -C workspace/repo remote set-url origin ${shellQuote(publicCloneUrl)}`,
      undefined,
      undefined,
      10,
    );

    // Set a repo-local git identity so commits/merges inside the sandbox
    // never fail on "empty user.name/user.email".
    const gitUser = process.env.SANDBOX_GIT_USER_NAME || "Celiuz Agent";
    const gitEmail = process.env.SANDBOX_GIT_USER_EMAIL || "agent@celiuz.ai";
    try {
      await execCommand(
        ctx,
        `git -C workspace/repo config user.name ${shellQuote(gitUser)}`,
      );
      await execCommand(
        ctx,
        `git -C workspace/repo config user.email ${shellQuote(gitEmail)}`,
      );
      console.log(`[sandbox] git identity set (${gitUser} <${gitEmail}>)`);
    } catch (configErr) {
      console.warn(
        `[sandbox] git config set failed:`,
        scrubSecrets(configErr instanceof Error ? configErr.message : String(configErr)),
      );
    }

    ctx.repoCloned = true;
    console.log(`[sandbox] Successfully cloned ${normalized} into sandbox`);
  } catch (err) {
    const safeMsg = scrubSecrets(err instanceof Error ? err.message : String(err));
    console.error(`[sandbox] Clone failed:`, safeMsg);
    throw new Error(`Failed to clone ${normalized}: ${safeMsg}`);
  }
}
