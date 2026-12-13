import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectStorage, resetProjectStorageForTests, type SavedProjectPayload } from '../../services/projectStorage';
import { useStudioStore } from '../../store/useStudioStore';
import type { GeoLayer } from '../../types/gis';

const LEGACY_KEY = 'geojson_studio_project_v1';

/** Minimal localStorage with an optional size limit, to test migration and the "full" case. */
class MemoryStorage {
  private data = new Map<string, string>();
  constructor(private limit = Infinity) {}
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (v.length > this.limit) {
      const e = new Error('full');
      e.name = 'QuotaExceededError';
      throw e;
    }
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}
const g = globalThis as unknown as { localStorage?: MemoryStorage; indexedDB?: unknown };

const layer = (id: string, n = 3): GeoLayer => ({
  id,
  name: id,
  visible: true,
  locked: false,
  color: '#fff',
  opacity: 1,
  crs: 'EPSG:25830',
  features: Array.from({ length: n }, (_, i) => ({
    type: 'Feature' as const,
    id: i,
    properties: { n: i, s: `fila ${i}`, nul: null },
    geometry: { type: 'Point' as const, coordinates: [500000 + i, 4400000] },
  })),
  geometryType: 'Point',
  createdAt: '2026-12-01T00:00:00.000Z',
});
const project = (name = 'Mi proyecto', layers = [layer('a'), layer('b')]): SavedProjectPayload => ({
  projectName: name,
  crs: 'EPSG:4326',
  savedAt: '2026-12-01T10:00:00.000Z',
  layers,
});

beforeEach(() => {
  g.indexedDB = new IDBFactory();
  g.localStorage = new MemoryStorage();
  resetProjectStorageForTests();
});

describe('projectStorage (IndexedDB)', () => {
  it('finds nothing when nothing was saved', async () => {
    expect(await projectStorage.load()).toEqual({ project: null, kind: 'indexeddb', migrated: false });
  });

  it('saves and loads the whole project unchanged', async () => {
    const p = project();
    expect(await projectStorage.save(p)).toEqual({ ok: true, kind: 'indexeddb' });
    const r = await projectStorage.load();
    expect(r.kind).toBe('indexeddb');
    expect(r.migrated).toBe(false);
    expect(r.project).toMatchObject({ ...p, schemaVersion: 2 });
    expect(r.project!.layers[0].features[1].properties).toEqual({ n: 1, s: 'fila 1', nul: null });
  });

  it('a second save replaces the first', async () => {
    await projectStorage.save(project('uno'));
    await projectStorage.save(project('dos', [layer('solo')]));
    const r = await projectStorage.load();
    expect(r.project!.projectName).toBe('dos');
    expect(r.project!.layers.map((l) => l.id)).toEqual(['solo']);
  });

  it('holds a project far beyond the ~5 MB of localStorage', async () => {
    const big = project('grande', [layer('big', 60_000)]); // ~ 6+ MB as JSON
    expect(JSON.stringify(big).length).toBeGreaterThan(5_000_000);
    expect((await projectStorage.save(big)).ok).toBe(true);
    const r = await projectStorage.load();
    expect(r.project!.layers[0].features).toHaveLength(60_000);
  });

  it('ignores a stored value that is not a project', async () => {
    // write garbage straight into the store
    const db: IDBDatabase = await new Promise((res, rej) => {
      const q = (g.indexedDB as IDBFactory).open('geojson-studio', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('projects');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    await new Promise<void>((res) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ layers: 'nope' }, 'current');
      tx.oncomplete = () => res();
    });
    db.close();
    resetProjectStorageForTests();
    expect((await projectStorage.load()).project).toBeNull();
  });
});

describe('migration from localStorage', () => {
  it('copies an old project into IndexedDB and then removes the old copy', async () => {
    g.localStorage!.setItem(LEGACY_KEY, JSON.stringify(project('antiguo')));
    const r = await projectStorage.load();
    expect(r.migrated).toBe(true);
    expect(r.kind).toBe('indexeddb');
    expect(r.project!.projectName).toBe('antiguo');
    expect(g.localStorage!.getItem(LEGACY_KEY)).toBeNull();
    // and it is really in IndexedDB now
    resetProjectStorageForTests();
    const again = await projectStorage.load();
    expect(again.migrated).toBe(false);
    expect(again.project!.projectName).toBe('antiguo');
  });

  it('keeps the old copy if the new write cannot be confirmed', async () => {
    g.localStorage!.setItem(LEGACY_KEY, JSON.stringify(project('antiguo')));
    // IndexedDB can be read (empty) but not written
    const real = new IDBFactory();
    g.indexedDB = real;
    const origOpen = real.open.bind(real);
    real.open = ((name: string, v?: number) => {
      const req = origOpen(name, v);
      req.addEventListener('success', () => {
        const db = req.result;
        db.transaction = (() => {
          throw new DOMException('denied', 'SecurityError');
        }) as never;
      });
      return req;
    }) as never;
    const r = await projectStorage.load();
    expect(r.project!.projectName).toBe('antiguo');
    expect(g.localStorage!.getItem(LEGACY_KEY)).not.toBeNull();
  });

  it('does not delete a corrupt old copy', async () => {
    g.localStorage!.setItem(LEGACY_KEY, '{ esto no es json');
    const r = await projectStorage.load();
    expect(r.project).toBeNull();
    expect(g.localStorage!.getItem(LEGACY_KEY)).toBe('{ esto no es json');
  });

  it('a successful save removes a stale old copy', async () => {
    g.localStorage!.setItem(LEGACY_KEY, JSON.stringify(project('viejo')));
    await projectStorage.save(project('nuevo'));
    expect(g.localStorage!.getItem(LEGACY_KEY)).toBeNull();
    expect((await projectStorage.load()).project!.projectName).toBe('nuevo');
  });
});

describe('when IndexedDB is not available', () => {
  beforeEach(() => {
    g.indexedDB = undefined;
    resetProjectStorageForTests();
  });

  it('falls back to localStorage for saving and loading', async () => {
    expect(await projectStorage.save(project('respaldo'))).toEqual({ ok: true, kind: 'localstorage' });
    const r = await projectStorage.load();
    expect(r.kind).toBe('localstorage');
    expect(r.project!.projectName).toBe('respaldo');
  });

  it('reports "quota" when localStorage is full, and "unavailable" when there is none', async () => {
    g.localStorage = new MemoryStorage(100);
    expect(await projectStorage.save(project())).toEqual({ ok: false, kind: null, error: 'quota' });
    g.localStorage = undefined;
    expect(await projectStorage.save(project())).toEqual({ ok: false, kind: null, error: 'unavailable' });
  });

  it('loading with no storage at all gives nothing and does not throw', async () => {
    g.localStorage = undefined;
    expect(await projectStorage.load()).toEqual({ project: null, kind: null, migrated: false });
  });
});

describe('hydrating the store at start-up', () => {
  beforeEach(() => useStudioStore.setState({ hydrated: false, layers: [], projectName: 'x', lastSavedAt: null, operationsLog: [] }));

  it('restores the saved project', async () => {
    await projectStorage.save(project('guardado', [layer('uno'), layer('dos')]));
    await useStudioStore.getState().hydrateProject();
    const s = useStudioStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.projectName).toBe('guardado');
    expect(s.layers.map((l) => l.id)).toEqual(['uno', 'dos']);
    expect(s.activeLayerId).toBe('uno');
    expect(s.isDirty).toBe(false);
    expect(s.lastSavedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(s.storageKind).toBe('indexeddb');
  });

  it('migrates an old localStorage project and says so in the log', async () => {
    g.localStorage!.setItem(LEGACY_KEY, JSON.stringify(project('viejo')));
    await useStudioStore.getState().hydrateProject();
    const s = useStudioStore.getState();
    expect(s.projectName).toBe('viejo');
    expect(s.operationsLog.some((e) => e.title.includes('migrado a IndexedDB'))).toBe(true);
    expect(g.localStorage!.getItem(LEGACY_KEY)).toBeNull();
  });

  it('with nothing saved it just opens (and keeps the layers it already has)', async () => {
    useStudioStore.setState({ layers: [layer('demo')] });
    await useStudioStore.getState().hydrateProject();
    expect(useStudioStore.getState().hydrated).toBe(true);
    expect(useStudioStore.getState().layers.map((l) => l.id)).toEqual(['demo']);
  });

  it('with broken storage it still opens', async () => {
    g.indexedDB = undefined;
    g.localStorage = undefined;
    resetProjectStorageForTests();
    await useStudioStore.getState().hydrateProject();
    expect(useStudioStore.getState().hydrated).toBe(true);
  });

  it('saveProjectLocal writes to IndexedDB and clears the "modified" flag', async () => {
    useStudioStore.setState({ hydrated: true, projectName: 'p', layers: [layer('z')], isDirty: true, toasts: [] });
    await useStudioStore.getState().saveProjectLocal();
    const s = useStudioStore.getState();
    expect(s.isDirty).toBe(false);
    expect(s.storageKind).toBe('indexeddb');
    expect((await projectStorage.load()).project!.layers[0].id).toBe('z');
    expect(s.toasts.some((t) => t.type === 'success' && t.message?.includes('IndexedDB'))).toBe(true);
  });

  it('saveProjectLocal reports the failure and keeps the project "modified"', async () => {
    g.indexedDB = undefined;
    g.localStorage = new MemoryStorage(10);
    resetProjectStorageForTests();
    useStudioStore.setState({ hydrated: true, projectName: 'p', layers: [layer('z')], isDirty: true, toasts: [] });
    await useStudioStore.getState().saveProjectLocal();
    const s = useStudioStore.getState();
    expect(s.isDirty).toBe(true);
    expect(s.toasts.some((t) => t.type === 'error' && /espacio/.test(t.message ?? ''))).toBe(true);
  });
});
