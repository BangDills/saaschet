const GH_API = "https://api.github.com";

export async function verifyInstallationOwnership(opts: {
  code: string | null | undefined;
  installationId: number;
  clientId: string | undefined;
  clientSecret: string | undefined;
  fetchImpl?: typeof fetch;
}): Promise<
  { verified: true; githubLogin?: string } | { verified: false; reason: string }
> {
  const clientId = opts.clientId?.trim();
  const clientSecret = opts.clientSecret?.trim();
  if (!clientId || !clientSecret) {
    return { verified: false, reason: "oauth_not_configured" };
  }
  if (!opts.code || typeof opts.code !== "string" || !opts.code.trim()) {
    return { verified: false, reason: "missing_oauth_code" };
  }
  if (!Number.isInteger(opts.installationId) || opts.installationId <= 0) {
    return { verified: false, reason: "invalid_installation_id" };
  }

  const fetchFn = opts.fetchImpl ?? fetch;

  let accessToken: string | undefined;
  try {
    const tokenRes = await fetchFn("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "celiuz-ai",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code: opts.code.trim(),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (!tokenRes.ok) {
      return { verified: false, reason: "oauth_exchange_failed" };
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
    };
    if (!tokenJson.access_token || typeof tokenJson.access_token !== "string") {
      return { verified: false, reason: "oauth_exchange_failed" };
    }
    accessToken = tokenJson.access_token;
  } catch {
    return { verified: false, reason: "oauth_exchange_failed" };
  }

  const apiHeaders = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "celiuz-ai",
  };

  let owned = false;
  let seen = 0;
  try {
    for (let page = 1; page <= 3; page++) {
      const instRes = await fetchFn(
        `${GH_API}/user/installations?per_page=100&page=${page}`,
        {
          headers: apiHeaders,
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!instRes.ok) {
        return { verified: false, reason: "user_installations_fetch_failed" };
      }
      const data = (await instRes.json()) as {
        total_count?: number;
        installations?: Array<{ id?: number }>;
      };
      const list = Array.isArray(data.installations) ? data.installations : [];
      if (list.some((inst) => inst.id === opts.installationId)) {
        owned = true;
        break;
      }
      seen += list.length;
      if (
        list.length < 100 ||
        (typeof data.total_count === "number" && seen >= data.total_count)
      ) {
        break;
      }
    }
  } catch {
    return { verified: false, reason: "user_installations_fetch_failed" };
  }

  if (!owned) {
    return { verified: false, reason: "installation_not_owned_by_oauth_user" };
  }

  let githubLogin: string | undefined;
  try {
    const userRes = await fetchFn(`${GH_API}/user`, {
      headers: apiHeaders,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (userRes.ok) {
      const u = (await userRes.json()) as { login?: unknown };
      if (typeof u.login === "string" && u.login.trim()) {
        githubLogin = u.login.trim();
      }
    }
  } catch {
    // Non-fatal: ownership is already verified.
  }

  return { verified: true, githubLogin };
}

/**
 * Pick the installation matching `repoFullName` (case-insensitive owner match).
 * When `repoFullName` is provided and no installation owns that repo's account,
 * returns `null` rather than falling back to an unrelated installation token
 * (GitHub App installation tokens return 404 for repos outside their scope).
 */
export function pickInstallationForRepo<T extends { account_login: string }>(
  installations: readonly T[],
  repoFullName?: string,
): T | null {
  if (installations.length === 0) return null;
  if (repoFullName === undefined) return installations[0];

  const parts = repoFullName.trim().split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const ownerLower = parts[0].toLowerCase();
  return (
    installations.find((i) => i.account_login.toLowerCase() === ownerLower) ??
    null
  );
}
