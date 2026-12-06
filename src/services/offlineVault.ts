import {openDB} from 'idb';
import type {IDBPDatabase} from 'idb';
import type {OfflineMediaItem} from '../types/media';
import {apiUrl} from '../utils/api';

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

export async function saveMediaToVault(item: OfflineMediaItem): Promise<void> {
  await requestPersistentStorage();
  const db = await getDb();
  await db.put(STORE_NAME, item);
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

export async function fetchThumbnailDataUrl(thumbnailUrl: string | null): Promise<string | null> {
  if (!thumbnailUrl) return null;
  try {
    const res = await fetch(apiUrl(`/api/thumbnail?url=${encodeURIComponent(thumbnailUrl)}`));
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportMediaToFiles(item: OfflineMediaItem): Promise<'shared' | 'downloaded'> {
  const file = new File([item.blob], item.filename, {type: item.mimeType});

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({files: [file]})
  ) {
    try {
      await navigator.share({
        title: item.title,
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
