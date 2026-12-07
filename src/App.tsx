import React, {useCallback, useEffect, useRef, useState} from 'react';
import {HardDrive, Zap} from 'lucide-react';
import {ConfirmDialog} from './components/ConfirmDialog';
import {IOSSetupView} from './components/IOSSetupView';
import {MediaPlayerSheet} from './components/MediaPlayerSheet';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {VaultView} from './components/VaultView';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {useShortcutSetup} from './hooks/useShortcutSetup';
import {
  deleteVaultItem,
  exportMediaToFiles,
  getStorageEstimate,
  listVaultItems,
  saveMediaToVault,
} from './services/offlineVault';
import {
  clearPlaybackProgress,
  getAllPlaybackProgress,
  type PlaybackProgress,
} from './services/playbackProgress';
import type {MediaMode, OfflineMediaItem} from './types/media';
import {HANDOFF_PULL_URL} from './utils/api';
import {extractFirstUrl, isSafeHttpUrl} from './utils/format';

type TabKey = 'vault' | 'setup';

function decodeHeader(headers: Headers, name: string, fallback = ''): string {
  const raw = headers.get(name);
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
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

  const [pullingState, setPullingState] = useState<{
    active: boolean;
    loaded: number;
    total: number | null;
    waitingReturn: boolean;
    fallbackHint: string | null;
  }>({
    active: false,
    loaded: 0,
    total: null,
    waitingReturn: false,
    fallbackHint: null,
  });

  const awaitingReturnRef = useRef(false);
  const pullInFlightRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 4000);
  }, []);

  const refreshVault = useCallback(async () => {
    try {
      const [items, estimate] = await Promise.all([listVaultItems(), getStorageEstimate()]);
      setVaultItems(items);
      setStorageInfo(estimate);
    } catch {
      // IndexedDB unavailable in strict private mode
    }
  }, []);

  const pullDownloadedFile = useCallback(
    async (showFallbackOnMiss: boolean) => {
      if (pullInFlightRef.current) return;
      pullInFlightRef.current = true;
      setPullingState((prev) => ({
        ...prev,
        active: true,
        loaded: 0,
        total: null,
        fallbackHint: null,
      }));

      try {
        const res = await fetch(HANDOFF_PULL_URL, {cache: 'no-store'});
        if (!res.ok) {
          throw new Error('Transfer unavailable');
        }

        const totalHeader = res.headers.get('Content-Length');
        const totalBytes = totalHeader ? Number(totalHeader) : null;
        const mode: MediaMode =
          decodeHeader(res.headers, 'X-Media-Mode', 'video') === 'audio' ? 'audio' : 'video';
        const ext = decodeHeader(res.headers, 'X-Media-Ext', mode === 'audio' ? 'm4a' : 'mp4');
        const title = decodeHeader(res.headers, 'X-Media-Title', 'Downloaded Media');
        const uploader = decodeHeader(res.headers, 'X-Media-Uploader', 'a-Shell mini');
        const durationString = decodeHeader(res.headers, 'X-Media-Duration', '');
        const filename = decodeHeader(res.headers, 'X-Media-Filename', `${title}.${ext}`);
        const mimeType =
          decodeHeader(res.headers, 'X-Media-Mime') ||
          res.headers.get('Content-Type')?.split(';')[0] ||
          (mode === 'audio' ? 'audio/mp4' : 'video/mp4');
        const directUrlRaw = decodeHeader(res.headers, 'X-Media-Direct-Url', '');
        const sourceUrlRaw = decodeHeader(res.headers, 'X-Media-Source-Url', '');

        let blob: Blob;
        if (res.body) {
          const reader = res.body.getReader();
          const chunks: BlobPart[] = [];
          let loaded = 0;
          while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              loaded += value.byteLength;
              setPullingState((prev) => ({...prev, loaded, total: totalBytes}));
            }
          }
          blob = new Blob(chunks, {type: mimeType});
        } else {
          blob = await res.blob();
          setPullingState((prev) => ({...prev, loaded: blob.size, total: blob.size}));
        }

        const item: OfflineMediaItem = {
          id: `vault-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title,
          uploader,
          extractor: 'a-Shell mini',
          sourceUrl: isSafeHttpUrl(sourceUrlRaw) ? sourceUrlRaw : '',
          directStreamUrl: isSafeHttpUrl(directUrlRaw) ? directUrlRaw : null,
          mode,
          ext,
          mimeType,
          filename,
          size: blob.size,
          duration: null,
          durationString: durationString || 'Offline',
          thumbnailDataUrl: null,
          savedAt: Date.now(),
          blob,
        };

        await saveMediaToVault(item);
        await refreshVault();

        if (!shortcutSetup.setupRecord) {
          shortcutSetup.markVerified();
        }

        awaitingReturnRef.current = false;
        setPullingState({
          active: false,
          loaded: 0,
          total: null,
          waitingReturn: false,
          fallbackHint: null,
        });
        showToast(`Saved "${title}" to your Vault.`);
      } catch {
        setPullingState((prev) => ({
          active: false,
          loaded: 0,
          total: null,
          waitingReturn: showFallbackOnMiss ? false : prev.waitingReturn,
          fallbackHint: showFallbackOnMiss
            ? 'Transfer window timed out. Tap Download to Vault again and switch back to Clipkeep once download finishes.'
            : null,
        }));
      } finally {
        pullInFlightRef.current = false;
      }
    },
    [refreshVault, shortcutSetup, showToast],
  );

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

    if (params.get('pull') === '1') {
      setActiveTab('vault');
      window.history.replaceState({}, '', window.location.pathname);
      void pullDownloadedFile(true);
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

  // Pull automatically ONLY when returning from a download the user just started
  useEffect(() => {
    const handleReturn = () => {
      if (document.visibilityState === 'visible' && awaitingReturnRef.current) {
        void pullDownloadedFile(false);
      }
    };
    window.addEventListener('focus', handleReturn);
    document.addEventListener('visibilitychange', handleReturn);
    return () => {
      window.removeEventListener('focus', handleReturn);
      document.removeEventListener('visibilitychange', handleReturn);
    };
  }, [pullDownloadedFile]);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  const handleStartDownloadToVault = () => {
    awaitingReturnRef.current = true;
    setPullingState({
      active: false,
      loaded: 0,
      total: null,
      waitingReturn: true,
      fallbackHint: null,
    });
  };

  const handleExportFiles = async (item: OfflineMediaItem) => {
    const method = await exportMediaToFiles(item);
    showToast(
      method === 'shared'
        ? 'Opened iOS Share Sheet — choose Save to Files or iCloud Drive.'
        : `Downloaded "${item.filename}".`,
    );
  };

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

  const handleImportLocalFiles = async (files: FileList) => {
    let importedCount = 0;
    for (const file of Array.from(files)) {
      const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch
        ? extMatch[1].toLowerCase()
        : file.type.startsWith('audio/')
          ? 'm4a'
          : 'mp4';
      const isAudio =
        file.type.startsWith('audio/') ||
        ['m4a', 'mp3', 'aac', 'wav', 'ogg', 'opus', 'flac'].includes(ext);
      const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported Media';

      const offlineItem: OfflineMediaItem = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: cleanTitle,
        uploader: 'Saved from iPhone',
        extractor: 'Local File',
        sourceUrl: '',
        directStreamUrl: null,
        mode: isAudio ? 'audio' : 'video',
        ext,
        mimeType: file.type || (isAudio ? 'audio/mp4' : 'video/mp4'),
        filename: file.name,
        size: file.size,
        duration: null,
        durationString: 'Offline',
        thumbnailDataUrl: null,
        savedAt: Date.now(),
        blob: file,
      };
      await saveMediaToVault(offlineItem);
      importedCount += 1;
    }
    if (importedCount > 0) {
      awaitingReturnRef.current = false;
      setPullingState({
        active: false,
        loaded: 0,
        total: null,
        waitingReturn: false,
        fallbackHint: null,
      });
      await refreshVault();
      showToast(
        `Added ${importedCount} ${importedCount === 1 ? 'file' : 'files'} to your Vault.`,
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
            pullingState={pullingState}
            onStartDownloadToVault={handleStartDownloadToVault}
            onRetryPull={() => void pullDownloadedFile(true)}
            onDismissPullHint={() => {
              awaitingReturnRef.current = false;
              setPullingState({
                active: false,
                loaded: 0,
                total: null,
                waitingReturn: false,
                fallbackHint: null,
              });
            }}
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
        onClose={() => setPlayingItem(null)}
        onExportFiles={handleExportFiles}
        onProgressUpdated={() => setPlaybackProgressMap(getAllPlaybackProgress())}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete file from Vault?"
        description={
          pendingDeleteItem
            ? `Remove "${pendingDeleteItem.title}" from your local Vault storage?`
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
