import crypto from "crypto";

export const GH_INSTALL_NONCE_COOKIE = "celiuz_gh_install_nonce";
export const GH_INSTALL_STATE_TTL_SECONDS = 600; // 10 minutes

export function resolveInstallStateSecret(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const secret = (
    env.GITHUB_APP_STATE_SECRET ||
    env.GITHUB_APP_WEBHOOK_SECRET ||
    env.GITHUB_APP_PRIVATE_KEY ||
    ""
  ).trim();
  if (!secret) {
    throw new Error(
      "GitHub App state signing secret is not configured (set GITHUB_APP_STATE_SECRET or GITHUB_APP_WEBHOOK_SECRET).",
    );
  }
  return secret;
}

function signPayload(payloadB64: string, secret: string): Buffer {
  return crypto
    .createHmac("sha256", secret)
    .update(`v1.${payloadB64}`)
    .digest();
}

export function createInstallState(opts: {
  userId: string;
  secret: string;
  nowMs?: number;
  ttlSeconds?: number;
}): { state: string; nonce: string } {
  const nonce = crypto.randomBytes(16).toString("hex");
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const exp = nowSec + (opts.ttlSeconds ?? GH_INSTALL_STATE_TTL_SECONDS);
  const payloadB64 = Buffer.from(
    JSON.stringify({ uid: opts.userId, nonce, exp }),
  ).toString("base64url");
  const sig = signPayload(payloadB64, opts.secret).toString("base64url");
  return { state: `v1.${payloadB64}.${sig}`, nonce };
}

function safeEqualUtf8(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function verifyInstallState(opts: {
  state: string | null | undefined;
  cookieNonce: string | null | undefined;
  expectedUserId: string;
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  if (!opts.state || typeof opts.state !== "string") {
    return { ok: false, reason: "missing_state" };
  }
  if (!opts.cookieNonce || typeof opts.cookieNonce !== "string") {
    return { ok: false, reason: "missing_cookie_nonce" };
  }

  const parts = opts.state.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) {
    return { ok: false, reason: "malformed_state" };
  }

  const [, payloadB64, sigB64] = parts;
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, "base64url");
  } catch {
    return { ok: false, reason: "malformed_signature" };
  }

  const expectedSig = signPayload(payloadB64, opts.secret);
  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return { ok: false, reason: "invalid_signature" };
  }

  let parsed: { uid?: unknown; nonce?: unknown; exp?: unknown };
  try {
    parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as { uid?: unknown; nonce?: unknown; exp?: unknown };
  } catch {
    return { ok: false, reason: "malformed_payload" };
  }

  if (
    typeof parsed.uid !== "string" ||
    typeof parsed.nonce !== "string" ||
    typeof parsed.exp !== "number" ||
    !Number.isFinite(parsed.exp)
  ) {
    return { ok: false, reason: "invalid_payload_fields" };
  }

  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (parsed.exp < nowSec) {
    return { ok: false, reason: "expired_state" };
  }

  if (!safeEqualUtf8(parsed.uid, opts.expectedUserId)) {
    return { ok: false, reason: "user_mismatch" };
  }

  if (!safeEqualUtf8(parsed.nonce, opts.cookieNonce)) {
    return { ok: false, reason: "nonce_mismatch" };
  }

  return { ok: true };
}
