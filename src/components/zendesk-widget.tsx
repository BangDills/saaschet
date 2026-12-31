"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { performClientSignOutCleanup } from "@/lib/client-session-cleanup";
import { clearProjectsCache } from "@/components/dashboard/projects-list";
import { clearRecentChatsCache } from "@/components/dashboard/recent-chats";
import {
  applyZendeskTheme,
  resolveZendeskThemeMode,
  shouldHideZendeskLauncher,
  syncZendeskVisibility,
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
  const pathname = usePathname();
  const lastUserIdRef = useRef<string | null>(null);

  const applyThemeAndVisibility = useCallback(() => {
    const mode = resolveZendeskThemeMode(
      resolvedTheme,
      document.documentElement.classList.contains("dark"),
    );
    applyZendeskTheme(window.zE, mode);
    if (shouldHideZendeskLauncher(pathname)) {
      document.documentElement.setAttribute("data-hide-zendesk", "true");
    } else {
      document.documentElement.removeAttribute("data-hide-zendesk");
    }
    document.documentElement.removeAttribute("data-zendesk-open");
    syncZendeskVisibility(window.zE, pathname);
  }, [pathname, resolvedTheme]);

  // Apply immediately on mount, theme toggle, and route navigation.
  useEffect(() => {
    if (typeof window === "undefined") return;
    applyThemeAndVisibility();
  }, [applyThemeAndVisibility]);

  // Clear Zendesk transcript, user-scoped Web Storage, and module caches on
  // sign-out or user switch across tabs (P1-05).
  useEffect(() => {
    if (typeof window === "undefined") return;
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const supabase = createClient();
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        const nextUserId = session?.user?.id ?? null;
        if (
          event === "SIGNED_OUT" ||
          (lastUserIdRef.current && nextUserId && lastUserIdRef.current !== nextUserId)
        ) {
          performClientSignOutCleanup({
            zE: window.zE,
            localStorage: window.localStorage,
            sessionStorage: window.sessionStorage,
            extraResetters: [clearProjectsCache, clearRecentChatsCache],
          });
          syncZendeskVisibility(window.zE, pathname);
        }
        lastUserIdRef.current = nextUserId;
      });
      subscription = data.subscription;
    } catch {
      // Public Supabase env vars may be absent in demo/static preview builds.
    }
    return () => {
      subscription?.unsubscribe();
    };
  }, [pathname]);

  if (!key || key === "off") return null;
  return (
    <Script
      id="ze-snippet"
      src={`https://static.zdassets.com/ekr/snippet.js?key=${key}`}
      strategy="afterInteractive"
      onLoad={applyThemeAndVisibility}
    />
  );
}
