/**
 * Security selfcheck for Zendesk route visibility and sign-out session cleanup
 * (P0-09, P1-05). Run with:
 *   npx tsx src/lib/zendesk-security.selfcheck.ts
 */
import {
  resetZendeskSession,
  shouldHideZendeskLauncher,
  syncZendeskVisibility,
} from "./zendesk-theme";
import { performClientSignOutCleanup, purgeClientUserStorage } from "./client-session-cleanup";
import { runSelfcheck } from "./selfcheck/watchdog";

let checks = 0;
function check(cond: unknown, msg: string): void {
  checks++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

function makeFakeStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    has(k: string) {
      return map.has(k);
    },
  };
}

async function main(): Promise<void> {
  // ── Route-aware launcher hiding (P0-09) ──────────────────────────────────
  for (const hidden of [
    "/ai-chat",
    "/ai-chat?conversation=123",
    "/ai-chat/thread-1",
    "/prd-generator",
    "/prd-generator/doc-2",
    "/demo",
  ]) {
    check(shouldHideZendeskLauncher(hidden), `launcher must hide on ${hidden}`);
  }

  for (const visible of [
    "/",
    "/subscription",
    "/pro/checkout",
    "/profile",
    "/dashboard",
    "/ai-chatbot-info",
  ]) {
    check(!shouldHideZendeskLauncher(visible), `launcher stays visible on ${visible}`);
  }

  const zeCalls: unknown[][] = [];
  const fakeZE = (...args: unknown[]) => {
    zeCalls.push(args);
  };

  check(
    syncZendeskVisibility(fakeZE, "/ai-chat") === "hidden",
    "syncZendeskVisibility hides on /ai-chat",
  );
  check(
    zeCalls.some((c) => c[0] === "messenger" && c[1] === "close") &&
      zeCalls.some((c) => c[0] === "messenger" && c[1] === "hide"),
    "hiding closes and hides messenger",
  );

  zeCalls.length = 0;
  check(
    syncZendeskVisibility(fakeZE, "/subscription") === "shown",
    "syncZendeskVisibility restores launcher on /subscription",
  );
  check(
    zeCalls.length === 1 && zeCalls[0][0] === "messenger" && zeCalls[0][1] === "show",
    "showing calls zE('messenger', 'show')",
  );

  check(
    syncZendeskVisibility(undefined, "/ai-chat") === "noop",
    "syncZendeskVisibility handles missing zE safely",
  );

  // ── Logout cleanup (P1-05) ───────────────────────────────────────────────
  zeCalls.length = 0;
  resetZendeskSession(fakeZE);
  check(
    zeCalls.some((c) => c[1] === "close") &&
      zeCalls.some((c) => c[1] === "logoutUser") &&
      zeCalls.some((c) => c[1] === "resetWidget"),
    "resetZendeskSession invokes close, logoutUser, and resetWidget",
  );

  const ls = makeFakeStorage({
    theme: "dark",
    "celiuz:lastConversationId": "conv-1",
    "celiuz:turnMode:conv-1": '{"phase":"execute","exec":"ask"}',
    "celiuz:pendingComposerDraft": "secret draft",
    "ZD-suid": "zendesk-id",
    "zd-store": "transcript",
    __zE_cache: "widget",
    unrelated_pref: "keep",
  });
  const ss = makeFakeStorage({
    "celiuz:temp": "1",
    "ZD-session": "2",
    other: "keep",
  });

  const removed = purgeClientUserStorage(ls);
  check(removed.length === 6, `expected 6 localStorage keys removed, got ${removed.length}`);
  check(ls.has("theme") && ls.has("unrelated_pref"), "preserves theme and unrelated keys");
  check(
    !ls.has("celiuz:lastConversationId") &&
      !ls.has("celiuz:pendingComposerDraft") &&
      !ls.has("ZD-suid") &&
      !ls.has("zd-store") &&
      !ls.has("__zE_cache"),
    "purges celiuz:* and Zendesk keys",
  );

  let cacheResetCount = 0;
  zeCalls.length = 0;
  performClientSignOutCleanup({
    zE: fakeZE,
    localStorage: ls,
    sessionStorage: ss,
    extraResetters: [
      () => {
        cacheResetCount++;
      },
    ],
  });
  check(
    !ss.has("celiuz:temp") && !ss.has("ZD-session") && ss.has("other"),
    "sessionStorage purged selectively",
  );
  check(cacheResetCount === 1, "extra module cache resetters executed");
  check(
    zeCalls.some((c) => c[1] === "logoutUser") && zeCalls.some((c) => c[1] === "resetWidget"),
    "performClientSignOutCleanup resets Zendesk session",
  );

  console.log(`PASS: ${checks} Zendesk visibility & logout cleanup checks`);
}

runSelfcheck(main, "zendesk-security selfcheck");
