export type ZendeskThemeMode = "light" | "dark";

export type ZendeskZE = (...args: unknown[]) => void;

/**
 * Exact case-sensitive color properties supported by Zendesk Messaging Web Widget
 * `zE("messenger:set", "customization", { theme })`.
 *
 * Unknown property names cause Zendesk to reject the entire theme payload,
 * so keep this interface strictly aligned with Zendesk's Web Widget docs.
 */
export interface ZendeskWidgetTheme {
  readonly primary: string;
  readonly onPrimary: string;
  readonly message: string;
  readonly onMessage: string;
  readonly businessMessage: string;
  readonly onBusinessMessage: string;
  readonly action: string;
  readonly onAction: string;
  readonly onSecondaryAction: string;
  readonly background: string;
  readonly onBackground: string;
  readonly conversationListBackground: string;
  readonly onConversationListBackground: string;
  readonly card: string;
  readonly onCard: string;
  readonly input: string;
  readonly onInput: string;
  readonly elevated: string;
  readonly onElevated: string;
  readonly success: string;
  readonly onSuccess: string;
  readonly error: string;
  readonly onError: string;
  readonly notify: string;
  readonly onNotify: string;
}

/**
 * Zendesk widget palettes mirroring Celiuz's `:root` and `.dark` tokens
 * in `src/app/globals.css`.
 */
export const ZENDESK_THEMES: Readonly<Record<ZendeskThemeMode, ZendeskWidgetTheme>> = {
  light: {
    primary: "#0a0a0a",
    onPrimary: "#ffffff",
    message: "#0a0a0a",
    onMessage: "#ffffff",
    businessMessage: "#f2f2f0",
    onBusinessMessage: "#0a0a0a",
    action: "#0a0a0a",
    onAction: "#ffffff",
    onSecondaryAction: "#0a0a0a",
    background: "#ffffff",
    onBackground: "#0a0a0a",
    conversationListBackground: "#ffffff",
    onConversationListBackground: "#0a0a0a",
    card: "#ffffff",
    onCard: "#0a0a0a",
    input: "#ffffff",
    onInput: "#0a0a0a",
    elevated: "#ffffff",
    onElevated: "#0a0a0a",
    success: "#047857",
    onSuccess: "#ffffff",
    error: "#fef2f2",
    onError: "#b91c1c",
    notify: "#303030",
    onNotify: "#ffffff",
  },
  dark: {
    primary: "#fafafa",
    onPrimary: "#0a0a0a",
    message: "#fafafa",
    onMessage: "#0a0a0a",
    businessMessage: "#1c1c1c",
    onBusinessMessage: "#fafafa",
    action: "#fafafa",
    onAction: "#0a0a0a",
    onSecondaryAction: "#fafafa",
    background: "#0a0a0a",
    onBackground: "#fafafa",
    conversationListBackground: "#0a0a0a",
    onConversationListBackground: "#fafafa",
    card: "#111111",
    onCard: "#fafafa",
    input: "#111111",
    onInput: "#fafafa",
    elevated: "#1c1c1c",
    onElevated: "#fafafa",
    success: "#052e16",
    onSuccess: "#6ee7b7",
    error: "#2a1215",
    onError: "#fca5a5",
    notify: "#d4d4d4",
    onNotify: "#0a0a0a",
  },
};

export function getZendeskTheme(mode: ZendeskThemeMode): ZendeskWidgetTheme {
  return ZENDESK_THEMES[mode];
}

export function resolveZendeskThemeMode(
  resolvedTheme: string | undefined,
  hasDarkClass: boolean,
): ZendeskThemeMode {
  if (resolvedTheme === "dark") return "dark";
  if (resolvedTheme === "light") return "light";
  return hasDarkClass ? "dark" : "light";
}

export function applyZendeskTheme(
  zE: ZendeskZE | undefined,
  mode: ZendeskThemeMode,
): boolean {
  if (typeof zE !== "function") return false;
  try {
    zE("messenger:set", "customization", { theme: ZENDESK_THEMES[mode] });
    return true;
  } catch {
    return false;
  }
}

const HIDDEN_LAUNCHER_PREFIXES = ["/ai-chat", "/prd-generator", "/demo"] as const;

export function shouldHideZendeskLauncher(
  pathname: string | null | undefined,
): boolean {
  if (!pathname) return false;
  const clean = pathname.split("?")[0].split("#")[0];
  return HIDDEN_LAUNCHER_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}

export function syncZendeskVisibility(
  zE: ZendeskZE | undefined,
  pathname: string | null | undefined,
): "hidden" | "shown" | "noop" {
  if (typeof zE !== "function") return "noop";
  const hide = shouldHideZendeskLauncher(pathname);
  try {
    if (hide) {
      zE("messenger", "close");
      zE("messenger", "hide");
      return "hidden";
    }
    zE("messenger", "show");
    return "shown";
  } catch {
    return "noop";
  }
}

export function openZendeskSupport(zE: ZendeskZE | undefined): boolean {
  if (typeof zE !== "function") return false;
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  if (docEl) {
    docEl.setAttribute("data-zendesk-open", "true");
  }
  try {
    zE("messenger", "show");
    zE("messenger", "open");
    try {
      zE("messenger:on", "close", () => {
        if (typeof document !== "undefined") {
          document.documentElement.removeAttribute("data-zendesk-open");
          const currentPath =
            typeof window !== "undefined" ? window.location.pathname : "";
          if (shouldHideZendeskLauncher(currentPath)) {
            try {
              zE("messenger", "hide");
            } catch {
              /* ignore */
            }
          }
        }
      });
    } catch {
      /* listener registration optional */
    }
    return true;
  } catch {
    if (docEl) {
      docEl.removeAttribute("data-zendesk-open");
    }
    return false;
  }
}

export function resetZendeskSession(zE: ZendeskZE | undefined): void {
  if (typeof zE !== "function") return;
  for (const action of ["close", "logoutUser", "resetWidget"] as const) {
    try {
      zE("messenger", action);
    } catch {
      // Older or uninitialized widget instances may reject an individual call.
    }
  }
}
