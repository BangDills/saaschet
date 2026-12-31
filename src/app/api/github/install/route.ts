import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveOrigin } from "@/lib/url";
import {
  GH_INSTALL_NONCE_COOKIE,
  GH_INSTALL_STATE_TTL_SECONDS,
  createInstallState,
  resolveInstallStateSecret,
} from "@/lib/github/install-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/github/install
 *
 * Sends the user to the GitHub App installation page. Unlike the old OAuth
 * authorize screen, this page lets the user pick WHICH repos we can see —
 * the core trust improvement of the App migration.
 *
 * GitHub redirects back to /api/github/callback?installation_id=…&code=…&state=…
 * after the user installs (and after repo-selection updates, since
 * "Redirect on update" is enabled in the App settings).
 */
export async function GET(request: NextRequest) {
  const origin = resolveOrigin(request);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(`${origin}/login`);
  }

  const slug = process.env.GITHUB_APP_SLUG;
  if (!slug) {
    return NextResponse.json(
      { error: "GITHUB_APP_SLUG not configured" },
      { status: 500 },
    );
  }

  let secret: string;
  try {
    secret = resolveInstallStateSecret();
  } catch (err) {
    console.error(
      "[github/install] state secret missing:",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json(
      { error: "GitHub App state signing is not configured" },
      { status: 500 },
    );
  }

  const { state, nonce } = createInstallState({ userId: user.id, secret });
  const response = NextResponse.redirect(
    `https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${encodeURIComponent(state)}`,
  );

  response.cookies.set(GH_INSTALL_NONCE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/github/callback",
    maxAge: GH_INSTALL_STATE_TTL_SECONDS,
  });

  return response;
}
