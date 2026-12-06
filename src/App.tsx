import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Download, HardDrive, Terminal} from 'lucide-react';
import {ConfirmDialog} from './components/ConfirmDialog';
import {FetchView} from './components/FetchView';
import {IOSSetupView} from './components/IOSSetupView';
import {MediaPlayerSheet} from './components/MediaPlayerSheet';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {VaultView} from './components/VaultView';
import {useAShellBridge} from './hooks/useAShellBridge';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  deleteVaultItem,
  exportMediaToFiles,
  fetchThumbnailDataUrl,
  getStorageEstimate,
  listVaultItems,
  saveMediaToVault,
} from './services/offlineVault';
import type {
  AudioFormat,
  InspectedMedia,
  MediaMode,
  OfflineMediaItem,
} from './types/media';
import {apiUrl} from './utils/api';
import {extractFirstUrl} from './utils/format';

type TabKey = 'fetch' | 'vault' | 'ios';

export default function App() {
  const isOnline = useOnlineStatus();
  const bridge = useAShellBridge();
  const [activeTab, setActiveTab] = useState<TabKey>('fetch');
  const [sharedInitialUrl, setSharedInitialUrl] = useState('');
  const [incomingDirectMedia, setIncomingDirectMedia] = useState<{
    url: string;
    title?: string;
    mode?: MediaMode;
  } | null>(null);

  const [vaultItems, setVaultItems] = useState<OfflineMediaItem[]>([]);
  const [storageInfo, setStorageInfo] = useState({usage: 0, quota: 0, persisted: false});
  const [playingItem, setPlayingItem] = useState<OfflineMediaItem | null>(null);

  const [pendingDeleteItem, setPendingDeleteItem] = useState<OfflineMediaItem | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const wasVerifiedRef = useRef<boolean>(Boolean(bridge.setupRecord));

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3800);
  }, []);

  useEffect(() => {
    if (!wasVerifiedRef.current && bridge.setupRecord) {
      wasVerifiedRef.current = true;
      showToast('a-Shell mini setup verified — ready to extract media.');
    } else if (!bridge.setupRecord) {
      wasVerifiedRef.current = false;
    }
  }, [bridge.setupRecord, showToast]);

  const refreshVault = useCallback(async () => {
    try {
      const [items, estimate] = await Promise.all([listVaultItems(), getStorageEstimate()]);
      setVaultItems(items);
      setStorageInfo(estimate);
    } catch {
      // IndexedDB unavailable in strict private mode
    }
  }, []);

  // Read ?url=, ?text=, or ?directUrl= from iOS Shortcuts / a-Shell mini on launch
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const directUrlParam = params.get('directUrl');
    if (directUrlParam && /^https?:\/\//i.test(directUrlParam.trim())) {
      const modeParam = params.get('mode') === 'audio' ? 'audio' : 'video';
      setIncomingDirectMedia({
        url: directUrlParam.trim(),
        title: params.get('title') || undefined,
        mode: modeParam,
      });
      setActiveTab('fetch');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    const incoming = params.get('url') || params.get('text') || '';
    const extracted = incoming ? extractFirstUrl(incoming) : '';
    if (extracted && /^https?:\/\//i.test(extracted)) {
      setSharedInitialUrl(extracted);
      setActiveTab('fetch');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  const handleSaveLocal = async (params: {
    media: InspectedMedia;
    mode: MediaMode;
    formatId?: string;
    audioFormat: AudioFormat;
    directStreamUrl: string | null;
    exportImmediately?: boolean;
    onProgress: (loaded: number, total: number | null) => void;
  }): Promise<OfflineMediaItem> => {
    const res = await fetch(apiUrl('/api/ytdlp/download'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        url: params.media.webpageUrl,
        mode: params.mode,
        formatId: params.formatId,
        audioFormat: params.audioFormat,
        title: params.media.title,
      }),
    });

    if (!res.ok) {
      let errMessage = 'Download failed.';
      try {
        const errBody = (await res.json()) as {error?: string};
        if (errBody.error) errMessage = errBody.error;
      } catch {
        // non-JSON response
      }
      throw new Error(errMessage);
    }

    const totalHeader = res.headers.get('Content-Length');
    const totalBytes = totalHeader ? Number(totalHeader) : null;
    const ext = res.headers.get('X-Media-Ext') || (params.mode === 'audio' ? params.audioFormat : 'mp4');
    const mimeType =
      res.headers.get('X-Media-Mime') ||
      res.headers.get('Content-Type') ||
      (params.mode === 'audio' ? 'audio/mp4' : 'video/mp4');
    const encodedName = res.headers.get('X-Media-Filename');
    const filename = encodedName
      ? decodeURIComponent(encodedName)
      : `${params.media.title.slice(0, 80)}.${ext}`;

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
          params.onProgress(loaded, totalBytes);
        }
      }
      blob = new Blob(chunks, {type: mimeType});
    } else {
      blob = await res.blob();
      params.onProgress(blob.size, blob.size);
    }

    const thumbnailDataUrl = await fetchThumbnailDataUrl(params.media.thumbnail);

    const item: OfflineMediaItem = {
      id: `${params.media.id}-${params.mode}-${Date.now()}`,
      title: params.media.title,
      uploader: params.media.uploader,
      extractor: params.media.extractor,
      sourceUrl: params.media.webpageUrl,
      directStreamUrl: params.directStreamUrl,
      mode: params.mode,
      ext,
      mimeType,
      filename,
      size: blob.size,
      duration: params.media.duration,
      durationString: params.media.durationString,
      thumbnailDataUrl,
      savedAt: Date.now(),
      blob,
    };

    await saveMediaToVault(item);
    await refreshVault();

    if (params.exportImmediately) {
      await exportMediaToFiles(item);
    }

    return item;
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
      if (playingItem?.id === pendingDeleteItem.id) {
        setPlayingItem(null);
      }
      await refreshVault();
      showToast(`Removed "${pendingDeleteItem.title}" from local storage.`);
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
      const ext = extMatch ? extMatch[1].toLowerCase() : file.type.startsWith('audio/') ? 'm4a' : 'mp4';
      const isAudio =
        file.type.startsWith('audio/') || ['m4a', 'mp3', 'aac', 'wav', 'ogg', 'opus', 'flac'].includes(ext);
      const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported Media';

      const offlineItem: OfflineMediaItem = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: cleanTitle,
        uploader: 'a-Shell mini / Files',
        extractor: 'Local File',
        sourceUrl: '',
        directStreamUrl: null,
        mode: isAudio ? 'audio' : 'video',
        ext,
        mimeType: file.type || (isAudio ? 'audio/mp4' : 'video/mp4'),
        filename: file.name,
        size: file.size,
        duration: null,
        durationString: 'Imported',
        thumbnailDataUrl: null,
        savedAt: Date.now(),
        blob: file,
      };
      await saveMediaToVault(offlineItem);
      importedCount += 1;
    }
    if (importedCount > 0) {
      await refreshVault();
      showToast(
        `Imported ${importedCount} ${importedCount === 1 ? 'file' : 'files'} into Offline Vault.`,
      );
    }
  };

  const navItems: {key: TabKey; label: string; mobileLabel: string; icon: React.ComponentType<{className?: string}>}[] = [
    {key: 'fetch', label: 'Fetch', mobileLabel: 'Fetch', icon: Download},
    {key: 'vault', label: 'Offline Vault', mobileLabel: 'Vault', icon: HardDrive},
    {key: 'ios', label: 'a-Shell Setup', mobileLabel: 'Setup', icon: Terminal},
  ];

  return (
    <div className="min-h-dvh bg-[#F5F6F8] text-slate-900">
      {/* Top Bar — 3-Zone Contract on Desktop, Compact App Bar on Mobile */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-16 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('fetch')}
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
        {activeTab === 'fetch' && (
          <FetchView
            isOnline={isOnline}
            bridge={bridge}
            initialUrl={sharedInitialUrl}
            incomingDirectMedia={incomingDirectMedia}
            onGoToIOSSetup={() => setActiveTab('ios')}
            onSaveLocal={handleSaveLocal}
            onPlaySavedItem={(item) => setPlayingItem(item)}
            onGoToVault={() => setActiveTab('vault')}
          />
        )}

        {activeTab === 'vault' && (
          <VaultView
            items={vaultItems}
            storageInfo={storageInfo}
            onPlay={(item) => setPlayingItem(item)}
            onExportFiles={handleExportFiles}
            onRequestDelete={(item) => setPendingDeleteItem(item)}
            onImportLocalFiles={handleImportLocalFiles}
            onGoToFetch={() => setActiveTab('fetch')}
          />
        )}

        {activeTab === 'ios' && (
          <IOSSetupView bridge={bridge} onGoToFetch={() => setActiveTab('fetch')} />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-3 items-center">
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
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete offline file?"
        description={
          pendingDeleteItem
            ? `Remove "${pendingDeleteItem.title}" from your local device storage? You can download it again later if needed.`
            : ''
        }
        confirmLabel="Delete Local File"
        busy={confirmBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!confirmBusy) setPendingDeleteItem(null);
        }}
      />
    </div>
  );
}
