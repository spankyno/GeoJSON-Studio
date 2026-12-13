/**
 * A tiny Markdown parser for the legal text shown in the app (headings, paragraphs, bullet lists,
 * **bold**, `code`, [links](url), <autolinks> and bare URLs). It produces a plain data tree that the
 * UI renders as React elements, so nothing is ever injected as HTML. Links are limited to
 * http(s) and mailto. It is NOT a general Markdown implementation.
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'br' };

export type Block =
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; items: Inline[][] };

/** Only http, https and mailto links are rendered as links. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  return /^(https?:\/\/|mailto:)/i.test(h) ? h : null;
}

const ESCAPABLE = '\\`*_{}[]()#+-.!<>|~"';

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = (): void => {
    if (text) out.push({ type: 'text', text });
    text = '';
  };
  const link = (href: string, children: Inline[], raw: string): void => {
    const safe = safeHref(href);
    if (safe) {
      flush();
      out.push({ type: 'link', href: safe, children });
    } else {
      text += raw; // unsafe scheme: keep it as plain text, never as a link
    }
  };

  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;

    if (src[i] === '\\' && i + 1 < src.length && ESCAPABLE.includes(src[i + 1])) {
      text += src[i + 1];
      i += 2;
    } else if ((m = rest.match(/^<\/?u>/i))) {
      i += m[0].length; // underline tags are dropped
    } else if ((m = rest.match(/^\*\*([^*]+?)\*\*/))) {
      flush();
      out.push({ type: 'bold', children: parseInline(m[1]) });
      i += m[0].length;
    } else if ((m = rest.match(/^`([^`]+)`/))) {
      flush();
      out.push({ type: 'code', text: m[1] });
      i += m[0].length;
    } else if ((m = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/))) {
      link(m[2], parseInline(m[1]), m[0]);
      i += m[0].length;
    } else if ((m = rest.match(/^<((?:https?:\/\/|mailto:)[^>\s]+)>/i))) {
      link(m[1], [{ type: 'text', text: m[1] }], m[0]);
      i += m[0].length;
    } else if ((m = rest.match(/^https?:\/\/[^\s<>)\]]+/i)) && (i === 0 || !/[\w/]/.test(src[i - 1]))) {
      const url = m[0].replace(/[.,;:!?]+$/, ''); // trailing punctuation is not part of the URL
      link(url, [{ type: 'text', text: url }], url);
      i += url.length;
    } else {
      text += src[i];
      i++;
    }
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: Inline[][] | null = null;

  const flushPara = (): void => {
    if (para.length === 0) return;
    const children: Inline[] = [];
    para.forEach((line, idx) => {
      const hardBreak = / {2,}$/.test(line);
      children.push(...parseInline(line.trim()));
      if (idx < para.length - 1) children.push(hardBreak ? { type: 'br' } : { type: 'text', text: ' ' });
    });
    blocks.push({ type: 'paragraph', children });
    para = [];
  };
  const flushList = (): void => {
    if (list) blocks.push({ type: 'list', items: list });
    list = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, (ws) => (ws.length >= 2 ? '  ' : ''));
    if (line.trim() === '') {
      flushPara();
      flushList();
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara();
      flushList();
      blocks.push({ type: 'heading', level: h[1].length, children: parseInline(h[2].trim()) });
      continue;
    }
    const li = line.match(/^\s*[-*]\s+(.*)$/);
    if (li) {
      flushPara();
      list ??= [];
      list.push(parseInline(li[1].trim()));
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}
