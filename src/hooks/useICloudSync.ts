import {useCallback, useState} from 'react';
import {normalizeFilenameKey} from '../utils/api';

const STORAGE_KEY = 'clipkeep_icloud_sync_v1';

export interface ICloudSyncConfig {
  folderName: string;
  folderPath: string | null;
  enabled: boolean;
  verifiedAt: number | null;
  lastSyncedAt: number | null;
  pendingRemoteFiles: string[];
  knownSyncedFilenames: string[];
  awaitingClipboardApply: boolean;
}

const DEFAULT_CONFIG: ICloudSyncConfig = {
  folderName: 'Clipkeep',
  folderPath: null,
  enabled: false,
  verifiedAt: null,
  lastSyncedAt: null,
  pendingRemoteFiles: [],
  knownSyncedFilenames: [],
  awaitingClipboardApply: false,
};

function readStoredConfig(): ICloudSyncConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ICloudSyncConfig>;
    return {
      folderName:
        typeof parsed.folderName === 'string' && parsed.folderName.trim()
          ? parsed.folderName.trim()
          : DEFAULT_CONFIG.folderName,
      folderPath:
        typeof parsed.folderPath === 'string' && parsed.folderPath.startsWith('/')
          ? parsed.folderPath
          : null,
      enabled: Boolean(parsed.enabled),
      verifiedAt: typeof parsed.verifiedAt === 'number' ? parsed.verifiedAt : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      pendingRemoteFiles: Array.isArray(parsed.pendingRemoteFiles)
        ? parsed.pendingRemoteFiles.filter((f): f is string => typeof f === 'string')
        : [],
      knownSyncedFilenames: Array.isArray(parsed.knownSyncedFilenames)
        ? Array.from(
            new Set(
              parsed.knownSyncedFilenames
                .filter((f): f is string => typeof f === 'string')
                .map((f) => normalizeFilenameKey(f)),
            ),
          )
        : [],
      awaitingClipboardApply: Boolean(parsed.awaitingClipboardApply),
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function writeStoredConfig(config: ICloudSyncConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Storage restricted
  }
}

export interface ICloudSyncState {
  config: ICloudSyncConfig;
  setFolderName: (name: string) => void;
  markVerified: (folderName: string, folderPath?: string | null) => void;
  disableSync: () => void;
  setAwaitingClipboardApply: (waiting: boolean) => void;
  recordSyncResult: (params: {
    folderName?: string;
    folderPath?: string | null;
    verified?: boolean;
    pendingRemoteFiles: string[];
    knownSyncedFilenames: string[];
    syncedAt?: number;
  }) => void;
  addKnownSyncedFiles: (filenames: string[]) => void;
  removeKnownSyncedFile: (filename: string) => void;
  dismissPendingRemoteFiles: () => void;
}

export function useICloudSync(): ICloudSyncState {
  const [config, setConfig] = useState<ICloudSyncConfig>(() => readStoredConfig());

  const update = useCallback((updater: (prev: ICloudSyncConfig) => ICloudSyncConfig) => {
    setConfig((prev) => {
      const next = updater(prev);
      writeStoredConfig(next);
      return next;
    });
  }, []);

  const setFolderName = useCallback(
    (name: string) => {
      update((prev) => ({
        ...prev,
        folderName: name,
      }));
    },
    [update],
  );

  const markVerified = useCallback(
    (folderName: string, folderPath?: string | null) => {
      const clean = folderName.trim() || 'Clipkeep';
      update((prev) => ({
        ...prev,
        folderName: clean,
        folderPath: folderPath && folderPath.startsWith('/') ? folderPath : prev.folderPath,
        enabled: true,
        verifiedAt: Date.now(),
        awaitingClipboardApply: false,
      }));
    },
    [update],
  );

  const disableSync = useCallback(() => {
    update((prev) => ({
      ...prev,
      folderPath: null,
      enabled: false,
      verifiedAt: null,
      pendingRemoteFiles: [],
      awaitingClipboardApply: false,
    }));
  }, [update]);

  const setAwaitingClipboardApply = useCallback(
    (waiting: boolean) => {
      update((prev) => ({
        ...prev,
        awaitingClipboardApply: waiting,
      }));
    },
    [update],
  );

  const recordSyncResult = useCallback(
    (params: {
      folderName?: string;
      folderPath?: string | null;
      verified?: boolean;
      pendingRemoteFiles: string[];
      knownSyncedFilenames: string[];
      syncedAt?: number;
    }) => {
      const now = params.syncedAt ?? Date.now();
      update((prev) => ({
        ...prev,
        folderName:
          params.folderName && params.folderName.trim()
            ? params.folderName.trim()
            : prev.folderName,
        folderPath:
          params.folderPath && params.folderPath.startsWith('/')
            ? params.folderPath
            : prev.folderPath,
        enabled: params.verified ? true : prev.enabled,
        verifiedAt: params.verified ? now : prev.verifiedAt ?? now,
        lastSyncedAt: now,
        pendingRemoteFiles: params.pendingRemoteFiles,
        knownSyncedFilenames: Array.from(
          new Set(params.knownSyncedFilenames.map((f) => normalizeFilenameKey(f))),
        ),
        awaitingClipboardApply: false,
      }));
    },
    [update],
  );

  const addKnownSyncedFiles = useCallback(
    (filenames: string[]) => {
      if (filenames.length === 0) return;
      const normalizedAdded = filenames.map((f) => normalizeFilenameKey(f));
      update((prev) => {
        const addedSet = new Set(normalizedAdded);
        return {
          ...prev,
          knownSyncedFilenames: Array.from(
            new Set([...prev.knownSyncedFilenames, ...normalizedAdded]),
          ),
          pendingRemoteFiles: prev.pendingRemoteFiles.filter(
            (name) => !addedSet.has(normalizeFilenameKey(name)),
          ),
        };
      });
    },
    [update],
  );

  const removeKnownSyncedFile = useCallback(
    (filename: string) => {
      const normalized = normalizeFilenameKey(filename);
      update((prev) => ({
        ...prev,
        knownSyncedFilenames: prev.knownSyncedFilenames.filter(
          (f) => normalizeFilenameKey(f) !== normalized,
        ),
        pendingRemoteFiles: prev.pendingRemoteFiles.filter(
          (f) => normalizeFilenameKey(f) !== normalized,
        ),
      }));
    },
    [update],
  );

  const dismissPendingRemoteFiles = useCallback(() => {
    update((prev) => ({
      ...prev,
      pendingRemoteFiles: [],
    }));
  }, [update]);

  return {
    config,
    setFolderName,
    markVerified,
    disableSync,
    setAwaitingClipboardApply,
    recordSyncResult,
    addKnownSyncedFiles,
    removeKnownSyncedFile,
    dismissPendingRemoteFiles,
  };
}
