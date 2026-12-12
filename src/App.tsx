import React, {useCallback, useEffect, useState} from 'react';
import {HardDrive, Zap} from 'lucide-react';
import {ConfirmDialog} from './components/ConfirmDialog';
import {IOSSetupView} from './components/IOSSetupView';
import {MediaPlayerSheet} from './components/MediaPlayerSheet';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {VaultView, type PendingDownload} from './components/VaultView';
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
import {extractFirstUrl, isSafeHttpUrl} from './utils/format';

type TabKey = 'vault' | 'setup';

const PENDING_CLEANUP_KEY = 'clipkeep_pending_temp_cleanup_v1';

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
    }, 4500);
  }, []);

  const refreshVault = useCallback(async () => {
    try {
      const [items, estimate] = await Promise.all([listVaultItems(), getStorageEstimate()]);
      setVaultItems(items);
      setStorageInfo(estimate);

      // Backfill duration for any existing Vault items that don't have one stored yet
      const missingDuration = items.filter(
        (item) => (!item.duration || item.duration <= 0) && Boolean(item.blob),
      );
      if (missingDuration.length > 0) {
        let updatedAny = false;
        for (const item of missingDuration) {
          if (!item.blob) continue;
          const probed = await probeMediaDuration(item.blob, item.mode);
          if (probed.duration && probed.duration > 0) {
            const changed = await updateVaultItemDuration(item.id, probed.duration);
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
  }, []);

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

    if (params.get('cleaned') === '1') {
      updatePendingTempCleanup(null);
      setActiveTab('vault');
      showToast('Temporary copy removed from a-Shell mini — only your Vault copy remains.');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (params.get('ready') === '1') {
      const modeParam = params.get('mode') === 'audio' ? 'audio' : 'video';
      const sourceParam = params.get('source') || '';
      setPendingDownload({
        waiting: false,
        ready: true,
        title: params.get('title') || undefined,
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

  const handleProgressUpdated = useCallback(() => {
    setPlaybackProgressMap(getAllPlaybackProgress());
  }, []);

  const handleDurationDetected = useCallback(async (itemId: string, durationSeconds: number) => {
    try {
      const changed = await updateVaultItemDuration(itemId, durationSeconds);
      if (changed) {
        const refreshed = await listVaultItems();
        setVaultItems(refreshed);
      }
    } catch {
      // ignore metadata backfill failures
    }
  }, []);

  const handleExportFiles = useCallback(
    async (item: OfflineMediaItem) => {
      const method = await exportMediaToFiles(item);
      showToast(
        method === 'shared'
          ? 'Opened iOS Share Sheet — choose Save to Files or iCloud Drive.'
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
      await refreshVault();
      showToast(`Deleted "${pendingDeleteItem.title}" from your device.`);
      setPendingDeleteItem(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete file.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleImportLocalFiles = async (files: FileList, fromInboxMove: boolean) => {
    const fileArray = Array.from(files);
    let importedCount = 0;
    let lastInboxFilename: string | null = null;

    for (let idx = 0; idx < fileArray.length; idx += 1) {
      const file = fileArray[idx];
      const usePendingMeta =
        fromInboxMove &&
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

      const offlineItem: OfflineMediaItem = {
        id: `vault-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        title: (usePendingMeta && pendingDownload.title) || fallbackTitle,
        uploader: (usePendingMeta && pendingDownload.uploader) || (fromInboxMove ? 'a-Shell mini' : 'Saved from iPhone'),
        extractor: fromInboxMove ? 'a-Shell mini' : 'Local File',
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
        thumbnailDataUrl: null,
        savedAt: Date.now(),
        blob: file,
      };
      await saveMediaToVault(offlineItem);
      importedCount += 1;
      if (fromInboxMove) {
        lastInboxFilename = file.name;
      }
    }

    if (importedCount > 0) {
      if (fromInboxMove) {
        setPendingDownload(null);
        if (lastInboxFilename) {
          updatePendingTempCleanup(lastInboxFilename);
        }
        if (!shortcutSetup.setupRecord) {
          shortcutSetup.markVerified();
        }
      }
      await refreshVault();
      showToast(
        fromInboxMove
          ? `Moved ${importedCount === 1 ? 'file' : `${importedCount} files`} into your Vault. Tap Delete Temp Copy to remove the a-Shell copy.`
          : `Added ${importedCount} ${importedCount === 1 ? 'file' : 'files'} to your Vault.`,
      );
    }
  };

  const navItems: {
    key: TabKey;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{className?: string}>;
  }[] = [
    {key: 'vault', label: 'Vault', mobileLabel: 'Vault', icon: HardDrive},
    {key: 'setup', label: 'Shortcut Setup', mobileLabel: 'Setup', icon: Zap},
  ];

  return (
    <div className="min-h-dvh bg-[#F5F6F8] text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-16 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('vault')}
            className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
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
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 ${
                    isActive ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <span>
                    {item.label}
                    {item.key === 'vault' && vaultItems.length > 0 ? ` (${vaultItems.length})` : ''}
                  </span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-blue-700" />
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
            onPlay={(item) => setPlayingItem(item)}
            onExportFiles={handleExportFiles}
            onRequestDelete={(item) => setPendingDeleteItem(item)}
            onImportLocalFiles={handleImportLocalFiles}
            onGoToSetup={() => setActiveTab('setup')}
          />
        )}

        {activeTab === 'setup' && (
          <IOSSetupView
            shortcutSetup={shortcutSetup}
            onGoToVault={() => setActiveTab('vault')}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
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
                  isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-[11px] font-medium tracking-tight">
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
          className="fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg lg:bottom-6 lg:left-auto lg:right-6"
        >
          {toast}
        </div>
      )}

      <MediaPlayerSheet
        item={playingItem}
        onClose={handleClosePlayer}
        onExportFiles={handleExportFiles}
        onProgressUpdated={handleProgressUpdated}
        onDurationDetected={handleDurationDetected}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete file from Vault?"
        description={
          pendingDeleteItem
            ? `Permanently delete "${pendingDeleteItem.title}" from your device?`
            : ''
        }
        confirmLabel="Delete File"
        busy={confirmBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!confirmBusy) setPendingDeleteItem(null);
        }}
      />
    </div>
  );
}
