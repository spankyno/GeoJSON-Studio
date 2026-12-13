import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, safeHref, type Block, type Inline } from '../markdown/miniMarkdown';
import policy from '../../content/privacidad.md?raw';

const plain = (nodes: Inline[]): string =>
  nodes
    .map((n) => (n.type === 'text' || n.type === 'code' ? n.text : n.type === 'br' ? '\n' : plain(n.children)))
    .join('');
const links = (nodes: Inline[]): string[] =>
  nodes.flatMap((n) => (n.type === 'link' ? [n.href] : n.type === 'bold' ? links(n.children) : []));

describe('safeHref', () => {
  it('only allows http, https and mailto', () => {
    expect(safeHref('https://a.b/c')).toBe('https://a.b/c');
    expect(safeHref('http://a.b')).toBe('http://a.b');
    expect(safeHref('mailto:x@y.z')).toBe('mailto:x@y.z');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<b>x</b>')).toBeNull();
    expect(safeHref('//evil.example')).toBeNull();
    expect(safeHref('/relative')).toBeNull();
  });
});

describe('parseInline', () => {
  it('bold, code, links and escapes', () => {
    const n = parseInline('**negrita** `code` [web](https://a.b) 1\\. punto');
    expect(n.map((x) => x.type)).toEqual(['bold', 'text', 'code', 'text', 'link', 'text']);
    expect(plain(n)).toBe('negrita code web 1. punto');
    expect(links(n)).toEqual(['https://a.b']);
  });

  it('a link with an unsafe scheme stays plain text and is NOT a link', () => {
    const n = parseInline('[haz clic](javascript:alert(1))');
    expect(links(n)).toEqual([]);
    expect(plain(n)).toBe('[haz clic](javascript:alert(1))');
  });

  it('raw HTML is shown as text, never interpreted', () => {
    const n = parseInline('<img src=x onerror=alert(1)> y <script>alert(1)</script>');
    expect(links(n)).toEqual([]);
    expect(plain(n)).toContain('<img src=x onerror=alert(1)>');
    expect(plain(n)).toContain('<script>alert(1)</script>');
    expect(n.every((x) => x.type === 'text')).toBe(true);
  });

  it('<u> tags are dropped and bare URLs become links without trailing punctuation', () => {
    const n = parseInline('Visita <u>https://ejemplo.org/pagina</u>, gracias. Y https://otro.es/x.');
    expect(links(n)).toEqual(['https://ejemplo.org/pagina', 'https://otro.es/x']);
    expect(plain(n)).toBe('Visita https://ejemplo.org/pagina, gracias. Y https://otro.es/x.');
  });

  it('<autolinks>', () => {
    expect(links(parseInline('<https://a.b>'))).toEqual(['https://a.b']);
    expect(links(parseInline('<mailto:a@b.c>'))).toEqual(['mailto:a@b.c']);
    expect(links(parseInline('<javascript:alert(1)>'))).toEqual([]);
  });
});

describe('parseMarkdown', () => {
  it('headings, paragraphs and lists', () => {
    const b = parseMarkdown('### 1\\. Título\n\nPárrafo uno\ncontinúa aquí.\n\n-   a\n-   b\n\nFin');
    expect(b.map((x) => x.type)).toEqual(['heading', 'paragraph', 'list', 'paragraph']);
    expect((b[0] as Extract<Block, { type: 'heading' }>).level).toBe(3);
    expect(plain((b[0] as Extract<Block, { type: 'heading' }>).children)).toBe('1. Título');
    expect(plain((b[1] as Extract<Block, { type: 'paragraph' }>).children)).toBe('Párrafo uno continúa aquí.');
    expect((b[2] as Extract<Block, { type: 'list' }>).items.map(plain)).toEqual(['a', 'b']);
  });

  it('two trailing spaces are a hard line break; CRLF is understood', () => {
    const b = parseMarkdown('línea uno  \r\nlínea dos\r\n');
    expect(plain((b[0] as Extract<Block, { type: 'paragraph' }>).children)).toBe('línea uno\nlínea dos');
  });

  it('empty input gives no blocks', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('  \n \n')).toEqual([]);
  });
});

describe('the real privacy policy (src/content/privacidad.md)', () => {
  const blocks = parseMarkdown(policy);
  const text = blocks
    .map((b) => (b.type === 'list' ? b.items.map(plain).join('\n') : plain(b.children)))
    .join('\n');

  it('has the 11 numbered sections as headings, in order', () => {
    const heads = blocks.filter((b): b is Extract<Block, { type: 'heading' }> => b.type === 'heading').map((b) => plain(b.children));
    expect(heads).toHaveLength(11);
    expect(heads[0]).toBe('1. Responsable del tratamiento');
    expect(heads[10]).toBe('11. Cambios en la política');
  });

  it('keeps the key content: owner, retention and the legal basis', () => {
    expect(text).toContain('Aitor Sánchez Gutiérrez');
    expect(text).toContain('24 meses');
    expect(text).toContain('artículo 6.1.f del RGPD');
    expect(text).toContain('app_id + IP + User-Agent');
    expect(text).not.toContain('**'); // no raw markup left over
    expect(text).not.toContain('\\.');
  });

  it('turns the e-mail and the web addresses into safe links', () => {
    const all = blocks.flatMap((b) => (b.type === 'list' ? b.items.flatMap(links) : links(b.children)));
    expect(all).toContain('mailto:blog.cottage627@passinbox.com');
    expect(all).toContain('https://aitorsanchez.pages.dev/contacto');
    expect(all).toContain('http://www.aepd.es/');
    expect(all.every((h) => /^(https?:|mailto:)/.test(h))).toBe(true);
  });

  it('the data list of section 2 and the rights list of section 8 are lists', () => {
    const lists = blocks.filter((b): b is Extract<Block, { type: 'list' }> => b.type === 'list');
    expect(lists.length).toBeGreaterThanOrEqual(3);
    expect(lists.some((l) => l.items.length === 6 && plain(l.items[0]) === 'Acceso')).toBe(true);
  });
});
