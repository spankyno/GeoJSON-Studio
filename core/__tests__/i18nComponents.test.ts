import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLocale } from '../../i18n';
import { PreferencesModal } from '../../components/modals/PreferencesModal';
import { AboutModal } from '../../components/modals/AboutModal';
import { RightToolsPanel } from '../../components/layout/RightToolsPanel';
import { MapToolbar } from '../../components/map/MapToolbar';

afterEach(async () => {
  await setLocale('es');
});

const html = (c: React.FunctionComponent<never>, props: object = {}) =>
  renderToStaticMarkup(createElement(c as React.FunctionComponent<object>, props));

describe('real components render in the active language', () => {
  it('Preferences: labels, options and the language selector itself', async () => {
    const es = html(PreferencesModal);
    expect(es).toContain('Tema de interfaz');
    expect(es).toContain('<option value="es" lang="es" selected="">Español</option>');
    expect(es).toContain('<option value="en" lang="en">English</option>');
    expect(es).toContain('15 filas');
    await setLocale('en');
    const en = html(PreferencesModal);
    expect(en).toContain('Interface theme');
    expect(en).toContain('<option value="en" lang="en" selected="">English</option>');
    expect(en).toContain('15 rows');
    expect(en).not.toContain('Tema de interfaz');
  });

  it('About: cards built from module-level data (msg keys) are translated when drawn', async () => {
    expect(html(AboutModal)).toContain('Explorador multicapa');
    await setLocale('en');
    const en = html(AboutModal);
    expect(en).toContain('Multi-layer explorer');
    expect(en).not.toContain('Explorador multicapa');
  });

  it('tab bars and toolbars (data in module constants) follow the language', async () => {
    expect(html(RightToolsPanel)).toContain('Limpieza');
    expect(html(MapToolbar, { onToolChange: () => {}, onFitAll: () => {} })).toContain('Desplazar (H)');
    await setLocale('en');
    expect(html(RightToolsPanel)).toContain('Cleaning');
    expect(html(MapToolbar, { onToolChange: () => {}, onFitAll: () => {} })).toContain('Pan (H)');
  });
});
