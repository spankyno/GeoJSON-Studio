import { Fragment } from 'react';
import { parseMarkdown, type Block, type Inline } from '../../core/markdown/miniMarkdown';

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case 'text':
            return <Fragment key={i}>{n.text}</Fragment>;
          case 'br':
            return <br key={i} />;
          case 'bold':
            return (
              <strong key={i} className="font-semibold text-zinc-800 dark:text-zinc-100">
                <InlineNodes nodes={n.children} />
              </strong>
            );
          case 'code':
            return (
              <code key={i} className="px-1 rounded bg-zinc-100 dark:bg-white/[0.08] font-mono text-[11px]">
                {n.text}
              </code>
            );
          case 'link':
            return (
              <a
                key={i}
                href={n.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-600 dark:text-sky-400 underline underline-offset-2 break-words"
              >
                <InlineNodes nodes={n.children} />
              </a>
            );
        }
      })}
    </>
  );
}

function BlockNode({ block }: { block: Block }) {
  switch (block.type) {
    case 'heading':
      return (
        <h3 className="pt-2 font-display font-semibold text-[13px] text-zinc-900 dark:text-white">
          <InlineNodes nodes={block.children} />
        </h3>
      );
    case 'paragraph':
      return (
        <p>
          <InlineNodes nodes={block.children} />
        </p>
      );
    case 'list':
      return (
        <ul className="list-disc pl-5 space-y-0.5">
          {block.items.map((item, i) => (
            <li key={i}>
              <InlineNodes nodes={item} />
            </li>
          ))}
        </ul>
      );
  }
}

/** Renders trusted Markdown shipped with the app (see core/markdown/miniMarkdown.ts). */
export function MarkdownView({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="space-y-2.5">
      {blocks.map((b, i) => (
        <BlockNode key={i} block={b} />
      ))}
    </div>
  );
}
