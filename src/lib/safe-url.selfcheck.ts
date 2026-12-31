/**
 * Security selfcheck for PullRequestCard URL validation and Markdown image
 * source classification (P1-06). Run with:
 *   npx tsx src/lib/safe-url.selfcheck.ts
 */
import {
  classifyMarkdownImageSrc,
  isSafePullRequestUrl,
  sanitizePullRequestUrl,
} from "./safe-url";
import { runSelfcheck } from "./selfcheck/watchdog";

let checks = 0;
function check(cond: unknown, msg: string): void {
  checks++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  // ── PullRequestCard URL validation ────────────────────────────────────────
  check(
    sanitizePullRequestUrl("https://github.com/BangDills/saaschet/pull/42") ===
      "https://github.com/BangDills/saaschet/pull/42",
    "valid GitHub PR URL accepted",
  );
  check(
    isSafePullRequestUrl("https://github.com/org.name/repo_1/pull/1/"),
    "valid GitHub PR URL with trailing slash accepted",
  );

  for (const bad of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://github.com/BangDills/saaschet/pull/42",
    "https://github.com@evil.com/BangDills/saaschet/pull/42",
    "https://evil.com/BangDills/saaschet/pull/42",
    "https://github.com/BangDills/saaschet/issues/42",
    "https://github.com/BangDills/saaschet/pull/0",
    "https://github.com/BangDills/saaschet/pull/abc",
    "https://github.com/BangDills/saaschet/pull/42\njavascript:x",
    "u",
    "",
    null,
    undefined,
  ]) {
    check(
      sanitizePullRequestUrl(bad) === null,
      `unsafe PR URL rejected: ${String(bad)}`,
    );
  }

  // ── Markdown image source classification ──────────────────────────────────
  const pngData = "data:image/png;base64,iVBORw0KGgo=";
  check(
    classifyMarkdownImageSrc(pngData).kind === "inline",
    "raster PNG data URI allowed inline",
  );
  check(
    classifyMarkdownImageSrc("blob:https://app.celiuz.my.id/abc-123").kind === "inline",
    "blob URL allowed inline",
  );
  check(
    classifyMarkdownImageSrc("/assets/diagram.png").kind === "inline",
    "same-origin relative path allowed inline",
  );

  const ext = classifyMarkdownImageSrc("https://attacker.tld/pixel.png?secret=abc");
  check(
    ext.kind === "external_link" && ext.hostname === "attacker.tld",
    "external https image downgraded to click-only link (prevents zero-click exfil)",
  );

  for (const blocked of [
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:text/html;base64,PHNjcmlwdD4=",
    "javascript:alert(1)",
    "vbscript:msgbox(1)",
    "http://insecure.example.com/img.png",
    "//evil.com/img.png",
    "/\\evil.com/img.png",
    "https://user:pass@evil.com/img.png",
    "",
    null,
  ]) {
    check(
      classifyMarkdownImageSrc(blocked).kind === "blocked",
      `unsafe image src blocked: ${String(blocked)}`,
    );
  }

  console.log(`PASS: ${checks} safe-url & image guard checks`);
}

runSelfcheck(main, "safe-url selfcheck");
