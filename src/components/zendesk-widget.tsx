"use client";

import Script from "next/script";
import { useTheme } from "next-themes";
import { useCallback, useEffect } from "react";
import {
  applyZendeskTheme,
  resolveZendeskThemeMode,
  type ZendeskZE,
} from "@/lib/zendesk-theme";

// Zendesk Web Widget (brand "Celiuz AI", celiuzai.zendesk.com).
// The snippet key is public by design: it ships in the page HTML.
// NEXT_PUBLIC_ZENDESK_KEY can override it; set it to "off" to disable
// the widget without a code change. Do not remove this component when
// editing the root layout — support chat on celiuz.id depends on it.
// Theme colors mirror Celiuz UI tokens (see src/lib/zendesk-theme.ts)
// and follow the site light/dark mode.
const DEFAULT_ZENDESK_KEY = "ce42f922-d9fa-44e7-9653-297425bad6ea";

declare global {
  interface Window {
    zE?: ZendeskZE;
  }
}

export function ZendeskWidget() {
  const key = process.env.NEXT_PUBLIC_ZENDESK_KEY ?? DEFAULT_ZENDESK_KEY;
  const { resolvedTheme } = useTheme();

  const applyTheme = useCallback(() => {
    const mode = resolveZendeskThemeMode(
      resolvedTheme,
      document.documentElement.classList.contains("dark"),
    );
    applyZendeskTheme(window.zE, mode);
  }, [resolvedTheme]);

  // Re-apply when the site theme toggles after the widget has loaded.
  useEffect(() => {
    if (typeof window !== "undefined" && window.zE) applyTheme();
  }, [applyTheme]);

  if (!key || key === "off") return null;
  return (
    <Script
      id="ze-snippet"
      src={`https://static.zdassets.com/ekr/snippet.js?key=${key}`}
      strategy="afterInteractive"
      onLoad={applyTheme}
    />
  );
}
