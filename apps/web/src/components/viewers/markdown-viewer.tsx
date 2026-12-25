/* Markdown：渲染后的阅读版式。单独打包，打开 Markdown 文件时才加载。 */

import { useMemo, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/code-block";
import { contentUrl, type SharedAccess } from "@/lib/content";
import { createArtifactFileIndex, isExternalOrSpecialUrl } from "@/lib/markdown-links";
import type { ArtifactFile } from "@/lib/types";

interface MarkdownViewerProps {
  text: string;
  filePath?: string;
  files?: readonly ArtifactFile[];
  access?: SharedAccess;
  onSelectFile?: (path: string) => void;
  fileHref?: (path: string) => string;
}

function MarkdownCode({ className, children, node, ...props }: ComponentProps<"code"> & { node?: unknown }) {
  const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
  const text = String(children ?? "").replace(/\n$/, "");
  const inline = !String(children).includes("\n") && !className?.includes("language-");
  if (inline) return <code className={className} {...props}>{children}</code>;
  return <CodeBlock code={text} lang={language} className="my-4" />;
}

export function MarkdownViewer({ text, filePath, files, access, onSelectFile, fileHref }: MarkdownViewerProps) {
  const fileIndex = useMemo(() => createArtifactFileIndex(files ?? []), [files]);

  return (
    <div className="h-full overflow-auto" tabIndex={0} aria-label="Markdown 文档">
      <article className="md-body mx-auto w-full max-w-[860px] px-8 py-10 sm:px-12 lg:px-14 lg:py-12 animate-rise-in">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            pre: ({ children }) => <>{children}</>,
            code: MarkdownCode,
            img: ({ src, alt, node, ...props }) => {
              if (typeof src !== "string") return null;
              const rawSrc = src.trim();
              if (!rawSrc) return null;
              if (!isExternalOrSpecialUrl(rawSrc)) {
                const matched = filePath ? fileIndex.match(filePath, rawSrc) : null;
                if (matched?.contentId) {
                  return <img {...props} src={contentUrl(matched, access)} alt={alt ?? ""} loading="lazy" />;
                }
                const label = alt?.trim() || rawSrc;
                return (
                  <span
                    className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-dashed border-line-2 bg-code-bg px-2.5 py-1 text-xs text-fg-3"
                    title={rawSrc}
                  >
                    <span className="truncate font-mono text-fg-2">{label}</span>
                    <span>（图片未在工件中找到）</span>
                  </span>
                );
              }
              return <img {...props} src={rawSrc} alt={alt ?? ""} loading="lazy" />;
            },
            a: ({ children, href, node, onClick, ...props }) => {
              const rawHref = typeof href === "string" ? href.trim() : "";
              if (rawHref.startsWith("#")) {
                return (
                  <a {...props} href={rawHref} onClick={onClick}>
                    {children}
                  </a>
                );
              }
              if (rawHref && !isExternalOrSpecialUrl(rawHref) && filePath && onSelectFile) {
                const matched = fileIndex.match(filePath, rawHref);
                if (matched) {
                  const resolvedHref = fileHref ? fileHref(matched.path) : "#";
                  return (
                    <a
                      {...props}
                      href={resolvedHref}
                      onClick={(event) => {
                        onClick?.(event);
                        if (event.defaultPrevented) return;
                        if (!fileHref || (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0)) {
                          event.preventDefault();
                          onSelectFile(matched.path);
                        }
                      }}
                    >
                      {children}
                    </a>
                  );
                }
              }
              return (
                <a {...props} href={href} onClick={onClick} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              );
            },
            input: (props) => <input {...props} disabled={false} readOnly />,
            table: ({ children }) => (
              <div className="mb-4 overflow-x-auto rounded-lg border border-line-2">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {text}
        </ReactMarkdown>
      </article>
    </div>
  );
}
