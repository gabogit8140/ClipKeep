import {openDB} from 'idb';
import type {IDBPDatabase} from 'idb';
import type {MediaMode, OfflineMediaItem} from '../types/media';
import {formatTimestamp} from './playbackProgress';

const DB_NAME = 'clipkeep-offline-vault';
const DB_VERSION = 1;
const STORE_NAME = 'media';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {keyPath: 'id'});
          store.createIndex('savedAt', 'savedAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<{usage: number; quota: number; persisted: boolean}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return {usage: 0, quota: 0, persisted: false};
  }
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    ]);
    return {
      usage: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
      persisted,
    };
  } catch {
    return {usage: 0, quota: 0, persisted: false};
  }
}

export function probeMediaDuration(
  blob: Blob,
  mode: MediaMode,
): Promise<{duration: number | null; durationString: string; videoHeight: number | null}> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve({duration: null, durationString: '', videoHeight: null});
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const el = document.createElement(mode === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
    }

    let settled = false;
    const finish = (seconds: number | null, height: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      const validHeight = height && Number.isFinite(height) && height > 0 ? Math.round(height) : null;
      if (seconds !== null && Number.isFinite(seconds) && seconds > 0) {
        const rounded = Math.round(seconds);
        resolve({duration: rounded, durationString: formatTimestamp(rounded), videoHeight: validHeight});
      } else {
        resolve({duration: null, durationString: '', videoHeight: validHeight});
      }
    };

    const timer = window.setTimeout(() => finish(null, null), 6000);
    el.onloadedmetadata = () =>
      finish(
        el.duration,
        el instanceof HTMLVideoElement && el.videoHeight > 0 ? el.videoHeight : null,
      );
    el.onerror = () => finish(null, null);
    el.src = url;
  });
}

export async function saveMediaToVault(item: OfflineMediaItem): Promise<void> {
  await requestPersistentStorage();
  const db = await getDb();
  await db.put(STORE_NAME, item);
}

export async function updateVaultItemDuration(
  id: string,
  durationSeconds?: number | null,
  videoHeight?: number | null,
): Promise<boolean> {
  const validDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? Math.round(durationSeconds)
      : null;
  const validHeight =
    typeof videoHeight === 'number' && Number.isFinite(videoHeight) && videoHeight > 0
      ? Math.round(videoHeight)
      : null;
  if (validDuration === null && validHeight === null) return false;
  const db = await getDb();
  const existing = (await db.get(STORE_NAME, id)) as OfflineMediaItem | undefined;
  if (!existing) return false;

  const nextDuration = validDuration ?? existing.duration;
  const nextDurationString =
    validDuration !== null ? formatTimestamp(validDuration) : existing.durationString;
  const nextHeight = validHeight ?? existing.videoHeight ?? null;

  if (
    existing.duration === nextDuration &&
    existing.durationString === nextDurationString &&
    (existing.videoHeight ?? null) === nextHeight
  ) {
    return false;
  }

  await db.put(STORE_NAME, {
    ...existing,
    duration: nextDuration,
    durationString: nextDurationString,
    videoHeight: nextHeight,
  });
  return true;
}

export async function listVaultItems(): Promise<OfflineMediaItem[]> {
  const db = await getDb();
  const items = (await db.getAll(STORE_NAME)) as OfflineMediaItem[];
  return items.sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteVaultItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_NAME, id);
}

export async function exportMediaToFiles(item: OfflineMediaItem): Promise<'shared' | 'downloaded'> {
  if (!item.blob) {
    throw new Error('Link the downloaded file from iOS Files first to share or export it.');
  }
  const file = new File([item.blob], item.filename, {type: item.mimeType});

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({files: [file]})
  ) {
    try {
      // Pass ONLY {files: [file]} — omitting title/text prevents iOS Share Sheet
      // from creating an extra .txt file alongside the video when saving to Drive/Files.
      await navigator.share({
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  const objectUrl = URL.createObjectURL(item.blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = item.filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
  return 'downloaded';
}
