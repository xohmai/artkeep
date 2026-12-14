/* Markdown：渲染后的阅读版式。单独打包，打开 Markdown 文件时才加载。 */

import type { ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/code-block";

function MarkdownCode({ className, children, node, ...props }: ComponentProps<"code"> & { node?: unknown }) {
  const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
  const text = String(children ?? "").replace(/\n$/, "");
  const inline = !String(children).includes("\n") && !className?.includes("language-");
  if (inline) return <code className={className} {...props}>{children}</code>;
  return <CodeBlock code={text} lang={language} className="my-4" />;
}

export function MarkdownViewer({ text }: { text: string }) {
  return (
    <div className="h-full overflow-auto" tabIndex={0} aria-label="Markdown 文档">
      <article className="md-body mx-auto w-full max-w-[860px] px-8 py-10 sm:px-12 lg:px-14 lg:py-12 animate-rise-in">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            pre: ({ children }) => <>{children}</>,
            code: MarkdownCode,
            a: ({ children, href, ...props }) => (
              <a {...props} href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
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
