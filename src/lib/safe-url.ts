const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const GITHUB_PR_PATH_RE = /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9][0-9]*\/?$/;
const RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const BLOB_URL_RE = /^blob:https?:\/\/[^\s]+$/i;

export function sanitizePullRequestUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  if (CONTROL_CHAR_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname.toLowerCase() !== "github.com") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!GITHUB_PR_PATH_RE.test(parsed.pathname)) return null;

  return parsed.toString();
}

export function isSafePullRequestUrl(rawUrl: unknown): boolean {
  return sanitizePullRequestUrl(rawUrl) !== null;
}

export type MarkdownImageClassification =
  | { kind: "inline"; src: string }
  | { kind: "external_link"; href: string; hostname: string }
  | { kind: "blocked" };

/**
 * Prevents zero-click external image auto-loading (prompt-injection secret
 * exfiltration) and blocks dangerous schemes (javascript:, data:image/svg+xml,
 * vbscript:, protocol-relative URLs).
 */
export function classifyMarkdownImageSrc(
  rawSrc: unknown,
): MarkdownImageClassification {
  if (typeof rawSrc !== "string") return { kind: "blocked" };
  const trimmed = rawSrc.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_RE.test(trimmed)) {
    return { kind: "blocked" };
  }

  if (RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return { kind: "inline", src: trimmed };
  }

  if (BLOB_URL_RE.test(trimmed)) {
    return { kind: "inline", src: trimmed };
  }

  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\") &&
    !trimmed.includes(":")
  ) {
    return { kind: "inline", src: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: "blocked" };
  }

  if (
    parsed.protocol === "https:" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.hostname.length > 0
  ) {
    return {
      kind: "external_link",
      href: parsed.toString(),
      hostname: parsed.hostname,
    };
  }

  return { kind: "blocked" };
}
