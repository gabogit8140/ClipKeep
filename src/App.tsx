import React, {useCallback, useEffect, useRef, useState} from 'react';
import {HardDrive, Zap} from 'lucide-react';
import {ConfirmDialog} from './components/ConfirmDialog';
import {IOSSetupView} from './components/IOSSetupView';
import {MediaPlayerSheet} from './components/MediaPlayerSheet';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {VaultView, type PendingDownload} from './components/VaultView';
import {useICloudSync} from './hooks/useICloudSync';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {useShortcutSetup} from './hooks/useShortcutSetup';
import {
  deleteVaultItem,
  exportMediaToFiles,
  getStorageEstimate,
  listVaultItems,
  probeMediaDuration,
  saveMediaToVault,
  updateVaultItemDuration,
} from './services/offlineVault';
import {
  clearPlaybackProgress,
  getAllPlaybackProgress,
  type PlaybackProgress,
} from './services/playbackProgress';
import type {MediaMode, OfflineMediaItem} from './types/media';
import {
  buildAShellDeleteTempCopyCommand,
  buildAShellShortcutUrl,
  buildICloudFilesAppUrl,
  decodeICloudSyncPayload,
  isStandalonePWA,
  normalizeFilenameKey,
  type ICloudSyncManifest,
} from './utils/api';
import {extractFirstUrl, isSafeHttpUrl} from './utils/format';

type TabKey = 'vault' | 'setup';

const PENDING_CLEANUP_KEY = 'clipkeep_pending_temp_cleanup_v1';
const PENDING_VAULT_DELETES_KEY = 'clipkeep_pending_vault_deletes_v1';

function readPendingVaultDeletes(): string[] {
  try {
    const raw = window.localStorage.getItem(PENDING_VAULT_DELETES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writePendingVaultDeletes(ids: string[]): void {
  try {
    if (ids.length === 0) {
      window.localStorage.removeItem(PENDING_VAULT_DELETES_KEY);
    } else {
      window.localStorage.setItem(PENDING_VAULT_DELETES_KEY, JSON.stringify(ids));
    }
  } catch {
    // Storage restricted
  }
}

function readPendingCleanup(): string | null {
  try {
    return window.localStorage.getItem(PENDING_CLEANUP_KEY);
  } catch {
    return null;
  }
}

function writePendingCleanup(filename: string | null): void {
  try {
    if (filename) {
      window.localStorage.setItem(PENDING_CLEANUP_KEY, filename);
    } else {
      window.localStorage.removeItem(PENDING_CLEANUP_KEY);
    }
  } catch {
    // Storage restricted
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const shortcutSetup = useShortcutSetup();
  const icloudSync = useICloudSync();
  const icloudConfigRef = useRef(icloudSync.config);
  icloudConfigRef.current = icloudSync.config;

  const [activeTab, setActiveTab] = useState<TabKey>('vault');
  const [sharedInitialUrl, setSharedInitialUrl] = useState('');

  const [vaultItems, setVaultItems] = useState<OfflineMediaItem[]>([]);
  const [playbackProgressMap, setPlaybackProgressMap] = useState<Record<string, PlaybackProgress>>(
    () => getAllPlaybackProgress(),
  );
  const [storageInfo, setStorageInfo] = useState({usage: 0, quota: 0, persisted: false});
  const [playingItem, setPlayingItem] = useState<OfflineMediaItem | null>(null);

  const [pendingDeleteItem, setPendingDeleteItem] = useState<OfflineMediaItem | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [pendingDownload, setPendingDownload] = useState<PendingDownload | null>(null);
  const [pendingTempCleanup, setPendingTempCleanup] = useState<string | null>(() =>
    readPendingCleanup(),
  );

  const updatePendingTempCleanup = useCallback((filename: string | null) => {
    setPendingTempCleanup(filename);
    writePendingCleanup(filename);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 5000);
  }, []);

  const flushPendingVaultDeletes = useCallback(async () => {
    const queuedDeletes = readPendingVaultDeletes();
    if (queuedDeletes.length > 0) {
      for (const id of queuedDeletes) {
        await deleteVaultItem(id);
        clearPlaybackProgress(id);
      }
      writePendingVaultDeletes([]);
      setPlaybackProgressMap(getAllPlaybackProgress());
    }
  }, []);

  const refreshVault = useCallback(async () => {
    try {
      await flushPendingVaultDeletes();

      const [items, estimate] = await Promise.all([listVaultItems(), getStorageEstimate()]);
      setVaultItems(items);
      setStorageInfo(estimate);

      // Backfill duration & video resolution for any existing Vault items missing metadata
      const missingMetadata = items.filter(
        (item) =>
          Boolean(item.blob) &&
          (!item.duration || item.duration <= 0 || (item.mode === 'video' && !item.videoHeight)),
      );
      if (missingMetadata.length > 0) {
        let updatedAny = false;
        for (const item of missingMetadata) {
          if (!item.blob) continue;
          const probed = await probeMediaDuration(item.blob, item.mode);
          if ((probed.duration && probed.duration > 0) || (probed.videoHeight && probed.videoHeight > 0)) {
            const changed = await updateVaultItemDuration(
              item.id,
              probed.duration,
              probed.videoHeight,
            );
            if (changed) updatedAny = true;
          }
        }
        if (updatedAny) {
          const refreshed = await listVaultItems();
          setVaultItems(refreshed);
        }
      }
    } catch {
      // IndexedDB unavailable in strict private mode
    }
  }, [flushPendingVaultDeletes]);

  const reconcileICloudSync = useCallback(
    async (manifest: ICloudSyncManifest, forceVerified = false) => {
      try {
        await flushPendingVaultDeletes();
        const currentItems = await listVaultItems();
        const cloudKeySet = new Set(manifest.files.map((f) => normalizeFilenameKey(f)));
        const knownKeySet = new Set(
          icloudConfigRef.current.knownSyncedFilenames.map((f) => normalizeFilenameKey(f)),
        );
        const isVerified = forceVerified || Boolean(manifest.verified);
        // Once iCloud Sync is linked, treat the iCloud folder as the source of truth for the Vault
        // so any file deleted from iCloud (even one originally imported before sync) is removed.
        const mirrorEntireVault = icloudConfigRef.current.enabled || !isVerified;

        const removedIds = new Set<string>();
        for (const item of currentItems) {
          const itemKey = normalizeFilenameKey(item.filename);
          const isSyncedItem =
            mirrorEntireVault ||
            item.extractor === 'iCloud Sync' ||
            knownKeySet.has(itemKey);
          if (isSyncedItem && !cloudKeySet.has(itemKey)) {
            await deleteVaultItem(item.id);
            clearPlaybackProgress(item.id);
            removedIds.add(item.id);
          }
        }

        if (removedIds.size > 0) {
          setPlayingItem((current) => (current && removedIds.has(current.id) ? null : current));
          setPlaybackProgressMap(getAllPlaybackProgress());
        }

        const remainingItems = currentItems.filter((item) => !removedIds.has(item.id));
        const vaultKeySet = new Set(
          remainingItems.map((item) => normalizeFilenameKey(item.filename)),
        );

        // Track every Vault file that matches a file in the iCloud Sync folder so future deletions propagate
        const nextKnownSynced = new Set<string>();
        for (const item of remainingItems) {
          const key = normalizeFilenameKey(item.filename);
          if (cloudKeySet.has(key)) {
            nextKnownSynced.add(key);
          }
        }

        const pendingRemoteFiles = manifest.files.filter(
          (filename) => !vaultKeySet.has(normalizeFilenameKey(filename)),
        );

        icloudSync.recordSyncResult({
          folderName: manifest.folder,
          folderPath: manifest.path,
          verified: isVerified,
          pendingRemoteFiles,
          knownSyncedFilenames: Array.from(nextKnownSynced),
          syncedAt: Date.now(),
        });

        const estimate = await getStorageEstimate();
        setVaultItems(remainingItems);
        setStorageInfo(estimate);

        const parts: string[] = [];
        if (removedIds.size > 0) {
          parts.push(
            `removed ${removedIds.size} deleted ${removedIds.size === 1 ? 'file' : 'files'}`,
          );
        }
        if (pendingRemoteFiles.length > 0) {
          parts.push(
            `${pendingRemoteFiles.length} new ${pendingRemoteFiles.length === 1 ? 'file' : 'files'} ready to import`,
          );
        }

        if (isVerified) {
          showToast(
            parts.length > 0
              ? `iCloud Drive → ${manifest.folder} linked (${parts.join(', ')}).`
              : `Linked to iCloud Drive → ${manifest.folder}.`,
          );
        } else if (parts.length > 0) {
          showToast(`iCloud synced: ${parts.join(', ')}.`);
        } else {
          showToast(`Vault is up to date with iCloud Drive → ${manifest.folder}.`);
        }
      } catch {
        showToast('Could not complete iCloud sync right now.');
      }
    },
    [flushPendingVaultDeletes, icloudSync, showToast],
  );

  const handleStartICloudScan = useCallback(() => {
    if (isStandalonePWA()) {
      icloudSync.setAwaitingClipboardApply(true);
    }
  }, [icloudSync]);

  const handleApplyClipboardSync = useCallback(async () => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        showToast('Clipboard reading is unavailable in this browser.');
        return;
      }
      const text = await navigator.clipboard.readText();
      const manifest = decodeICloudSyncPayload(text);
      if (!manifest) {
        showToast('No iCloud sync data found — tap Sync iCloud first.');
        return;
      }
      await reconcileICloudSync(manifest);
    } catch {
      showToast('Allow paste when prompted by iOS to apply the iCloud sync.');
    }
  }, [reconcileICloudSync, showToast]);

  // Handle callback URLs from Apple Shortcut / a-Shell mini and Safari Share Sheet
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    if (params.get('setupVerified') === '1') {
      const ytdlpVersion = params.get('ytdlp') || 'ready';
      shortcutSetup.markVerified(ytdlpVersion);
      setActiveTab('setup');
      showToast(`Shortcut verified — yt-dlp ${ytdlpVersion} is ready.`);
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('icloudVerified') === '1') {
      const folderParam = params.get('folder') || icloudConfigRef.current.folderName;
      const payloadParam = params.get('payload') || '';
      const manifest = payloadParam ? decodeICloudSyncPayload(payloadParam) : null;
      if (manifest) {
        void reconcileICloudSync(manifest, true);
      } else {
        icloudSync.markVerified(folderParam);
        showToast(`Linked to iCloud Drive → ${folderParam}.`);
      }
      setActiveTab('setup');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('icloudSync') === '1') {
      const payloadParam = params.get('payload') || '';
      const manifest = payloadParam ? decodeICloudSyncPayload(payloadParam) : null;
      if (manifest) {
        void reconcileICloudSync(manifest, false);
      }
      setActiveTab('vault');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('cleaned') === '1') {
      updatePendingTempCleanup(null);
      setActiveTab('vault');
      showToast('Temporary copy removed from a-Shell mini — only your Vault copy remains.');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('deleted') === '1') {
      updatePendingTempCleanup(null);
      setActiveTab('vault');
      showToast(
        icloudConfigRef.current.enabled
          ? `Deleted from both your Vault and iCloud Drive → ${icloudConfigRef.current.folderName}.`
          : 'Deleted from both your Vault and the a-Shell mini folder.',
      );
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('ready') === '1') {
      const modeParam = params.get('mode') === 'audio' ? 'audio' : 'video';
      const sourceParam = params.get('source') || '';
      const readyTitle = params.get('title') || undefined;
      const readyRes = params.get('res') || '';
      setPendingDownload({
        waiting: false,
        ready: true,
        title: readyTitle,
        uploader: params.get('uploader') || undefined,
        duration: params.get('duration') || undefined,
        filename: params.get('filename') || undefined,
        mode: modeParam,
        ext: params.get('ext') || undefined,
        sourceUrl: isSafeHttpUrl(sourceParam) ? sourceParam : undefined,
      });
      if (!shortcutSetup.setupRecord) {
        shortcutSetup.markVerified();
      }
      setActiveTab('vault');
      showToast(
        readyTitle
          ? `Downloaded "${readyTitle}"${readyRes ? ` (${readyRes})` : ''} — tap Step 2 to add it to your Vault.`
          : 'Download finished — tap Step 2 to add it to your Vault.',
      );
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    const incoming = params.get('url') || params.get('text') || '';
    const extracted = incoming ? extractFirstUrl(incoming) : '';
    if (extracted && isSafeHttpUrl(extracted)) {
      setSharedInitialUrl(extracted);
      setActiveTab('vault');
      window.history.replaceState({}, '', window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && readPendingVaultDeletes().length > 0) {
        void refreshVault();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [refreshVault]);

  const handleStartDownloadToVault = (sourceUrl: string, mode: MediaMode) => {
    setPendingDownload({
      waiting: true,
      ready: false,
      mode,
      sourceUrl: isSafeHttpUrl(sourceUrl) ? sourceUrl : undefined,
    });
  };

  const handleClosePlayer = useCallback(() => {
    setPlayingItem(null);
  }, []);

  const handleRequestDelete = useCallback((item: OfflineMediaItem) => {
    setPendingDeleteItem(item);
  }, []);

  const handleProgressUpdated = useCallback(() => {
    setPlaybackProgressMap(getAllPlaybackProgress());
  }, []);

  const handleDurationDetected = useCallback(
    async (itemId: string, durationSeconds?: number | null, videoHeight?: number | null) => {
      try {
        const changed = await updateVaultItemDuration(itemId, durationSeconds, videoHeight);
        if (changed) {
          const refreshed = await listVaultItems();
          setVaultItems(refreshed);
        }
      } catch {
        // ignore metadata backfill failures
      }
    },
    [],
  );

  const handleExportFiles = useCallback(
    async (item: OfflineMediaItem) => {
      const method = await exportMediaToFiles(item);
      showToast(
        method === 'shared'
          ? icloudConfigRef.current.enabled
            ? `Opened iOS Share Sheet — choose Save to Files → iCloud Drive → ${icloudConfigRef.current.folderName}.`
            : 'Opened iOS Share Sheet — choose Save to Files or iCloud Drive.'
          : `Downloaded "${item.filename}".`,
      );
    },
    [showToast],
  );

  const handleConfirmDelete = async () => {
    if (!pendingDeleteItem) return;
    setConfirmBusy(true);
    try {
      await deleteVaultItem(pendingDeleteItem.id);
      clearPlaybackProgress(pendingDeleteItem.id);
      setPlaybackProgressMap(getAllPlaybackProgress());
      if (playingItem?.id === pendingDeleteItem.id) {
        setPlayingItem(null);
      }
      if (pendingTempCleanup && pendingTempCleanup === pendingDeleteItem.filename) {
        updatePendingTempCleanup(null);
      }
      await refreshVault();
      showToast(`Deleted "${pendingDeleteItem.title}" from your Vault.`);
      setPendingDeleteItem(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete file.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleDeleteVaultAndExternal = () => {
    if (!pendingDeleteItem) return;
    const itemToDelete = pendingDeleteItem;
    // Synchronously journal the deletion in case iOS switches to Shortcuts before IndexedDB finishes
    const queued = readPendingVaultDeletes();
    if (!queued.includes(itemToDelete.id)) {
      writePendingVaultDeletes([...queued, itemToDelete.id]);
    }
    clearPlaybackProgress(itemToDelete.id);
    setPlaybackProgressMap(getAllPlaybackProgress());
    icloudSync.removeKnownSyncedFile(itemToDelete.filename);
    setVaultItems((prev) => prev.filter((item) => item.id !== itemToDelete.id));
    if (playingItem?.id === itemToDelete.id) {
      setPlayingItem(null);
    }
    if (pendingTempCleanup && pendingTempCleanup === itemToDelete.filename) {
      updatePendingTempCleanup(null);
    }
    setPendingDeleteItem(null);
    void deleteVaultItem(itemToDelete.id)
      .then(() => {
        const remaining = readPendingVaultDeletes().filter((id) => id !== itemToDelete.id);
        writePendingVaultDeletes(remaining);
        return refreshVault();
      })
      .catch(() => {
        // Journaled in localStorage; will flush cleanly on next focus/refresh
      });
  };

  const handleImportLocalFiles = async (
    files: FileList,
    source: 'inbox' | 'icloud' | 'local',
  ) => {
    const fileArray = Array.from(files);
    let importedCount = 0;
    let lastInboxFilename: string | null = null;
    const importedFilenames: string[] = [];

    for (let idx = 0; idx < fileArray.length; idx += 1) {
      const file = fileArray[idx];
      const usePendingMeta =
        (source === 'inbox' || source === 'icloud') &&
        pendingDownload &&
        (fileArray.length === 1 ||
          (pendingDownload.filename &&
            file.name.toLowerCase() === pendingDownload.filename.toLowerCase()));

      const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
      const ext =
        (usePendingMeta && pendingDownload.ext) ||
        (extMatch
          ? extMatch[1].toLowerCase()
          : file.type.startsWith('audio/')
            ? 'm4a'
            : 'mp4');
      const isAudio =
        (usePendingMeta && pendingDownload.mode === 'audio') ||
        file.type.startsWith('audio/') ||
        ['m4a', 'mp3', 'aac', 'wav', 'ogg', 'opus', 'flac'].includes(ext);
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported Media';
      const itemMode: MediaMode = isAudio ? 'audio' : 'video';
      const probed = await probeMediaDuration(file, itemMode);

      const extractor =
        source === 'icloud'
          ? 'iCloud Sync'
          : source === 'inbox'
            ? 'a-Shell mini'
            : 'Local File';
      const defaultUploader =
        source === 'icloud'
          ? `iCloud · ${icloudSync.config.folderName}`
          : source === 'inbox'
            ? 'a-Shell mini'
            : 'Saved from iPhone';

      const offlineItem: OfflineMediaItem = {
        id: `vault-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        title: (usePendingMeta && pendingDownload.title) || fallbackTitle,
        uploader: (usePendingMeta && pendingDownload.uploader) || defaultUploader,
        extractor,
        sourceUrl: (usePendingMeta && pendingDownload.sourceUrl) || '',
        directStreamUrl: null,
        mode: itemMode,
        ext,
        mimeType: file.type || (isAudio ? 'audio/mp4' : 'video/mp4'),
        filename: file.name,
        size: file.size,
        duration: probed.duration,
        durationString:
          probed.durationString || (usePendingMeta && pendingDownload.duration) || '',
        videoHeight: probed.videoHeight,
        thumbnailDataUrl: null,
        savedAt: Date.now(),
        blob: file,
      };
      await saveMediaToVault(offlineItem);
      importedCount += 1;
      importedFilenames.push(file.name);
      if (source === 'inbox') {
        lastInboxFilename = file.name;
      }
    }

    if (importedCount > 0) {
      if (source === 'icloud') {
        setPendingDownload(null);
        icloudSync.addKnownSyncedFiles(importedFilenames);
        if (!shortcutSetup.setupRecord) {
          shortcutSetup.markVerified();
        }
      } else if (source === 'inbox') {
        setPendingDownload(null);
        if (lastInboxFilename) {
          updatePendingTempCleanup(lastInboxFilename);
        }
        if (!shortcutSetup.setupRecord) {
          shortcutSetup.markVerified();
        }
      } else if (icloudSync.config.enabled) {
        // If any imported file matched a pending remote iCloud file, track it automatically
        const pendingKeys = new Set(
          icloudSync.config.pendingRemoteFiles.map((f) => normalizeFilenameKey(f)),
        );
        const matched = importedFilenames.filter((f) => pendingKeys.has(normalizeFilenameKey(f)));
        if (matched.length > 0) {
          icloudSync.addKnownSyncedFiles(matched);
        }
      }

      await refreshVault();
      if (source === 'icloud') {
        showToast(
          `Added ${importedCount} ${importedCount === 1 ? 'file' : 'files'} to your Vault (synced with iCloud Drive → ${icloudSync.config.folderName}).`,
        );
      } else if (source === 'inbox') {
        showToast(
          `Moved ${importedCount === 1 ? 'file' : `${importedCount} files`} into your Vault. Tap Delete Temp Copy to remove the a-Shell copy.`,
        );
      } else {
        showToast(`Added ${importedCount} ${importedCount === 1 ? 'file' : 'files'} to your Vault.`);
      }
    }
  };

  const navItems: {
    key: TabKey;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{className?: string}>;
  }[] = [
    {key: 'vault', label: 'Vault', mobileLabel: 'Vault', icon: HardDrive},
    {key: 'setup', label: 'Shortcut & Sync', mobileLabel: 'Setup', icon: Zap},
  ];

  const icloudDeleteActive = icloudSync.config.enabled;
  const openSyncFolderHref = buildICloudFilesAppUrl(
    icloudSync.config.folderName,
    icloudSync.config.folderPath,
  );
  const playingItemSyncedInICloud = Boolean(
    playingItem &&
      icloudSync.config.enabled &&
      (playingItem.extractor === 'iCloud Sync' ||
        icloudSync.config.knownSyncedFilenames.some(
          (name) => normalizeFilenameKey(name) === normalizeFilenameKey(playingItem.filename),
        )),
  );
  const canExternalDelete =
    Boolean(pendingDeleteItem) &&
    (icloudDeleteActive ||
      pendingDeleteItem?.extractor === 'a-Shell mini' ||
      Boolean(shortcutSetup.setupRecord));

  return (
    <div className="min-h-dvh bg-[#E6EAF0] text-slate-950">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-300 bg-white/95 shadow-2xs backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-16 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('vault')}
            className="font-display text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            Clipkeep
          </button>

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7">
            {navItems.map((item) => {
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`relative py-2 text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 ${
                    isActive
                      ? 'font-bold text-slate-950'
                      : 'font-medium text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <span>
                    {item.label}
                    {item.key === 'vault' && vaultItems.length > 0 ? ` (${vaultItems.length})` : ''}
                  </span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-full bg-blue-700" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-12 lg:pt-8">
        {activeTab === 'vault' && (
          <VaultView
            isOnline={isOnline}
            shortcutSetup={shortcutSetup}
            icloudSync={icloudSync}
            initialUrl={sharedInitialUrl}
            items={vaultItems}
            playbackProgressMap={playbackProgressMap}
            storageInfo={storageInfo}
            pendingDownload={pendingDownload}
            pendingTempCleanup={pendingTempCleanup}
            onStartDownloadToVault={handleStartDownloadToVault}
            onDismissPendingDownload={() => setPendingDownload(null)}
            onStartTempCleanup={() => updatePendingTempCleanup(null)}
            onDismissTempCleanup={() => updatePendingTempCleanup(null)}
            onStartICloudScan={handleStartICloudScan}
            onApplyClipboardSync={handleApplyClipboardSync}
            onPlay={(item) => setPlayingItem(item)}
            onExportFiles={handleExportFiles}
            onRequestDelete={handleRequestDelete}
            onImportLocalFiles={handleImportLocalFiles}
            onGoToSetup={() => setActiveTab('setup')}
          />
        )}

        {activeTab === 'setup' && (
          <IOSSetupView
            shortcutSetup={shortcutSetup}
            icloudSync={icloudSync}
            onStartICloudScan={handleStartICloudScan}
            onApplyClipboardSync={handleApplyClipboardSync}
            onGoToVault={() => setActiveTab('vault')}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-300 bg-white shadow-[0_-2px_10px_rgba(15,23,42,0.06)] pb-safe lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-2 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors ${
                  isActive ? 'text-blue-700 font-bold' : 'text-slate-700 font-medium hover:text-slate-950'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-xs tracking-tight">
                  {item.mobileLabel}
                  {item.key === 'vault' && vaultItems.length > 0 ? ` (${vaultItems.length})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm font-semibold text-white shadow-xl lg:bottom-6 lg:left-auto lg:right-6"
        >
          {toast}
        </div>
      )}

      <MediaPlayerSheet
        item={playingItem}
        isSyncedInICloud={playingItemSyncedInICloud}
        icloudFolderName={icloudSync.config.enabled ? icloudSync.config.folderName : undefined}
        openSyncFolderHref={icloudSync.config.enabled ? openSyncFolderHref : undefined}
        onClose={handleClosePlayer}
        onExportFiles={handleExportFiles}
        onRequestDelete={handleRequestDelete}
        onProgressUpdated={handleProgressUpdated}
        onDurationDetected={handleDurationDetected}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete file?"
        description={
          pendingDeleteItem
            ? icloudDeleteActive
              ? `Remove "${pendingDeleteItem.title}" from your Vault and erase it from iCloud Drive → ${icloudSync.config.folderName} so it is removed on your other device too.`
              : pendingDeleteItem.extractor === 'a-Shell mini'
                ? `Remove "${pendingDeleteItem.title}" from your Vault and erase its copy in the a-Shell mini folder.`
                : shortcutSetup.setupRecord
                  ? `Remove "${pendingDeleteItem.title}" from your Vault. Link an iCloud Drive folder in Setup to also erase iCloud sync copies in one tap.`
                  : `Remove "${pendingDeleteItem.title}" from your Vault. Link an iCloud Drive folder in Setup to manage iCloud sync copies from Clipkeep.`
            : ''
        }
        confirmLabel={
          canExternalDelete
            ? icloudDeleteActive
              ? 'Delete from This Device Only'
              : 'Delete from Vault Only'
            : 'Delete from Vault'
        }
        primaryLinkAction={
          pendingDeleteItem && canExternalDelete
            ? {
                label: icloudDeleteActive
                  ? 'Delete from Vault & iCloud'
                  : 'Delete from Vault & a-Shell Folder',
                href: buildAShellShortcutUrl(
                  buildAShellDeleteTempCopyCommand(
                    pendingDeleteItem.filename,
                    'both',
                    icloudDeleteActive ? icloudSync.config.folderName : null,
                  ),
                ),
                onClick: handleDeleteVaultAndExternal,
              }
            : undefined
        }
        busy={confirmBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!confirmBusy) setPendingDeleteItem(null);
        }}
      />
    </div>
  );
}
