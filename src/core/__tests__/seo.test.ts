import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { es } from '../../i18n/locales/es';
import { en } from '../../i18n/locales/en';

const root = process.cwd();
const html = readFileSync(join(root, 'index.html'), 'utf8');
const read = (f: string) => readFileSync(join(root, 'public', f), 'utf8');
const meta = (attr: 'name' | 'property', key: string) => html.match(new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`, 's'))?.[1];

describe('index.html · tracking and ownership', () => {
  it('loads the analytics tracker for this app, asynchronously, exactly once', () => {
    const tags = html.match(/<script[^>]*tracker\.js[^>]*>/g) ?? [];
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain('src="https://aitors-hub-dashboard.asanchezgu.workers.dev/tracker.js"');
    expect(tags[0]).toContain('data-app="geojson-studio"');
    expect(tags[0]).toContain('data-key="ak_9629520befd74965aa88912a7a0ba6e0"');
    expect(tags[0]).toMatch(/\basync\b/);
    expect(tags[0]).not.toMatch(/type="module"/);
  });

  it('keeps the tracker inside the block that the dev server strips', () => {
    const block = html.match(/<!-- tracker:start -->([\s\S]*?)<!-- tracker:end -->/)?.[1] ?? '';
    expect(block).toContain('tracker.js');
  });

  it('has the Google Search Console verification tag, once, in <head>', () => {
    const tag = '<meta name="google-site-verification" content="fK2gZcSYwHHPqDFWdIB5WD1eVONqa6kwIFqkRDRyX4g" />';
    expect(html.split(tag)).toHaveLength(2);
    expect(html.indexOf(tag)).toBeLessThan(html.indexOf('</head>'));
  });
});

describe('index.html · SEO basics', () => {
  it('has one title and a description of a length search engines show in full', () => {
    expect(html.match(/<title>/g)).toHaveLength(1);
    const title = html.match(/<title>([^<]*)<\/title>/)![1];
    expect(title.length).toBeLessThanOrEqual(65);
    const desc = meta('name', 'description')!;
    expect(desc.length).toBeGreaterThanOrEqual(70);
    expect(desc.length).toBeLessThanOrEqual(160);
  });

  it('the runtime title/description (which replace the static ones) say the same as the HTML in Spanish', () => {
    expect(es['meta.titulo']).toBe(html.match(/<title>([^<]*)<\/title>/)![1]);
    expect(es['meta.descripcion']).toBe(meta('name', 'description'));
    expect(meta('property', 'og:description')).toBe(meta('name', 'description'));
    const enTitle = en['meta.titulo'];
    const enDesc = en['meta.descripcion'];
    expect(typeof enTitle === 'string' && enTitle.length <= 65).toBe(true);
    expect(typeof enDesc === 'string' && enDesc.length <= 160).toBe(true);
  });

  it('has one canonical URL that matches og:url, and indexable robots directives', () => {
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)![1];
    expect(canonical).toBe(meta('property', 'og:url'));
    expect(meta('name', 'robots')).toMatch(/^index,follow/);
    expect(meta('name', 'robots')).not.toMatch(/noindex|nofollow/);
  });

  it('has a complete share card with an image of the declared size', () => {
    for (const k of ['og:title', 'og:description', 'og:image', 'og:image:alt', 'og:image:width', 'og:image:height'])
      expect(meta('property', k), k).toBeTruthy();
    for (const k of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) expect(meta('name', k), k).toBeTruthy();
    expect(existsSync(join(root, 'public', 'og-image.jpg'))).toBe(true);
  });

  it('has valid JSON-LD for a free web application', () => {
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1];
    const ld = JSON.parse(json);
    expect(ld['@type']).toBe('WebApplication');
    expect(ld.url).toBe(html.match(/<link rel="canonical" href="([^"]+)"/)![1]);
    expect(ld.offers.price).toBe('0');
    expect(ld.featureList.length).toBeGreaterThan(3);
  });

  it('has a descriptive <h1> in the static HTML, and exactly one', () => {
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html).toMatch(/<h1>[^<]*GeoJSON[^<]*<\/h1>/);
  });

  it('declares icons and a manifest that exist', () => {
    for (const href of html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="\/([^"]+)"/g)) {
      expect(existsSync(join(root, 'public', href[1])), href[1]).toBe(true);
    }
    const manifest = JSON.parse(read('site.webmanifest'));
    for (const icon of manifest.icons) expect(existsSync(join(root, 'public', icon.src.slice(1))), icon.src).toBe(true);
  });
});

describe('index.html · Core Web Vitals', () => {
  it('does not block the first paint on external CSS or scripts', () => {
    const blockingStyles = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].filter(
      (m) => !/media="print"/.test(m[0]) && !m.input!.slice(0, m.index).endsWith('<noscript>\n      '),
    );
    // the only stylesheet outside <noscript> is the font one, loaded with media="print" + onload
    expect(blockingStyles.map((m) => m[0]).filter((t) => !/noscript/.test(t))).toHaveLength(0);
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/g)) expect(m[0]).toMatch(/async|defer|type="module"/);
  });

  it('paints something before the app mounts (static shell inside #root)', () => {
    expect(html).toMatch(/<div id="root">\s*<div id="boot"/);
  });

  it('gives mobile browsers a theme colour and the safe-area viewport', () => {
    expect(meta('name', 'theme-color')).toBe('#111317');
    expect(meta('name', 'viewport')).toContain('viewport-fit=cover');
  });
});

describe('public/ · crawl files and cache headers', () => {
  it('robots.txt allows crawling and points to the sitemap', () => {
    const robots = read('robots.txt');
    expect(robots).toMatch(/User-agent: \*\s+Allow: \//);
    expect(robots).not.toMatch(/Disallow: \/\s*$/m);
    expect(robots).toContain('Sitemap: https://geojson-studio.pages.dev/sitemap.xml');
  });

  it('sitemap.xml lists the canonical URL', () => {
    expect(read('sitemap.xml')).toContain('<loc>https://geojson-studio.pages.dev/</loc>');
  });

  it('_headers caches fingerprinted assets for good, but always revalidates the HTML', () => {
    const headers = read('_headers');
    expect(headers).toMatch(/\/assets\/\*\s+Cache-Control: public, max-age=31536000, immutable/);
    expect(headers).toMatch(/\n\/\n\s+Cache-Control: public, max-age=0, must-revalidate/);
    expect(headers).toContain('X-Content-Type-Options: nosniff');
  });
});
