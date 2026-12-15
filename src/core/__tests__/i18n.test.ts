import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { detectLocale, getLocale, LOCALE_STORAGE_KEY, LOCALES, setLocale, t, type Message } from '../../i18n';
import { es } from '../../i18n/locales/es';
import { en } from '../../i18n/locales/en';
import { renderTags } from '../../i18n/Trans';
import { compareText, formatDate, formatDecimal, formatInteger, formatList, formatPercent, intlLocale } from '../../i18n/format';
import { handleWorkerMessageAsync } from '../../workers/geoWorker';
import { crsExportNotice } from '../export/formatRules';
import { crsLabel } from '../projections/crs';
import { basemapLabel, BASEMAPS } from '../basemaps';
import { geospatialService } from '../../services/geospatialService';
import type { ExportOptions, GeoFeature } from '../../types/gis';

const DICTS: Record<string, Record<string, Message>> = {
  es: es as unknown as Record<string, Message>,
  en: en as unknown as Record<string, Message>,
};
const placeholders = (m: Message): string[] => [...new Set([...JSON.stringify(m).matchAll(/\{(\w+)\}/g)].map((x) => x[1]))].sort();

afterEach(async () => {
  vi.unstubAllGlobals();
  await setLocale('es');
});

describe('dictionaries', () => {
  it('every locale has exactly the same keys as Spanish', () => {
    const base = Object.keys(es).sort();
    for (const l of LOCALES) expect(Object.keys(DICTS[l.code]).sort(), l.code).toEqual(base);
  });

  it('every message has the same {placeholders} in every language (a translator cannot drop or rename one)', () => {
    for (const l of LOCALES) {
      for (const [key, msg] of Object.entries(DICTS[l.code])) {
        expect(placeholders(msg), `${l.code}:${key}`).toEqual(placeholders(DICTS.es[key]));
      }
    }
  });

  it('plural messages are plural in every language, with at least an "other" form', () => {
    for (const [key, msg] of Object.entries(DICTS.es)) {
      if (typeof msg === 'string') continue;
      for (const l of LOCALES) {
        const m = DICTS[l.code][key];
        expect(typeof m, `${l.code}:${key}`).toBe('object');
        expect((m as { other?: string }).other, `${l.code}:${key}`).toBeTruthy();
      }
    }
  });

  it('English is really translated: only brand names, abbreviations and symbols are left identical', () => {
    const allowed = new Set([
      'common.blog',
      'common.aitor_hub',
      'leftLayer.ext',
      'common.geojson_studio',
      'cursorReadout.lon',
      'cursorReadout.lat',
      'about.aitor_sanchez_gutierrez',
      'preferences.epsg_4326_wgs_84',
      'preferences.epsg_3857_web_mercator',
      'preferences.epsg_25830_etrs89_utm_30n',
      'cleaning.ha',
      'geometry.buffer',
      'rightTools.stats',
      'about.vite',
      'about.zustand',
      'attributeTable.virtual_suffix',
      'data.n_sel',
      'fields.calc',
      'geometry.sufijo_envelope',
      'geometry.sufijo_buffer',
      'geometry.from_to_features',
      'simplification.original_0m',
      'about.tailwind_css_v4',
      'about.lucide_react',
      'crsSelect.punto_cardinal_n',
      'crsSelect.punto_cardinal_s',
      'crsSelect.punto_cardinal_e',
    ]);
    const same = Object.keys(es).filter((k) => JSON.stringify(DICTS.es[k]) === JSON.stringify(DICTS.en[k]) && !allowed.has(k));
    expect(same).toEqual([]);
    const spanishLeft = Object.entries(DICTS.en)
      .filter(([k, m]) => !/aitor_sanchez/.test(k) && /[áéíóúñ¿¡]/i.test(JSON.stringify(m)))
      .map(([k]) => k);
    expect(spanishLeft).toEqual([]);
  });
});

/** All app source files (not tests, not the dictionaries). */
function sources(dir = join(process.cwd(), 'src')): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (['__tests__', 'test', 'locales'].includes(name)) continue;
      out.push(...sources(p));
    } else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe('source code', () => {
  it('has no dead messages: every key in the dictionary is used somewhere', () => {
    const code = sources()
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const dead = Object.keys(es).filter((k) => !code.includes(`'${k}'`) && !code.includes(`"${k}"`));
    expect(dead).toEqual([]);
  });

  it('has no Spanish text written straight into the code (it must go through t() / msg())', () => {
    const offenders: string[] = [];
    const ALLOWED = [
      /labelKey:/, // fallback names kept next to their key
      /loadClipper/, // developer-facing error, deliberately not translated
      /^\s*(\/\/|\*|\/\*)/, // comments
      /demoGeoJSON/,
    ];
    for (const f of sources()) {
      const rel = relative(process.cwd(), f);
      if (/demoGeoJSON|src\/i18n\//.test(rel)) continue;
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        // The formatter may put `label:` and its `labelKey:` on neighbouring lines of the same object
        const fallbackLabel = /^\s*label:/.test(line) && /labelKey:/.test(lines[i + 1] ?? '');
        if (/[áéíóúñÁÉÍÓÚÑ¿¡]/.test(line) && !fallbackLabel && !ALLOWED.some((a) => a.test(line)))
          offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 90)}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('t(): lookup, interpolation and plurals', () => {
  it('interpolates {params}, leaves unknown placeholders visible and returns the key if it is missing', () => {
    expect(t('topBar.deshacer_label', { label: 'Buffer' })).toBe('Deshacer: Buffer (Ctrl+Z)');
    expect(t('topBar.deshacer_label')).toBe('Deshacer: {label} (Ctrl+Z)');
    expect(t('no.existe' as never)).toBe('no.existe');
  });

  it('picks the plural form with Intl.PluralRules of the active language', async () => {
    expect(t('attributeTable.n_registros', { count: 1 })).toBe('1 registro');
    expect(t('attributeTable.n_registros', { count: 5 })).toBe('5 registros');
    await setLocale('en');
    expect(t('attributeTable.n_registros', { count: 1 })).toBe('1 record');
    expect(t('attributeTable.n_registros', { count: 5 })).toBe('5 records');
  });

  it('switching language changes every message, and switching back restores it', async () => {
    expect(t('common.cancelar')).toBe('Cancelar');
    await setLocale('en');
    expect(getLocale()).toBe('en');
    expect(t('common.cancelar')).toBe('Cancel');
    await setLocale('es');
    expect(t('common.cancelar')).toBe('Cancelar');
  });
});

describe('language detection', () => {
  const store = (init: Record<string, string> = {}) => {
    const m = new Map(Object.entries(init));
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  };
  it('saved choice > browser language > Spanish', () => {
    store({ [LOCALE_STORAGE_KEY]: 'en' });
    vi.stubGlobal('navigator', { languages: ['es-ES'] });
    expect(detectLocale()).toBe('en');
    store();
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'en-US', 'es'] });
    expect(detectLocale()).toBe('en'); // first supported language in the browser's order
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'de'] });
    expect(detectLocale()).toBe('es');
    store({ [LOCALE_STORAGE_KEY]: 'klingon' });
    expect(detectLocale()).toBe('es');
  });
  it('a broken localStorage does not break detection', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    vi.stubGlobal('navigator', { languages: ['en-GB'] });
    expect(detectLocale()).toBe('en');
  });
});

describe('l10n: numbers, dates, lists and sorting follow language AND region', () => {
  it('numbers use the separators of the language', async () => {
    vi.stubGlobal('navigator', { languages: [] });
    expect(formatInteger(12345)).toBe('12.345');
    expect(formatDecimal(3.14159, 2)).toBe('3,14');
    await setLocale('en');
    expect(formatInteger(12345)).toBe('12,345');
    expect(formatDecimal(3.14159, 2)).toBe('3.14');
    expect(formatPercent(0.256, 1)).toBe('25.6%');
  });

  it("uses the browser's regional variant of the active language (es-MX, en-US)", async () => {
    vi.stubGlobal('navigator', { languages: ['en-US', 'es-MX'] });
    expect(intlLocale()).toBe('es-MX');
    await setLocale('en');
    expect(intlLocale()).toBe('en-US');
    vi.stubGlobal('navigator', { languages: [] });
    expect(intlLocale()).toBe('en-GB'); // default region of English
  });

  it('dates are written the local way, and invalid dates do not throw', async () => {
    vi.stubGlobal('navigator', { languages: [] });
    const d = new Date(Date.UTC(2026, 10, 12, 12));
    const es1 = formatDate(d);
    await setLocale('en');
    const en1 = formatDate(d);
    expect(es1).not.toBe(en1);
    expect(es1).toMatch(/nov/i);
    expect(en1).toMatch(/Nov/);
    expect(formatDate('no es una fecha')).toBe('—');
  });

  it('lists use the local conjunction', async () => {
    vi.stubGlobal('navigator', { languages: [] });
    expect(formatList(['a', 'b', 'c'])).toBe('a, b y c');
    await setLocale('en');
    expect(formatList(['a', 'b', 'c'])).toBe('a, b and c'); // en-GB: no Oxford comma
  });

  it('sorting is language-aware: ñ is a letter of its own in Spanish', async () => {
    vi.stubGlobal('navigator', { languages: [] });
    expect(['ñu', 'nz'].sort(compareText)).toEqual(['nz', 'ñu']);
    await setLocale('en');
    expect(['ñu', 'nz'].sort(compareText)).toEqual(['ñu', 'nz']);
  });

  it('formatBytes uses the local decimal separator (and keeps its one/two decimals)', async () => {
    vi.stubGlobal('navigator', { languages: [] });
    expect(geospatialService.formatBytes(1536)).toBe('1,5 KB');
    expect(geospatialService.formatBytes(1.5 * 1048576)).toBe('1,50 MB');
    await setLocale('en');
    expect(geospatialService.formatBytes(1536)).toBe('1.5 KB');
  });

  it('files are never localised: exported numbers keep "." whatever the language', async () => {
    await setLocale('en');
    const f: GeoFeature = { type: 'Feature', id: 1, properties: { v: 1234.5 }, geometry: { type: 'Point', coordinates: [-3.7, 40.4] } };
    const opts: ExportOptions = {
      format: 'csv',
      scope: 'active',
      crs: 'EPSG:4326',
      sourceCrs: 'EPSG:4326',
      precision: 6,
      selectedProperties: [],
      fileName: 'x',
      minify: false,
    };
    const { generateExportContent } = await import('../export/generate');
    expect(generateExportContent([f], opts).content).toContain('1234.5');
    expect(generateExportContent([f], { ...opts, format: 'geojson' }).content).toContain('-3.7');
  });
});

describe('messages produced outside React follow the language too', () => {
  const gpx: ExportOptions = {
    format: 'gpx',
    scope: 'active',
    crs: 'EPSG:4326',
    sourceCrs: 'EPSG:4326',
    precision: 6,
    selectedProperties: [],
    fileName: 'x',
    minify: false,
  };
  const poly: GeoFeature = {
    type: 'Feature',
    id: 1,
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    },
  };

  it('the worker translates its warnings into the language the job asked for', async () => {
    const run = async (locale: 'es' | 'en') => {
      const out = await handleWorkerMessageAsync({
        id: 'a',
        type: 'export',
        groups: [{ crs: 'EPSG:4326', features: [poly] }],
        options: gpx,
        locale,
      });
      return (out as { result: { warnings: string[] } }).result.warnings.join(' ');
    };
    expect(await run('es')).toMatch(/GPX no tiene polígonos/);
    expect(await run('en')).toMatch(/GPX has no polygons/);
    expect(getLocale()).toBe('en'); // the worker keeps the language of the last job until another one asks otherwise
  });

  it('CRS notices, CRS names and basemap names are translated', async () => {
    const src = [{ name: 'Parcelas', crs: 'EPSG:25830' }];
    expect(crsExportNotice('geojson', src)).toMatch(/solo admite WGS84/);
    expect(crsLabel('EPSG:4326')).toBe('WGS 84 (geográficas)');
    expect(basemapLabel(BASEMAPS.find((b) => b.id === 'none')!)).toBe('Sin mapa base');
    await setLocale('en');
    expect(crsExportNotice('geojson', src)).toMatch(/only supports WGS84/);
    expect(crsLabel('EPSG:4326')).toBe('WGS 84 (geographic)');
    expect(crsLabel('EPSG:25830')).toBe('ETRS89 / UTM 30N'); // code names are not translated
    expect(basemapLabel(BASEMAPS.find((b) => b.id === 'none')!)).toBe('No basemap');
    expect(basemapLabel(BASEMAPS.find((b) => b.id === 'osm-tiles')!)).toBe('OpenStreetMap');
  });
});

describe('<Trans> markup', () => {
  it('keeps the tags where the translator put them', async () => {
    const tags = { b: (c: unknown) => createElement('strong', null, c as string) };
    const html = (s: string) => renderToStaticMarkup(createElement('p', null, ...renderTags(s, tags as never)));
    expect(html('el <b>centro</b> de la capa')).toBe('<p>el <strong>centro</strong> de la capa</p>');
    expect(html('the layer <b>centre</b>')).toBe('<p>the layer <strong>centre</strong></p>');
    expect(html('<b>x</b> y <i>z</i>')).toContain('&lt;i&gt;z&lt;/i&gt;'); // an unknown tag stays as (escaped) text, never as HTML
  });
});
