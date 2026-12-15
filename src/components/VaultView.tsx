import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Film,
  FolderInput,
  HardDrive,
  Link2,
  Music,
  Play,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {ICloudSyncState} from '../hooks/useICloudSync';
import type {ShortcutSetupState} from '../hooks/useShortcutSetup';
import {formatTimestamp, type PlaybackProgress} from '../services/playbackProgress';
import type {MediaMode, OfflineMediaItem, VideoQuality} from '../types/media';
import {
  buildAShellDeleteTempCopyCommand,
  buildAShellDownloadToVaultCommand,
  buildAShellScanICloudCommand,
  buildAShellShortcutUrl,
  buildICloudFilesAppUrl,
  normalizeFilenameKey,
} from '../utils/api';
import {
  extractFirstUrl,
  formatBytes,
  formatSavedDate,
  isSafeHttpUrl,
} from '../utils/format';

export interface PendingDownload {
  waiting: boolean;
  ready: boolean;
  title?: string;
  uploader?: string;
  duration?: string;
  filename?: string;
  mode?: MediaMode;
  ext?: string;
  sourceUrl?: string;
}

type WorkflowPanel = 'download' | 'sync';

interface VaultViewProps {
  isOnline: boolean;
  shortcutSetup: ShortcutSetupState;
  icloudSync: ICloudSyncState;
  initialUrl: string;
  items: OfflineMediaItem[];
  playbackProgressMap: Record<string, PlaybackProgress>;
  storageInfo: {usage: number; quota: number; persisted: boolean};
  pendingDownload: PendingDownload | null;
  pendingTempCleanup: string | null;
  onStartDownloadToVault: (sourceUrl: string, mode: MediaMode) => void;
  onDismissPendingDownload: () => void;
  onStartTempCleanup: () => void;
  onDismissTempCleanup: () => void;
  onStartICloudScan: () => void;
  onApplyClipboardSync: () => Promise<void>;
  onPlay: (item: OfflineMediaItem) => void;
  onExportFiles: (item: OfflineMediaItem) => Promise<void>;
  onRequestDelete: (item: OfflineMediaItem) => void;
  onImportLocalFiles: (
    files: FileList,
    source: 'inbox' | 'icloud' | 'local',
  ) => Promise<void>;
  onGoToSetup: () => void;
}

const VIDEO_QUALITIES: {value: VideoQuality; label: string}[] = [
  {value: 'best', label: 'Best'},
  {value: '1080', label: '1080p'},
  {value: '720', label: '720p'},
  {value: '480', label: '480p'},
];

function formatRelativeSyncTime(ts: number | null): string {
  if (!ts) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Synced just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Synced ${diffHr}h ago`;
  return `Synced ${formatSavedDate(ts)}`;
}

export const VaultView: React.FC<VaultViewProps> = ({
  isOnline,
  shortcutSetup,
  icloudSync,
  initialUrl,
  items,
  playbackProgressMap,
  storageInfo,
  pendingDownload,
  pendingTempCleanup,
  onStartDownloadToVault,
  onDismissPendingDownload,
  onStartTempCleanup,
  onDismissTempCleanup,
  onStartICloudScan,
  onApplyClipboardSync,
  onPlay,
  onExportFiles,
  onRequestDelete,
  onImportLocalFiles,
  onGoToSetup,
}) => {
  const [activePanel, setActivePanel] = useState<WorkflowPanel>('download');
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [mode, setMode] = useState<MediaMode>('video');
  const [videoQuality, setVideoQuality] = useState<VideoQuality>('best');
  const [filter, setFilter] = useState<'all' | 'video' | 'audio'>('all');
  const [query, setQuery] = useState('');
  const inboxFileInputRef = useRef<HTMLInputElement | null>(null);
  const icloudFileInputRef = useRef<HTMLInputElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const prevPendingRemoteCountRef = useRef(icloudSync.config.pendingRemoteFiles.length);

  const icloudEnabled = icloudSync.config.enabled;
  const icloudFolder = icloudSync.config.folderName;
  const pendingRemoteFiles = icloudSync.config.pendingRemoteFiles;
  const awaitingApply = icloudSync.config.awaitingClipboardApply;

  const knownSyncedSet = useMemo(
    () => new Set(icloudSync.config.knownSyncedFilenames.map((f) => normalizeFilenameKey(f))),
    [icloudSync.config.knownSyncedFilenames],
  );

  const openSyncFolderHref = useMemo(
    () => buildICloudFilesAppUrl(icloudFolder, icloudSync.config.folderPath),
    [icloudFolder, icloudSync.config.folderPath],
  );

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
      setActivePanel('download');
    }
  }, [initialUrl]);

  // Automatically bring the iCloud Sync workflow into view when new remote files are discovered
  useEffect(() => {
    if (pendingRemoteFiles.length > prevPendingRemoteCountRef.current) {
      setActivePanel('sync');
    }
    prevPendingRemoteCountRef.current = pendingRemoteFiles.length;
  }, [pendingRemoteFiles.length]);

  const cleanedUrl = useMemo(() => extractFirstUrl(urlInput), [urlInput]);
  const hasValidUrl = useMemo(() => isSafeHttpUrl(cleanedUrl), [cleanedUrl]);

  const downloadShortcutHref = useMemo(() => {
    if (!hasValidUrl) return '';
    return buildAShellShortcutUrl(
      buildAShellDownloadToVaultCommand({
        url: cleanedUrl,
        mode,
        quality: videoQuality,
        icloudFolder: icloudEnabled ? icloudFolder : null,
      }),
    );
  }, [hasValidUrl, cleanedUrl, mode, videoQuality, icloudEnabled, icloudFolder]);

  const cleanupShortcutHref = useMemo(() => {
    if (!pendingTempCleanup) return '';
    return buildAShellShortcutUrl(buildAShellDeleteTempCopyCommand(pendingTempCleanup, 'temp'));
  }, [pendingTempCleanup]);

  const scanICloudHref = useMemo(() => {
    if (!icloudEnabled) return '';
    return buildAShellShortcutUrl(buildAShellScanICloudCommand(icloudFolder));
  }, [icloudEnabled, icloudFolder]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.mode !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.uploader.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const totalSavedBytes = useMemo(
    () => items.reduce((acc, item) => acc + item.size, 0),
    [items],
  );

  const quotaPct =
    storageInfo.quota > 0
      ? Math.min(100, Math.max(2, Math.round((storageInfo.usage / storageInfo.quota) * 100)))
      : 0;

  const syncAttentionCount = (awaitingApply ? 1 : 0) + pendingRemoteFiles.length;

  return (
    <div className="space-y-6">
      {/* Organized 2-Mode Action Deck: Download | iCloud Sync */}
      <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-200/90 p-1 self-start"
            role="tablist"
            aria-label="Workflow mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'download'}
              onClick={() => setActivePanel('download')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors whitespace-nowrap ${
                activePanel === 'download'
                  ? 'bg-slate-950 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'sync'}
              onClick={() => setActivePanel('sync')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors whitespace-nowrap ${
                activePanel === 'sync'
                  ? 'bg-slate-950 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                iCloud Sync{syncAttentionCount > 0 ? ` (${syncAttentionCount})` : ''}
              </span>
            </button>
          </div>

          <div className="text-xs shrink-0">
            {shortcutSetup.setupRecord ? (
              <p className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  yt-dlp {shortcutSetup.setupRecord.ytdlpVersion}
                  {icloudEnabled ? ` · iCloud → ${icloudFolder}` : ''}
                </span>
              </p>
            ) : (
              <button
                type="button"
                onClick={onGoToSetup}
                className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Set up Shortcut (15s)</span>
              </button>
            )}
          </div>
        </div>

        {!isOnline && (
          <div className="mt-4 rounded-xl border border-amber-400 bg-amber-100 px-4 py-3 text-sm font-medium text-amber-950">
            You are offline. All media in your Vault below is playable in Airplane Mode.
          </div>
        )}

        {/* PANEL 1: DOWNLOAD WORKFLOW (Clear Step 1 -> Step 2) */}
        {activePanel === 'download' && (
          <div className="mt-5 space-y-4">
            {/* Step 1: Download via a-Shell mini */}
            <div className="rounded-xl border border-slate-300 bg-slate-50/90 p-4 space-y-3.5">
              <div className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-950 font-mono text-xs font-bold text-white">
                  1
                </span>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-950">
                    {icloudEnabled
                      ? `Download directly into iCloud Drive → ${icloudFolder}`
                      : 'Download video or audio via a-Shell mini'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-700">
                    {icloudEnabled
                      ? 'Paste a link and download. The file is saved automatically to your shared iCloud folder for both iPhone and iPad.'
                      : 'Paste a link, choose Video or Audio, and tap Download.'}
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="media-url-input" className="sr-only">
                  Media URL
                </label>
                <div className="relative flex items-center">
                  <Link2
                    className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-600"
                    aria-hidden="true"
                  />
                  <input
                    id="media-url-input"
                    type="url"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted) {
                        const extracted = extractFirstUrl(pasted);
                        if (extracted !== pasted) {
                          e.preventDefault();
                          setUrlInput(extracted);
                        }
                      }
                    }}
                    placeholder="Paste any video or audio URL"
                    className="min-h-[48px] w-full rounded-xl border border-slate-400 bg-white pl-10 pr-12 text-sm font-medium text-slate-950 placeholder:font-normal placeholder:text-slate-500 shadow-2xs transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  />
                  {urlInput && (
                    <button
                      type="button"
                      onClick={() => setUrlInput('')}
                      aria-label="Clear URL"
                      className="absolute right-1.5 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-950"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className="flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-200/90 p-1"
                  role="group"
                  aria-label="Media type"
                >
                  <button
                    type="button"
                    onClick={() => setMode('video')}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                      mode === 'video'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('audio')}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                      mode === 'audio'
                        ? 'bg-slate-950 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <Music className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Audio</span>
                  </button>
                </div>

                {mode === 'video' && (
                  <div
                    className="flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-200/90 p-1"
                    role="group"
                    aria-label="Video quality"
                  >
                    {VIDEO_QUALITIES.map((q) => (
                      <button
                        key={q.value}
                        type="button"
                        onClick={() => setVideoQuality(q.value)}
                        className={`min-h-[40px] rounded-lg px-2.5 font-mono text-xs font-semibold transition-colors ${
                          videoQuality === q.value
                            ? 'bg-slate-950 text-white shadow-xs'
                            : 'text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {hasValidUrl && isOnline ? (
                <a
                  href={downloadShortcutHref}
                  onClick={() => onStartDownloadToVault(cleanedUrl, mode)}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 active:scale-[0.99]"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {icloudEnabled ? 'Download & Sync to iCloud' : 'Download to Vault'}
                  </span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex min-h-[52px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-200 px-5 text-sm font-semibold text-slate-600"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {icloudEnabled ? 'Download & Sync to iCloud' : 'Download to Vault'}
                  </span>
                </button>
              )}
            </div>

            {/* Step 2: Always-organized Import into Vault step (highlighted when a download was triggered) */}
            <div
              className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                pendingDownload
                  ? 'border-blue-400 bg-blue-50'
                  : 'border-slate-300 bg-slate-50/90'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold ${
                    pendingDownload
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-400 bg-white text-slate-900'
                  }`}
                >
                  2
                </span>
                <div className="min-w-0">
                  <p
                    className={`font-display text-sm font-bold ${
                      pendingDownload ? 'text-blue-950' : 'text-slate-950'
                    }`}
                  >
                    {pendingDownload
                      ? pendingDownload.title
                        ? `Ready to add: ${pendingDownload.title}`
                        : 'Download finished — add to your Vault'
                      : 'Add downloaded file to this device’s Vault'}
                  </p>
                  <p
                    className={`mt-0.5 text-xs leading-relaxed ${
                      pendingDownload ? 'text-blue-950' : 'text-slate-700'
                    }`}
                  >
                    {icloudEnabled ? (
                      <>
                        Pick your file from <strong>iCloud Drive → {icloudFolder}</strong>. The
                        iCloud copy remains synced for your other device.
                      </>
                    ) : (
                      <>
                        Pick your file from{' '}
                        <strong>On My iPhone → a-Shell mini → Clipkeep_Inbox</strong>.
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                <button
                  type="button"
                  onClick={() =>
                    (icloudEnabled ? icloudFileInputRef : inboxFileInputRef).current?.click()
                  }
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap ${
                    pendingDownload
                      ? 'bg-blue-700 text-white hover:bg-blue-800'
                      : 'border border-slate-400 bg-white text-slate-950 hover:bg-slate-100'
                  }`}
                >
                  <FolderInput className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{icloudEnabled ? 'Add from iCloud' : 'Move into Vault'}</span>
                </button>
                {pendingDownload && (
                  <button
                    type="button"
                    onClick={onDismissPendingDownload}
                    aria-label="Dismiss download prompt"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-blue-300 bg-white text-blue-900 hover:bg-blue-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Step 3: Local-only temp copy cleanup (hidden when iCloud Sync is enabled) */}
            {!icloudEnabled && pendingTempCleanup && (
              <div className="flex flex-col gap-3 rounded-xl border border-emerald-400 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-800 font-mono text-xs font-bold text-white">
                    3
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-emerald-950">
                      Remove temporary copy from a-Shell mini
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-emerald-950">
                      Erase{' '}
                      <code className="font-mono font-semibold text-emerald-950">
                        {pendingTempCleanup}
                      </code>{' '}
                      so only your Vault copy remains on this device.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                  <a
                    href={cleanupShortcutHref}
                    onClick={() => onStartTempCleanup()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-900 whitespace-nowrap"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Delete Temp Copy</span>
                  </a>
                  <button
                    type="button"
                    onClick={onDismissTempCleanup}
                    aria-label="Dismiss cleanup reminder"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PANEL 2: iCLOUD SYNC WORKFLOW (Clear Step 1 -> Step 2 + Direct Open Folder) */}
        {activePanel === 'sync' && (
          <div className="mt-5 space-y-4">
            {icloudEnabled ? (
              <>
                <div className="flex flex-col gap-3 rounded-xl border border-slate-300 bg-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-slate-950">
                        Sync Folder: iCloud Drive → {icloudFolder}
                      </p>
                      <p className="text-xs font-medium text-slate-700">
                        {formatRelativeSyncTime(icloudSync.config.lastSyncedAt)} · Shared between
                        iPhone &amp; iPad
                      </p>
                    </div>
                  </div>
                  <a
                    href={openSyncFolderHref}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-400 bg-white px-3.5 text-xs font-semibold text-slate-950 shadow-2xs transition-colors hover:bg-slate-200 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                    <span>Open Sync Folder</span>
                  </a>
                </div>

                {/* Sync Step 1: Scan iCloud Drive */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-300 bg-slate-50/90 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-950 font-mono text-xs font-bold text-white">
                      1
                    </span>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-slate-950">
                        Scan iCloud Drive for changes
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                        Checks <strong>iCloud Drive → {icloudFolder}</strong> to auto-remove files
                        deleted on your other device and detect new downloads.
                      </p>
                    </div>
                  </div>
                  <a
                    href={scanICloudHref}
                    onClick={onStartICloudScan}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap ml-9 sm:ml-0"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Scan iCloud Folder</span>
                  </a>
                </div>

                {/* Sync Step 2: Apply scan (Home Screen PWA) & Import new remote files */}
                <div
                  className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                    awaitingApply || pendingRemoteFiles.length > 0
                      ? 'border-blue-400 bg-blue-50'
                      : 'border-slate-300 bg-slate-50/90'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold ${
                        awaitingApply || pendingRemoteFiles.length > 0
                          ? 'bg-blue-700 text-white'
                          : 'border border-slate-400 bg-white text-slate-900'
                      }`}
                    >
                      2
                    </span>
                    <div className="min-w-0">
                      {awaitingApply ? (
                        <>
                          <p className="font-display text-sm font-bold text-blue-950">
                            Apply your iCloud scan result
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-blue-950">
                            Tap <strong>Apply Sync Result</strong> to remove deleted files from your
                            Vault and list new ones from iCloud Drive.
                          </p>
                        </>
                      ) : pendingRemoteFiles.length > 0 ? (
                        <>
                          <p className="font-display text-sm font-bold text-blue-950">
                            {pendingRemoteFiles.length} new{' '}
                            {pendingRemoteFiles.length === 1 ? 'file' : 'files'} waiting in iCloud
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-blue-950">
                            <span className="font-mono font-semibold">
                              {pendingRemoteFiles.slice(0, 3).join(', ')}
                              {pendingRemoteFiles.length > 3
                                ? ` +${pendingRemoteFiles.length - 3} more`
                                : ''}
                            </span>
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-display text-sm font-bold text-slate-950">
                            Import new files into this device’s Vault
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                            No unimported files detected right now. You can also import directly
                            from <strong>iCloud Drive → {icloudFolder}</strong> anytime.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pl-9 sm:pl-0">
                    {awaitingApply && (
                      <button
                        type="button"
                        onClick={() => void onApplyClipboardSync()}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Apply Sync Result</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => icloudFileInputRef.current?.click()}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap ${
                        pendingRemoteFiles.length > 0 && !awaitingApply
                          ? 'bg-blue-700 text-white hover:bg-blue-800'
                          : 'border border-slate-400 bg-white text-slate-950 hover:bg-slate-100'
                      }`}
                    >
                      <FolderInput className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {pendingRemoteFiles.length > 0
                          ? `Import New (${pendingRemoteFiles.length})`
                          : 'Import from iCloud'}
                      </span>
                    </button>
                    {pendingRemoteFiles.length > 0 && (
                      <button
                        type="button"
                        onClick={icloudSync.dismissPendingRemoteFiles}
                        aria-label="Dismiss new iCloud files notice"
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-blue-300 bg-white text-blue-900 hover:bg-blue-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-300 bg-slate-50/90 p-5 text-center space-y-3">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-blue-200 bg-blue-100 text-blue-800">
                  <Cloud className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold text-slate-950">
                    Link a shared iCloud Drive folder
                  </h2>
                  <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-700">
                    Link one iCloud Drive folder on your iPhone and iPad so downloads save straight
                    to iCloud, deletions remove from both places, and your devices stay in sync.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGoToSetup}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-blue-800"
                >
                  <Cloud className="h-4 w-4" aria-hidden="true" />
                  <span>Set Up iCloud Sync Folder</span>
                </button>
              </div>
            )}
          </div>
        )}

        <input
          ref={inboxFileInputRef}
          type="file"
          accept="video/*,audio/*,.mp4,.m4a,.mp3,.mov,.webm,.mkv,.aac,.wav"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onImportLocalFiles(e.target.files, 'inbox');
              e.target.value = '';
            }
          }}
        />

        <input
          ref={icloudFileInputRef}
          type="file"
          accept="video/*,audio/*,.mp4,.m4a,.mp3,.mov,.webm,.mkv,.aac,.wav"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onImportLocalFiles(e.target.files, 'icloud');
              e.target.value = '';
            }
          }}
        />

        <input
          ref={localFileInputRef}
          type="file"
          accept="video/*,audio/*,.mp4,.m4a,.mp3,.mov,.webm,.mkv,.aac,.wav"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onImportLocalFiles(e.target.files, 'local');
              e.target.value = '';
            }
          }}
        />
      </section>

      {/* Vault Media Library */}
      <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-950">
              Your Vault
            </h2>
            <p className="mt-0.5 text-sm text-slate-700">
              Play offline, open your iCloud sync folder, or delete from Vault &amp; iCloud in one
              tap.
            </p>
          </div>
          <div className="text-left sm:text-right font-mono tabular-nums">
            <p className="text-xs font-bold text-slate-950">
              {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalSavedBytes)}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {storageInfo.quota > 0
                ? `${formatBytes(storageInfo.usage)} of ${formatBytes(storageInfo.quota)} device quota`
                : 'Offline storage ready'}
              {storageInfo.persisted ? ' · Persistent' : ''}
            </p>
          </div>
        </div>

        {storageInfo.quota > 0 && items.length > 0 && (
          <div className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-blue-700 transition-all duration-300"
              style={{width: `${quotaPct}%`}}
            />
          </div>
        )}

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-200/90 p-1 self-start">
            {(['all', 'video', 'audio'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold capitalize transition-colors ${
                  filter === tab
                    ? 'bg-slate-950 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your Vault..."
              className="min-h-[44px] w-full rounded-xl border border-slate-400 bg-white pl-9 pr-3 text-sm font-medium text-slate-950 placeholder:font-normal placeholder:text-slate-500 shadow-2xs focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
            />
          </div>
        </div>
      </section>

      {filteredItems.length === 0 ? (
        <section className="rounded-2xl border border-slate-300 bg-white px-6 py-12 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-300 bg-slate-100 text-slate-700">
            <HardDrive className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 font-display text-base font-bold text-slate-950">
            {items.length === 0 ? 'Your Vault is empty' : 'No matching files'}
          </h3>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-700">
            {items.length === 0
              ? 'Use the Download or iCloud Sync steps above to add media to this device.'
              : 'Try clearing your search or switching the media filter.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() =>
                (icloudEnabled ? icloudFileInputRef : localFileInputRef).current?.click()
              }
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-slate-400 bg-white px-4 text-xs font-semibold text-blue-700 shadow-2xs hover:bg-slate-100"
            >
              {icloudEnabled
                ? `Import from iCloud Drive → ${icloudFolder}`
                : 'Add a file from iCloud Drive or Device'}
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredItems.map((item) => {
              const progress = playbackProgressMap[item.id];
              const hasResume = Boolean(progress && progress.currentTime >= 2);
              const progressPct =
                hasResume && progress && progress.duration > 0
                  ? Math.min(100, Math.max(4, Math.round((progress.currentTime / progress.duration) * 100)))
                  : 0;
              const displayDuration =
                item.duration && item.duration > 0
                  ? formatTimestamp(item.duration)
                  : item.durationString && item.durationString.toLowerCase() !== 'offline'
                    ? item.durationString
                    : '';
              const isSyncedInICloud =
                icloudEnabled &&
                (item.extractor === 'iCloud Sync' ||
                  knownSyncedSet.has(normalizeFilenameKey(item.filename)));

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-300 bg-white p-4 shadow-xs sm:p-5"
                >
                  <div className="flex gap-3.5">
                    <button
                      type="button"
                      onClick={() => onPlay(item)}
                      aria-label={
                        hasResume && progress
                          ? `Resume ${item.title} at ${formatTimestamp(progress.currentTime)}`
                          : `Play ${item.title}`
                      }
                      className="group relative h-20 w-28 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    >
                      {item.thumbnailDataUrl ? (
                        <img
                          src={item.thumbnailDataUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-slate-800 text-slate-200">
                          {item.mode === 'video' ? (
                            <Film className="h-6 w-6" aria-hidden="true" />
                          ) : (
                            <Music className="h-6 w-6" aria-hidden="true" />
                          )}
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 transition-colors group-hover:bg-slate-950/20">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-950 shadow-sm">
                          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      {displayDuration && (
                        <span className="absolute bottom-1.5 right-1.5 rounded bg-slate-950/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-white tabular-nums">
                          {displayDuration}
                        </span>
                      )}
                      {progressPct > 0 && (
                        <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-slate-950/60">
                          <div
                            className="h-full bg-blue-500"
                            style={{width: `${progressPct}%`}}
                          />
                        </div>
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPlay(item)}
                        className="text-left focus-visible:outline-2 focus-visible:outline-blue-700"
                      >
                        <h3 className="line-clamp-2 font-display text-sm font-bold leading-snug text-slate-950 hover:text-blue-700">
                          {item.title}
                        </h3>
                      </button>
                      <p className="mt-1 flex items-center gap-1.5 truncate text-xs font-medium text-slate-700">
                        <span className="truncate">{item.uploader}</span>
                        {isSyncedInICloud && (
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-800">
                            · <Cloud className="h-3 w-3" aria-hidden="true" /> In iCloud
                          </span>
                        )}
                      </p>
                      <p className="mt-1 font-mono text-xs font-medium text-slate-700 tabular-nums">
                        {item.ext.toUpperCase()}
                        {item.mode === 'video' && item.videoHeight && item.videoHeight > 0
                          ? ` · ${item.videoHeight}p`
                          : ''}
                        {' · '}
                        {formatBytes(item.size)}
                        {displayDuration ? ` · ${displayDuration}` : ''}
                        {item.savedAt ? ` · ${formatSavedDate(item.savedAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPlay(item)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>
                          {hasResume && progress
                            ? `Resume ${formatTimestamp(progress.currentTime)}`
                            : 'Play'}
                        </span>
                      </button>

                      {isSyncedInICloud ? (
                        <>
                          <a
                            href={openSyncFolderHref}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-400 bg-white px-3.5 text-xs font-semibold text-slate-950 shadow-2xs transition-colors hover:bg-slate-100 whitespace-nowrap"
                          >
                            <Cloud className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                            <span>Open iCloud</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void onExportFiles(item)}
                            aria-label={`Share ${item.title}`}
                            title="Share or export copy"
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-400 bg-white text-slate-800 shadow-2xs transition-colors hover:bg-slate-100"
                          >
                            <Share2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onExportFiles(item)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-400 bg-white px-3.5 text-xs font-semibold text-slate-950 shadow-2xs transition-colors hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Share2 className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                          <span>
                            {icloudEnabled ? `Save to iCloud` : 'Save to Files / Cloud'}
                          </span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onRequestDelete(item)}
                      aria-label={`Delete ${item.title}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="text-center">
            <button
              type="button"
              onClick={() =>
                (icloudEnabled ? icloudFileInputRef : localFileInputRef).current?.click()
              }
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-400 bg-white px-4 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-100 hover:text-blue-700"
            >
              {icloudEnabled
                ? `Import from iCloud Drive → ${icloudFolder} or Device`
                : 'Add a file from iCloud Drive or Device'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
