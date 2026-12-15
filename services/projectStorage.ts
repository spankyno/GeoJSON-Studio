/**
 * Where the project is kept between visits.
 *
 *  - IndexedDB is the primary store: it holds whole layers as structured data (no JSON string
 *    round trip) and its quota is a share of the disk, not the ~5 MB of localStorage.
 *  - Projects saved by earlier versions live in localStorage. They are copied into IndexedDB the
 *    first time and the old copy is removed ONLY after the new write is confirmed.
 *  - If IndexedDB is not available (some private modes, locked-down browsers) the project falls
 *    back to localStorage, so saving keeps working (with the old size limit).
 */
import type { GeoLayer } from '../types/gis';

export interface SavedProjectPayload {
  projectName: string;
  crs: string;
  savedAt: string;
  layers: GeoLayer[];
  /** Layout of the stored object (absent in projects saved before IndexedDB). */
  schemaVersion?: number;
}

export type StorageKind = 'indexeddb' | 'localstorage';
export type SaveError = 'quota' | 'unavailable' | 'unknown';

export interface SaveResult {
  ok: boolean;
  kind: StorageKind | null;
  error?: SaveError;
}

export interface LoadResult {
  project: SavedProjectPayload | null;
  kind: StorageKind | null;
  /** The project was found in localStorage and copied to IndexedDB. */
  migrated: boolean;
}

const DB_NAME = 'geojson-studio';
const STORE = 'projects';
const KEY = 'current';
const LEGACY_KEY = 'geojson_studio_project_v1';
const SCHEMA_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;
let persistAsked = false;

/** For tests: forget the cached connection (a new IDBFactory needs a new one). */
export function resetProjectStorageForTests(): void {
  dbPromise = null;
  persistAsked = false;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
    req.onblocked = () => reject(new Error('indexedDB open blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null; // let the next call try again
  });
  return dbPromise;
}

function isQuotaError(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name ?? '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

async function idbPut(payload: SavedProjectPayload): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(payload, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('indexedDB write aborted'));
  });
}

async function idbGet(): Promise<unknown> {
  const db = await openDb();
  return new Promise<unknown>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB read failed'));
  });
}

function isProject(x: unknown): x is SavedProjectPayload {
  const p = x as SavedProjectPayload | null;
  return (
    !!p &&
    typeof p === 'object' &&
    typeof p.projectName === 'string' &&
    Array.isArray(p.layers) &&
    p.layers.every((l) => !!l && typeof l === 'object' && Array.isArray(l.features))
  );
}

function readLegacy(): SavedProjectPayload | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isProject(parsed) ? parsed : null; // corrupt data is left alone, never deleted
  } catch {
    return null;
  }
}

function removeLegacy(): void {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* nothing to do */
  }
}

/** Ask the browser not to evict the stored project under storage pressure (best effort, once). */
function requestPersistence(): void {
  if (persistAsked) return;
  persistAsked = true;
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    /* not supported */
  }
}

export const projectStorage = {
  async save(payload: SavedProjectPayload): Promise<SaveResult> {
    const stamped: SavedProjectPayload = { ...payload, schemaVersion: SCHEMA_VERSION };
    try {
      await idbPut(stamped);
    } catch (e) {
      if (isQuotaError(e)) return { ok: false, kind: 'indexeddb', error: 'quota' };
      // IndexedDB itself is unusable: fall back to localStorage
      try {
        localStorage.setItem(LEGACY_KEY, JSON.stringify(stamped));
        return { ok: true, kind: 'localstorage' };
      } catch (e2) {
        return { ok: false, kind: null, error: isQuotaError(e2) ? 'quota' : 'unavailable' };
      }
    }
    removeLegacy(); // the old copy would only be stale now
    requestPersistence();
    return { ok: true, kind: 'indexeddb' };
  },

  async load(): Promise<LoadResult> {
    let idbWorks = true;
    try {
      const stored = await idbGet();
      if (isProject(stored)) return { project: stored, kind: 'indexeddb', migrated: false };
    } catch {
      idbWorks = false;
    }

    const legacy = readLegacy();
    if (!legacy) return { project: null, kind: idbWorks ? 'indexeddb' : null, migrated: false };
    if (!idbWorks) return { project: legacy, kind: 'localstorage', migrated: false };

    try {
      await idbPut({ ...legacy, schemaVersion: SCHEMA_VERSION });
      removeLegacy(); // only now that the new copy is safely stored
      requestPersistence();
      return { project: legacy, kind: 'indexeddb', migrated: true };
    } catch {
      return { project: legacy, kind: 'localstorage', migrated: false }; // keep using the old copy
    }
  },
};
