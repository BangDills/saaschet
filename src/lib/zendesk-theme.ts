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
