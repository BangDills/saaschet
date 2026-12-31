/**
 * Security selfcheck for GitHub App install state, OAuth ownership
 * verification, and repo-to-installation owner matching (P0-02, P0-03, P1-08).
 * Run with:
 *   npx tsx src/lib/github/install-security.selfcheck.ts
 */
import {
  createInstallState,
  verifyInstallState,
} from "./install-state";
import {
  pickInstallationForRepo,
  verifyInstallationOwnership,
} from "./install-ownership";
import { runSelfcheck } from "../selfcheck/watchdog";

let checks = 0;
function check(cond: unknown, msg: string): void {
  checks++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function main(): Promise<void> {
  const secret = "test-signing-secret-0123456789abcdef";
  const nowMs = 1_700_000_000_000;

  // ── Signed install state + cookie nonce ───────────────────────────────────
  const { state, nonce } = createInstallState({
    userId: "user-alice",
    secret,
    nowMs,
    ttlSeconds: 600,
  });

  check(
    verifyInstallState({
      state,
      cookieNonce: nonce,
      expectedUserId: "user-alice",
      secret,
      nowMs: nowMs + 30_000,
    }).ok === true,
    "valid state + matching cookie nonce passes",
  );

  check(
    verifyInstallState({
      state,
      cookieNonce: nonce,
      expectedUserId: "user-alice",
      secret,
      nowMs: nowMs + 601_000,
    }).ok === false,
    "expired state is rejected",
  );

  check(
    verifyInstallState({
      state,
      cookieNonce: nonce,
      expectedUserId: "user-bob",
      secret,
      nowMs,
    }).ok === false,
    "state bound to a different user is rejected",
  );

  check(
    verifyInstallState({
      state,
      cookieNonce: "wrong-nonce",
      expectedUserId: "user-alice",
      secret,
      nowMs,
    }).ok === false,
    "mismatched cookie nonce (CSRF) is rejected",
  );

  check(
    verifyInstallState({
      state,
      cookieNonce: undefined,
      expectedUserId: "user-alice",
      secret,
      nowMs,
    }).ok === false,
    "missing cookie nonce is rejected",
  );

  const [ver, payload, sig] = state.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({ uid: "user-bob", nonce, exp: Math.floor(nowMs / 1000) + 600 }),
  ).toString("base64url");
  check(
    verifyInstallState({
      state: `${ver}.${tamperedPayload}.${sig}`,
      cookieNonce: nonce,
      expectedUserId: "user-bob",
      secret,
      nowMs,
    }).ok === false,
    "tampered payload with old signature is rejected",
  );

  const flippedSig = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
  check(
    verifyInstallState({
      state: `${ver}.${payload}.${flippedSig}`,
      cookieNonce: nonce,
      expectedUserId: "user-alice",
      secret,
      nowMs,
    }).ok === false,
    "tampered signature is rejected",
  );

  check(
    verifyInstallState({
      state: Buffer.from("user-alice:random").toString("base64url"),
      cookieNonce: nonce,
      expectedUserId: "user-alice",
      secret,
      nowMs,
    }).ok === false,
    "legacy unsigned base64url state is rejected",
  );

  // ── OAuth ownership verification ──────────────────────────────────────────
  const ownedFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/login/oauth/access_token")) {
      return jsonResponse({ access_token: "ghu_ephemeral_test" });
    }
    if (url.includes("/user/installations")) {
      return jsonResponse({
        total_count: 2,
        installations: [{ id: 1001 }, { id: 2002 }],
      });
    }
    if (url.endsWith("/user")) {
      return jsonResponse({ login: "alice-gh" });
    }
    return jsonResponse({}, 404);
  };

  const okOwnership = await verifyInstallationOwnership({
    code: "valid-code",
    installationId: 2002,
    clientId: "Iv1.test",
    clientSecret: "sec-test",
    fetchImpl: ownedFetch,
  });
  check(
    okOwnership.verified === true && okOwnership.githubLogin === "alice-gh",
    "owned installation_id verifies cleanly",
  );

  const hijackAttempt = await verifyInstallationOwnership({
    code: "valid-code",
    installationId: 9999,
    clientId: "Iv1.test",
    clientSecret: "sec-test",
    fetchImpl: ownedFetch,
  });
  check(
    hijackAttempt.verified === false &&
      hijackAttempt.reason === "installation_not_owned_by_oauth_user",
    "victim installation_id not in /user/installations fails closed",
  );

  const failedExchange = await verifyInstallationOwnership({
    code: "bad-code",
    installationId: 2002,
    clientId: "Iv1.test",
    clientSecret: "sec-test",
    fetchImpl: async () => jsonResponse({ error: "bad_verification_code" }, 400),
  });
  check(
    failedExchange.verified === false &&
      failedExchange.reason === "oauth_exchange_failed",
    "failed OAuth code exchange fails closed",
  );

  const missingCode = await verifyInstallationOwnership({
    code: null,
    installationId: 2002,
    clientId: "Iv1.test",
    clientSecret: "sec-test",
    fetchImpl: ownedFetch,
  });
  check(
    missingCode.verified === false && missingCode.reason === "missing_oauth_code",
    "missing OAuth code fails closed",
  );

  const missingConfig = await verifyInstallationOwnership({
    code: "valid-code",
    installationId: 2002,
    clientId: undefined,
    clientSecret: undefined,
    fetchImpl: ownedFetch,
  });
  check(
    missingConfig.verified === false &&
      missingConfig.reason === "oauth_not_configured",
    "missing OAuth client credentials fails closed",
  );

  // ── Repo-to-installation matcher (case-insensitive, no wrong fallback) ───
  const installs = [
    { installation_id: 1, account_login: "AliceOrg" },
    { installation_id: 2, account_login: "alice-dev" },
  ];

  check(
    pickInstallationForRepo(installs, "aliceorg/private-app")?.installation_id === 1,
    "case-insensitive owner match selects matching installation",
  );
  check(
    pickInstallationForRepo(installs, "vercel/next.js") === null,
    "unrelated repo owner returns null instead of falling back to installations[0]",
  );
  check(
    pickInstallationForRepo(installs, undefined)?.installation_id === 1,
    "omitted repoFullName returns newest installation",
  );
  check(
    pickInstallationForRepo(installs, "bad-slug") === null,
    "malformed repo slug returns null",
  );

  console.log(`PASS: ${checks} GitHub install security checks`);
}

runSelfcheck(main, "github install-security selfcheck");
