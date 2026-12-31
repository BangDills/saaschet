"use client";

import { LogOut } from "lucide-react";
import { signOut } from "@/app/(auth)/login/actions";
import { performClientSignOutCleanup } from "@/lib/client-session-cleanup";
import { clearProjectsCache } from "@/components/dashboard/projects-list";
import { clearRecentChatsCache } from "@/components/dashboard/recent-chats";

export function SignOutButton() {
  return (
    <form
      action={signOut}
      onSubmit={() => {
        performClientSignOutCleanup({
          zE: window.zE,
          localStorage: window.localStorage,
          sessionStorage: window.sessionStorage,
          extraResetters: [clearProjectsCache, clearRecentChatsCache],
        });
      }}
    >
      <button
        type="submit"
        aria-label="Sign out"
        title="Sign out"
        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <LogOut className="size-4" />
      </button>
    </form>
  );
}
