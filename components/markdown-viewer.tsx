"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import hljs from "highlight.js";
import { useState, useCallback, useMemo, useEffect, type ReactNode, type HTMLAttributes } from "react";
import type { Components } from "react-markdown";
import AnalyseButton from "@/components/viz/analyse-button";
import CircuitFence from "@/components/circuit-fence";
import { looksLikePython } from "@/lib/viz/pyodide";

function normalizeMathDelimiters(md: string): string {
  const protectedBlocks: string[] = [];
  let out = md.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, (m) => {
    protectedBlocks.push(m);
    return `\x00MATHP${protectedBlocks.length - 1}\x00`;
  });
  out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n$$\n${inner.trim()}\n$$\n`);
  out = out.replace(/\\\((.+?)\\\)/g, (_m, inner) => `$${inner.trim()}$`);
  out = out.replace(/\x00MATHP(\d+)\x00/g, (_m, i) => protectedBlocks[parseInt(i, 10)]);
  return out;
}

const BOX_DRAWING_RE = /[\u2500-\u257F\u2580-\u259F\u25A0-\u25FF\u2190-\u21FF\u2080-\u2089\u25CB\u25A1\u25AA\u25AB\u25AC\u25AD]/;

type MdBlockProps = HTMLAttributes<HTMLElement> & { children?: ReactNode };

function isDiagram(text: string): boolean {
  return BOX_DRAWING_RE.test(text);
}

function DiagramBlock({ children }: { children?: ReactNode }) {
  return (
    <div className="diagram-block">
      <pre className="diagram-pre">
        <code className="diagram-code">
          {children}
        </code>
      </pre>
    </div>
  );
}

const ROADMAP_RE = /^Week\s+\d/i;

function RoadmapBlock({ lines }: { lines: string[] }) {
  const colors: Record<string, string> = {
    EASY: "#22c55e",
    "MEDIUM": "#eab308",
    HARD: "#ef4444",
    COMPLEX: "#a855f7",
  };

  return (
    <div className="my-6 space-y-3">
      {lines.map((line, i) => {
        const m = line.match(/^(.+?):\s*(.+?)\s*→\s*(.+)$/);
        if (!m) {
          return <p key={i} className="text-sm" style={{ color: "var(--text-secondary)" }}>{line}</p>;
        }
        const period = m[1].trim();
        const topic = m[2].trim();
        const level = m[3].trim();
        const levelColor = Object.keys(colors).find((k) => level.includes(k))
          ? colors[Object.keys(colors).find((k) => level.includes(k))!]
          : "var(--accent)";

        return (
          <div key={i} className="flex items-start gap-4 rounded-xl p-4 transition-all hover:translate-x-0.5"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
              style={{ background: `${levelColor}20`, color: levelColor }}>
              {i + 1}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-semibold" style={{ color: "var(--accent)" }}>{period}</span>
                <span className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{ background: `${levelColor}18`, color: levelColor }}>
                  {level}
                </span>
              </div>
              <p className="text-sm font-medium leading-relaxed" style={{ color: "var(--text-primary)" }}>
                {topic}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

let mermaidSeq = 0;

function MermaidBlock({ code }: { code: string }) {
  const [svg, setSvg] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const id = `mmd-${Date.now()}-${++mermaidSeq}`;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        const isDark = document.documentElement.dataset.theme === "dark";
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? "dark" : "neutral",
          securityLevel: "strict",
          fontFamily: "Arial, Helvetica, sans-serif",
          flowchart: {
            htmlLabels: true,
            nodeSpacing: 55,
            rankSpacing: 65,
            padding: 16,
            useMaxWidth: false,
            curve: "basis",
          },
        });
        const { svg } = await mermaid.render(id, code);
        if (!cancelled) {
          setSvg(svg);
          setErr(null);
        }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to render diagram");
      }
    })();
    return () => {
      cancelled = true;
      const stale = document.getElementById(`d${id}`);
      if (stale) stale.remove();
    };
  }, [code]);

  if (err) {
    return (
      <div className="my-6 overflow-hidden rounded-xl" style={{ border: "1px solid var(--border-subtle)" }}>
        <pre className="overflow-x-auto p-4 text-sm" style={{ background: "var(--pre-bg)", color: "var(--pre-text)", margin: 0 }}>
          <code>{code}</code>
        </pre>
        <div className="px-3 py-2 text-[11px]" style={{ background: "var(--bg-hover)", color: "#b45309" }}>
          Mermaid diagram could not be rendered.
        </div>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="my-6 rounded-xl px-4 py-6 text-sm" style={{ background: "var(--bg-hover)", border: "1px solid var(--border-subtle)", color: "var(--text-tertiary)" }}>
        Rendering diagram...
      </div>
    );
  }

  return (
    <div
      className="mermaid-diagram my-6 overflow-x-auto rounded-xl p-4"
      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function CodeBlock({ className, children, ...props }: MdBlockProps) {
  const text = String(children);

  const langMatch = /language-([\w+-]+)/.exec(className || "");
  const rawLang = langMatch ? langMatch[1].toLowerCase() : "";

  // ```mermaid fences render as diagrams.
  if (rawLang === "mermaid" || rawLang === "flowchart" || rawLang === "sequence" || rawLang === "gantt") {
    return <MermaidBlock code={text.replace(/\n$/, "")} />;
  }

  // ```circuit fences render as inline schemdraw schematics in the browser.
  if (rawLang === "circuit" || rawLang === "schemdraw") {
    return <CircuitFence source={text.replace(/\n$/, "")} />;
  }

  if (isDiagram(text)) {
    return <DiagramBlock>{children}</DiagramBlock>;
  }

  const lines = text.trim().split("\n");
  if (lines.length >= 2 && lines.every((l) => ROADMAP_RE.test(l.trim())) && lines.every((l) => l.includes("→"))) {
    return <RoadmapBlock lines={lines.map((l) => l.trim())} />;
  }

  return <CodeBlockInner className={className} {...props}>{children}</CodeBlockInner>;
}

function CodeBlockInner({ className, children, ...props }: MdBlockProps) {
  const [copied, setCopied] = useState(false);

  const langMatch = /language-([\w+-]+)/.exec(className || "");
  const rawLang = langMatch ? langMatch[1].toLowerCase() : "";
  const langName = rawLang === "js" ? "javascript" : rawLang;

  const highlighted = useMemo(() => {
    const text = String(children).replace(/\n$/, "");
    if (langName && hljs.getLanguage(langName)) {
      return hljs.highlight(text, { language: langName, ignoreIllegals: true }).value;
    }
    try {
      return hljs.highlightAuto(text).value;
    } catch {
      return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
  }, [children, langName]);

  const handleCopy = useCallback(() => {
    const t = String(children).replace(/\n$/, "");
    navigator.clipboard.writeText(t).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [children]);

  return (
    <div className="code-block-wrapper group relative">
      <div className={`code-block-toolbar ${langName ? "" : "no-lang"}`}>
        {langName && (
          <span className="code-block-lang">{langName}</span>
        )}
        <button
          onClick={handleCopy}
          className="copy-btn flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition-all"
          style={{
            background: copied ? "rgba(34,197,94,0.2)" : "rgba(255,255,255,0.08)",
            color: copied ? "#22c55e" : "rgba(255,255,255,0.5)",
          }}
        >
          {copied ? (
            <>
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
              </svg>
              Copy
            </>
          )}
        </button>
      </div>
      <pre className={`overflow-x-auto rounded-xl ${langName ? "has-lang" : ""}`} style={{ background: "var(--pre-bg)", lineHeight: 1.45 }}>
        <code
          className={`hljs font-mono text-sm ${langName ? `language-${langName}` : ""}`}
          style={{ color: "var(--pre-text)", background: "transparent", padding: 0 }}
          dangerouslySetInnerHTML={{ __html: highlighted }}
          {...props}
        />
      </pre>
      {looksLikePython(String(children)) && <AnalyseButton source={String(children).replace(/\n$/, "")} title={langName || "python"} />}
    </div>
  );
}

function InlineCode({ children, ...props }: MdBlockProps) {
  return (
    <code
      className="rounded-md px-1.5 py-0.5 text-sm font-mono"
      style={{ background: "var(--code-bg)", color: "var(--code-text)" }}
      {...props}
    >
      {children}
    </code>
  );
}

const components: Components = {
  pre: ({ children }) => <>{children}</>,
  h1: ({ children, ...props }) => (
    <h1 className="text-3xl font-bold tracking-tight mb-6 mt-0 leading-tight" style={{ color: "var(--text-primary)" }} {...props}>
      {children}
    </h1>
  ),
  h2: ({ children, ...props }) => (
    <h2 className="text-xl font-semibold tracking-tight mt-10 mb-4 leading-snug" style={{ color: "var(--text-primary)" }} {...props}>
      {children}
    </h2>
  ),
  h3: ({ children, ...props }) => (
    <h3 className="text-lg font-semibold mt-8 mb-3 leading-snug" style={{ color: "var(--text-primary)" }} {...props}>
      {children}
    </h3>
  ),
  p: ({ children, ...props }) => (
    <p className="mb-5 leading-relaxed" style={{ color: "var(--text-secondary)" }} {...props}>
      {children}
    </p>
  ),
  ul: ({ children, ...props }) => (
    <ul className="mb-5 ml-5 space-y-1.5" style={{ color: "var(--text-secondary)" }} {...props}>
      {children}
    </ul>
  ),
  ol: ({ children, ...props }) => (
    <ol className="mb-5 ml-5 space-y-1.5" style={{ color: "var(--text-secondary)" }} {...props}>
      {children}
    </ol>
  ),
  li: ({ children, ...props }) => <li className="leading-relaxed" {...props}>{children}</li>,
  a: ({ children, href, ...props }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 transition-all" style={{ color: "var(--accent)", textDecorationColor: "color-mix(in srgb, var(--accent) 25%, transparent)" }}
       onMouseEnter={(e) => e.currentTarget.style.textDecorationColor = "var(--accent)"}
       onMouseLeave={(e) => e.currentTarget.style.textDecorationColor = "color-mix(in srgb, var(--accent) 25%, transparent)"}
       {...props}>
      {children}
    </a>
  ),
  blockquote: ({ children, ...props }) => (
    <blockquote className="mb-5 py-3 pl-5 pr-4 italic leading-relaxed" style={{ borderLeft: "3px solid var(--blockquote-border)", background: "var(--blockquote-bg)", color: "var(--text-secondary)", borderRadius: "0 10px 10px 0" }} {...props}>
      {children}
    </blockquote>
  ),
  code: ({ className, children, ...props }: MdBlockProps) => {
    const text = String(children);
    const isInline = !className && !text.includes("\n");
    return isInline ? <InlineCode {...props}>{children}</InlineCode> : <CodeBlock className={className} {...props}>{children}</CodeBlock>;
  },
  hr: (props) => <hr className="my-10" style={{ border: "none", height: "1px", background: "var(--divider-gradient)" }} {...props} />,
  table: ({ children, ...props }) => (
    <div className="mb-6 overflow-x-auto rounded-xl" style={{ border: "1px solid var(--table-border)" }}>
      <table className="min-w-full text-sm" {...props}>{children}</table>
    </div>
  ),
  thead: ({ children, ...props }) => <thead style={{ background: "var(--table-header-bg)" }} {...props}>{children}</thead>,
  th: ({ children, ...props }) => <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-tertiary)" }} {...props}>{children}</th>,
  td: ({ children, ...props }) => <td className="px-4 py-3" style={{ color: "var(--text-secondary)", borderTop: "1px solid var(--table-border)" }} {...props}>{children}</td>,
  tr: ({ children, ...props }) => <tr style={{ background: "transparent" }} {...props}>{children}</tr>,
  strong: ({ children, ...props }) => <strong style={{ fontWeight: 600, color: "var(--text-primary)" }} {...props}>{children}</strong>,
  em: ({ children, ...props }) => <em style={{ fontStyle: "italic", color: "var(--text-secondary)" }} {...props}>{children}</em>,
  img: ({ alt, src, ...props }) => (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary remote markdown, no known dimensions for Image optimization
    <img alt={alt || ""} src={src} className="my-6 rounded-xl max-w-full h-auto shadow-sm" style={{ border: "1px solid var(--border-subtle)" }} loading="lazy" {...props} />
  ),
};

interface MarkdownViewerProps {
  content: string;
  enableDropcap?: boolean;
}

export default function MarkdownViewer({ content, enableDropcap }: MarkdownViewerProps) {
  const normalized = useMemo(() => normalizeMathDelimiters(content), [content]);
  return (
    <div className={`reader-prose ${enableDropcap ? "has-dropcap" : ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
