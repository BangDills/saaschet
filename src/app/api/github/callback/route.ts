import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveOrigin } from "@/lib/url";
import { createAppJwt } from "@/lib/github/app-auth";
import { syncInstallationRepos } from "@/lib/github/installation-repos-store";
import {
  GH_INSTALL_NONCE_COOKIE,
  resolveInstallStateSecret,
  verifyInstallState,
} from "@/lib/github/install-state";
import { verifyInstallationOwnership } from "@/lib/github/install-ownership";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectCleaningCookie(url: string): NextResponse {
  const res = NextResponse.redirect(url);
  res.cookies.delete({
    name: GH_INSTALL_NONCE_COOKIE,
    path: "/api/github/callback",
  });
  return res;
}

/**
 * GET /api/github/callback?installation_id=…&setup_action=install|update&code=…&state=…
 *
 * GitHub redirects here after the user installs the App — and again after
 * repo-selection updates (the App's "Redirect on update" setting points
 * back at this same URL). Requires:
 *   1. Valid signed short-lived state + HttpOnly nonce cookie (except
 *      GitHub-initiated `setup_action=update` for an already-bound row).
 *   2. User-to-server OAuth verification proving the caller actually owns or
 *      can manage `installation_id` via GET /user/installations.
 *   3. `installation_id` is not already bound to another Celiuz user.
 */
export async function GET(request: NextRequest) {
  const origin = resolveOrigin(request);
  const searchParams = new URL(request.url).searchParams;
  const installationIdRaw = searchParams.get("installation_id");
  const installationId = installationIdRaw ? Number(installationIdRaw) : NaN;
  const state = searchParams.get("state");
  const code = searchParams.get("code");
  const setupAction = searchParams.get("setup_action");
  const cookieNonce = request.cookies.get(GH_INSTALL_NONCE_COOKIE)?.value;

  if (!Number.isInteger(installationId) || installationId <= 0) {
    return redirectCleaningCookie(
      `${origin}/ai-chat?error=github_callback_missing_params`,
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return redirectCleaningCookie(`${origin}/login`);
  }

  const admin = createAdminClient();

  if (state) {
    let secret: string;
    try {
      secret = resolveInstallStateSecret();
    } catch {
      return redirectCleaningCookie(
        `${origin}/ai-chat?error=github_state_config_missing`,
      );
    }

    const stateCheck = verifyInstallState({
      state,
      cookieNonce,
      expectedUserId: user.id,
      secret,
    });
    if (!stateCheck.ok) {
      console.warn(
        "[github/callback] State verification failed:",
        stateCheck.reason,
      );
      return redirectCleaningCookie(
        `${origin}/ai-chat?error=github_state_mismatch`,
      );
    }
  } else if (setupAction === "update") {
    // Allow GitHub-initiated "Redirect on update" without state only when the
    // caller already owns a binding for this installation_id.
    const { data: existingOwn } = await admin
      .from("github_installations")
      .select("id")
      .eq("user_id", user.id)
      .eq("installation_id", installationId)
      .maybeSingle();
    if (!existingOwn) {
      return redirectCleaningCookie(
        `${origin}/ai-chat?error=github_callback_missing_params`,
      );
    }
  } else {
    return redirectCleaningCookie(
      `${origin}/ai-chat?error=github_callback_missing_params`,
    );
  }

  // Verify via GitHub OAuth that the caller actually has access to this
  // installation_id (never trust the query parameter alone).
  const ownership = await verifyInstallationOwnership({
    code,
    installationId,
    clientId: process.env.GITHUB_APP_CLIENT_ID,
    clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
  });

  if (!ownership.verified) {
    console.warn(
      "[github/callback] Installation ownership verification failed:",
      ownership.reason,
    );
    const errorCode =
      ownership.reason === "oauth_not_configured"
        ? "github_oauth_not_configured"
        : "github_installation_forbidden";
    return redirectCleaningCookie(`${origin}/ai-chat?error=${errorCode}`);
  }

  // Prevent binding one installation_id across multiple Celiuz accounts.
  const { data: existingBindings } = await admin
    .from("github_installations")
    .select("user_id")
    .eq("installation_id", installationId);

  if ((existingBindings ?? []).some((row) => row.user_id !== user.id)) {
    console.warn(
      "[github/callback] Rejected cross-tenant installation binding",
      { installationId },
    );
    return redirectCleaningCookie(
      `${origin}/ai-chat?error=github_installation_already_bound`,
    );
  }

  // Fetch the installation as the App (JWT). This confirms it exists and
  // gives us the account, permissions, and repository_selection to record.
  const instRes = await fetch(
    `https://api.github.com/app/installations/${installationId}`,
    {
      headers: {
        Authorization: `Bearer ${createAppJwt()}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "celiuz-ai",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!instRes.ok) {
    console.error(
      "[github/callback] installation lookup failed:",
      instRes.status,
    );
    return redirectCleaningCookie(
      `${origin}/ai-chat?error=github_installation_lookup_failed`,
    );
  }

  const inst = (await instRes.json()) as {
    account: { login: string; type: string };
    repository_selection: string;
    permissions: Record<string, string>;
  };

  const { data: row, error } = await admin
    .from("github_installations")
    .upsert(
      {
        user_id: user.id,
        installation_id: installationId,
        account_login: inst.account.login,
        account_type:
          inst.account.type === "Organization" ? "Organization" : "User",
        repository_selection:
          inst.repository_selection === "selected" ? "selected" : "all",
        permissions: inst.permissions ?? {},
      },
      { onConflict: "user_id,installation_id" },
    )
    .select("id")
    .single();

  if (error || !row) {
    console.error("[github/callback] upsert failed:", error?.message);
    return redirectCleaningCookie(
      `${origin}/ai-chat?error=github_install_save_failed`,
    );
  }

  // Mirror the visible repo list so a later GitHub hiccup degrades the picker
  // instead of blanking it. (This also runs on setup_action=update redirects.)
  // A failure here is NOT fatal: the picker asks GitHub live, so we log and
  // continue rather than telling the user the connection failed.
  try {
    await syncInstallationRepos(row.id, installationId);
  } catch (err) {
    console.error(
      "[github/callback] repo mirror sync failed:",
      err instanceof Error ? err.message : String(err),
    );
  }

  // Backfill github_username for display purposes.
  await admin
    .from("profiles")
    .update({ github_username: ownership.githubLogin ?? inst.account.login })
    .eq("id", user.id);

  if (process.env.DEBUG_AUTH) {
    console.info(
      `[github/callback] installation ${installationId} saved for ${inst.account.login}`,
    );
  }

  return redirectCleaningCookie(`${origin}/ai-chat?github=connected`);
}
