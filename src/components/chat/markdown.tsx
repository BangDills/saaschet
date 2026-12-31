"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { createPortal } from "react-dom";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { classifyMarkdownImageSrc } from "@/lib/safe-url";
import { splitStreamingSegments } from "./markdown-segments";

/* ─────────────────────────────────────────────────────────────────────────
 * Streaming context
 *
 * Tells code blocks whether the parent message is still being streamed.
 * We deliberately DO NOT run Prism syntax highlighting during streaming —
 * that's the single biggest source of jank. Instead we render a small
 * collapsed pill and skip the heavy work.
 * ────────────────────────────────────────────────────────────────────── */

const StreamingContext = React.createContext(false);

/* ─────────────────────────────────────────────────────────────────────────
 * Code block
 * ────────────────────────────────────────────────────────────────────── */

type CodeBlockProps = {
  language: string;
  code: string;
};

function CodeBlockHeader({
  language,
  code,
  open,
  toggle,
  inProgress,
}: {
  language: string;
  code: string;
  open: boolean;
  toggle: () => void;
  inProgress: boolean;
}) {
  const [copied, setCopied] = React.useState(false);
  const lineCount = React.useMemo(() => code.split("\n").length, [code]);

  async function copy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-2 text-left text-xs",
        "border-b border-white/10 transition-colors",
        open ? "text-zinc-300" : "text-zinc-400 hover:text-zinc-200",
      )}
    >
      {open ? (
        <ChevronDown className="size-3.5 shrink-0" />
      ) : (
        <ChevronRight className="size-3.5 shrink-0" />
      )}
      <Code2
        className={cn(
          "size-3.5 shrink-0",
          inProgress && "animate-pulse text-violet-400",
        )}
      />
      <span className="font-mono">{language || "text"}</span>
      <span className="text-zinc-500">·</span>
      <span className="text-zinc-500">
        {inProgress
          ? `streaming · ${lineCount} ${lineCount === 1 ? "line" : "lines"}`
          : `${lineCount} ${lineCount === 1 ? "line" : "lines"}`}
      </span>

      <span
        role="button"
        tabIndex={0}
        onClick={copy}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void copy(e as unknown as React.MouseEvent);
          }
        }}
        className="ml-auto flex cursor-pointer items-center gap-1 rounded text-zinc-400 transition-colors hover:text-zinc-100"
        aria-label="Copy code"
      >
        {copied ? (
          <Check className="size-3.5" />
        ) : (
          <Copy className="size-3.5" />
        )}
        <span>{copied ? "Copied" : "Copy"}</span>
      </span>
    </button>
  );
}

/**
 * Lightweight code block.
 *
 * - Always collapsible (default = collapsed).
 * - During streaming, even when expanded, falls back to a plain `<pre>`
 *   instead of running Prism on every keystroke.
 * - When streaming finishes, the full Prism render kicks in.
 */
function CodeBlockImpl({ language, code }: CodeBlockProps) {
  const streaming = React.useContext(StreamingContext);
  // Collapsed by default while streaming, open by default once finalized.
  const [open, setOpen] = React.useState(false);

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-border bg-[#1e1e1e]">
      <CodeBlockHeader
        language={language}
        code={code}
        open={open}
        toggle={() => setOpen((o) => !o)}
        inProgress={streaming}
      />
      {open && (
        <div className="overflow-x-auto">
          {streaming ? (
            // Streaming: cheap <pre>. No Prism. No tokenization.
            <pre className="m-0 whitespace-pre-wrap break-words p-3 font-mono text-[13px] leading-relaxed text-zinc-200">
              {code}
            </pre>
          ) : (
            // Finalized: full Prism syntax highlighting.
            <SyntaxHighlighter
              language={language || "text"}
              style={oneDark}
              customStyle={{
                margin: 0,
                padding: "0.75rem 1rem",
                background: "transparent",
                fontSize: "0.85rem",
              }}
              PreTag="div"
              wrapLongLines
            >
              {code}
            </SyntaxHighlighter>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Memoized so identical (language, code) pairs short-circuit on every
 * throttled streaming flush. Crucial when the same chunk arrives a
 * couple of times within one render frame.
 */
const CodeBlock = React.memo(
  CodeBlockImpl,
  (prev, next) =>
    prev.language === next.language && prev.code === next.code,
);

/* ─────────────────────────────────────────────────────────────────────────
 * Markdown wrapper
 * ────────────────────────────────────────────────────────────────────── */

const MD_COMPONENTS: Components = {
  img: ({ src, alt }: { src?: string | Blob; alt?: string }) => {
    const imgCheck = classifyMarkdownImageSrc(typeof src === "string" ? src : undefined);
    if (imgCheck.kind === "inline") {
      return (
        // Remote external images are downgraded to click-only links above to
        // prevent prompt-injection exfiltration; inline sources are data:/blob:/local.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imgCheck.src}
          alt={alt ?? ""}
          referrerPolicy="no-referrer"
          className="my-2 max-h-60 rounded-lg border border-border bg-muted object-contain"
        />
      );
    }
    if (imgCheck.kind === "external_link") {
      return (
        <a
          href={imgCheck.href}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className="my-1 inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          [Gambar eksternal: {alt || imgCheck.hostname}]
        </a>
      );
    }
    return null;
  },
  p: ({ children }: { children?: React.ReactNode }) => (
    <p className="mb-2.5 last:mb-0">{children}</p>
  ),
  ul: ({ children }: { children?: React.ReactNode }) => (
    <ul className="mb-2.5 list-disc pl-5 marker:text-muted-foreground">{children}</ul>
  ),
  ol: ({ children }: { children?: React.ReactNode }) => (
    <ol className="mb-2.5 list-decimal pl-5 marker:text-muted-foreground">{children}</ol>
  ),
  li: ({ children }: { children?: React.ReactNode }) => (
    <li className="my-1 leading-6">{children}</li>
  ),
  a: ({ children, href }: { children?: React.ReactNode; href?: string }) => {
    const trimmed = href?.trim();
    const hasControl = !!trimmed && /[\u0000-\u001f\u007f]/.test(trimmed);
    const isProtocolRelative = !!trimmed && (trimmed.startsWith("//") || trimmed.startsWith("/\\"));
    // Only allow safe URL schemes; block javascript:/data:/vbscript:/protocol-relative/control chars.
    const safe =
      !trimmed ||
      (!hasControl &&
        !isProtocolRelative &&
        (/^(https?:|mailto:|tel:|\/|#|\.)/i.test(trimmed) || !trimmed.includes(":")));
    return (
      <a
        href={safe ? trimmed : undefined}
        className="text-primary underline underline-offset-2 hover:opacity-80"
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>
    );
  },
  h1: ({ children }: { children?: React.ReactNode }) => (
    <h1 className="mb-2 mt-5 text-lg font-semibold tracking-tight first:mt-0">{children}</h1>
  ),
  h2: ({ children }: { children?: React.ReactNode }) => (
    <h2 className="mb-2 mt-4 text-base font-semibold tracking-tight first:mt-0">{children}</h2>
  ),
  h3: ({ children }: { children?: React.ReactNode }) => (
    <h3 className="mb-1.5 mt-3 text-[15px] font-semibold first:mt-0">{children}</h3>
  ),
  blockquote: ({ children }: { children?: React.ReactNode }) => (
    <blockquote className="my-3 border-l-2 border-border pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  // w-max + min-w-full: columns take their natural width and the wrapper
  // scrolls horizontally — on phones this reads like a mini spreadsheet you
  // pan, instead of three columns crushed into 390px. max-w on cells keeps a
  // long prose cell from stretching one column absurdly wide.
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-max min-w-full border-collapse text-[13px] sm:text-sm">
        {children}
      </table>
    </div>
  ),
  th: ({ children }: { children?: React.ReactNode }) => (
    <th className="whitespace-nowrap border border-border bg-muted px-3 py-1.5 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children }: { children?: React.ReactNode }) => (
    <td className="max-w-[18rem] border border-border px-3 py-1.5 align-top sm:max-w-[24rem]">
      {children}
    </td>
  ),
  code: ({ className, children, ...props }) => {
    const match = /language-(\w+)/.exec(className || "");
    const code = String(children).replace(/\n$/, "");
    const isBlock = !!match || code.includes("\n");
    if (isBlock) {
      return <CodeBlock language={match?.[1] || ""} code={code} />;
    }
    return (
      <code
        className="rounded bg-muted/70 px-1 py-0.5 font-mono text-[0.82em] font-normal text-foreground"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre: ({ children }) => <>{children}</>,
};

const REMARK_PLUGINS = [remarkGfm];

type CompactReference = {
  href: string;
  host: string;
  title: string;
  description: string;
};

function cleanReferenceTitle(value: string, host: string) {
  const cleaned = value
    .split("\n")
    .filter(Boolean)
    .at(-1)
    ?.replace(/^\s*(?:[-*•]|\d+[.)]|\[\d+\])\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return `Artikel dari ${host}`;

  const separatorIndex = cleaned.search(/\s+[—–-]\s+/);
  const possibleTitle =
    separatorIndex >= 0 ? cleaned.slice(separatorIndex).replace(/^\s+[—–-]\s+/, "") : cleaned;

  return possibleTitle.replace(/[*_`]/g, "").replace(/:$/, "").trim() || `Artikel dari ${host}`;
}

function splitReferences(content: string): {
  body: string;
  references: CompactReference[];
} {
  const headingPattern =
    /(?:^|\n)(?:-{3,}\s*\n)?(?:#{1,6}\s*)?(?:\*\*)?(?:Referensi|References|Sumber)(?::)?(?:\*\*)?\s*(?:\n|$)/i;
  const match = headingPattern.exec(content);

  if (!match || match.index === undefined) {
    return { body: content, references: [] };
  }

  const referenceSection = content.slice(match.index + match[0].length);
  const urlPattern = /https?:\/\/[^\s)\]>]+/gi;
  const seen = new Set<string>();
  const references: CompactReference[] = [];
  let urlMatch: RegExpExecArray | null;
  let previousEnd = 0;

  while ((urlMatch = urlPattern.exec(referenceSection)) !== null) {
    const href = urlMatch[0].replace(/[.,;:]+$/, "");
    const context = referenceSection.slice(previousEnd, urlMatch.index);
    previousEnd = urlPattern.lastIndex;
    if (seen.has(href)) continue;

    try {
      const url = new URL(href);
      const host = url.hostname.replace(/^www\./, "");
      const title = cleanReferenceTitle(context, host);
      seen.add(href);
      references.push({
        href,
        host,
        title,
        description: `Baca sumber lengkap dari ${host} untuk melihat konteks dan informasi pendukungnya.`,
      });
    } catch {
      // Ignore invalid source URLs.
    }
  }

  if (references.length === 0) {
    return { body: content, references: [] };
  }

  return {
    body: content.slice(0, match.index).trimEnd(),
    references,
  };
}

function SourceIcon({ reference }: { reference: CompactReference }) {
  return (
    <span className="relative inline-flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-background bg-muted text-[10px] font-semibold uppercase text-muted-foreground">
      {reference.host.charAt(0)}
      <img
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(reference.host)}&sz=64`}
        alt=""
        className="absolute inset-0 size-full bg-background object-cover"
      />
    </span>
  );
}

function CompactReferences({ references }: { references: CompactReference[] }) {
  const [open, setOpen] = React.useState(false);
  const visibleReferences = references.slice(0, 3);

  React.useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="not-prose mt-4 w-fit max-w-full">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center rounded-full px-1 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-haspopup="dialog"
      >
        <span
          className="flex items-center [&>*+*]:-ml-2"
          aria-hidden="true"
        >
          {visibleReferences.map((reference) => (
            <SourceIcon key={reference.href} reference={reference} />
          ))}
        </span>
        <span className="ml-2">Sumber</span>
        {references.length > 3 && (
          <span className="ml-1 text-xs">+{references.length - 3}</span>
        )}
        <span className="sr-only">, tampilkan {references.length} referensi</span>
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end bg-foreground/25 backdrop-blur-[1px]"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="sources-dialog-title"
              className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-border bg-background text-foreground shadow-2xl sm:mx-auto sm:max-w-2xl"
            >
              <div className="flex justify-center py-3">
                <span className="h-1.5 w-16 rounded-full bg-border" />
              </div>
              <header className="border-b border-border px-5 pb-4">
                <h2 id="sources-dialog-title" className="text-lg font-semibold">
                  Sumber
                </h2>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
                {references.map((reference) => (
                  <a
                    key={reference.href}
                    href={reference.href}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col gap-2 border-b border-border py-5 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="flex items-center gap-2 text-base">
                      <SourceIcon reference={reference} />
                      <span className="truncate">{reference.host}</span>
                    </span>
                    <span className="text-pretty text-xl font-semibold leading-snug text-foreground">
                      {reference.title}
                    </span>
                    <span className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                      {reference.description}
                    </span>
                  </a>
                ))}
              </div>
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}

const ReactMarkdownMemo = React.memo(
  function ReactMarkdownInner({ content }: { content: string }) {
    return (
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MD_COMPONENTS}>
        {content}
      </ReactMarkdown>
    );
  },
  (prev, next) => prev.content === next.content,
);

export function Markdown({
  children,
  className,
  streaming = false,
}: {
  children: string;
  className?: string;
  /** When true, child code blocks render cheap `<pre>` instead of Prism. */
  streaming?: boolean;
}) {
  const { body, references } = React.useMemo(
    () => (streaming ? { body: children, references: [] } : splitReferences(children)),
    [children, streaming],
  );

  // While streaming, render per-heading segments so each flush only re-parses
  // the trailing segment instead of the whole growing document. Segments only
  // ever get appended, so index keys keep earlier memoized trees stable.
  // ReactMarkdown adds no wrapper element, so the segment elements land as
  // direct children of the prose container exactly like a single-pass render.
  const segments = React.useMemo(
    () => (streaming ? splitStreamingSegments(body) : null),
    [streaming, body],
  );

  return (
    <div
      className={cn(
        "prose-chat max-w-none text-[15px] leading-relaxed",
        className,
      )}
    >
      <StreamingContext.Provider value={streaming}>
        {segments ? (
          segments.map((segment, index) => (
            <ReactMarkdownMemo key={index} content={segment} />
          ))
        ) : (
          <ReactMarkdownMemo content={body} />
        )}
      </StreamingContext.Provider>
      {references.length > 0 && <CompactReferences references={references} />}
    </div>
  );
}
