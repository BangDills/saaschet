import { resetZendeskSession, type ZendeskZE } from "./zendesk-theme";

const USER_STORAGE_PREFIXES = ["celiuz:", "ZD-", "zd-", "__zE"] as const;

type StorageLike = Pick<Storage, "length" | "key" | "removeItem">;

/**
 * Remove user-scoped browser storage entries (chat drafts, last conversation,
 * turn modes, and Zendesk widget state) while preserving non-sensitive global
 * preferences such as `theme`.
 */
export function purgeClientUserStorage(
  storage: StorageLike | null | undefined,
): string[] {
  if (!storage) return [];
  const toRemove: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && USER_STORAGE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      storage.removeItem(k);
    }
  } catch {
    // Storage access can throw in restricted browser contexts.
  }
  return toRemove;
}

/**
 * Clear Zendesk support session, user-scoped Web Storage keys, and any
 * registered module-level caches on sign-out or user switch (P1-05).
 */
export function performClientSignOutCleanup(opts?: {
  zE?: ZendeskZE;
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  extraResetters?: Array<() => void>;
}): void {
  const zE =
    opts?.zE ?? (typeof window !== "undefined" ? window.zE : undefined);
  resetZendeskSession(zE);

  const ls =
    opts && "localStorage" in opts
      ? opts.localStorage
      : typeof window !== "undefined"
        ? window.localStorage
        : null;
  const ss =
    opts && "sessionStorage" in opts
      ? opts.sessionStorage
      : typeof window !== "undefined"
        ? window.sessionStorage
        : null;

  purgeClientUserStorage(ls);
  purgeClientUserStorage(ss);

  if (typeof document !== "undefined") {
    document.documentElement.removeAttribute("data-zendesk-open");
  }

  for (const reset of opts?.extraResetters ?? []) {
    try {
      reset();
    } catch {
      /* ignore individual cache reset failures */
    }
  }
}
