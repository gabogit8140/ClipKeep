import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Download,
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
  if (!ts) return 'Tap Sync iCloud to check for changes';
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
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [mode, setMode] = useState<MediaMode>('video');
  const [videoQuality, setVideoQuality] = useState<VideoQuality>('best');
  const [filter, setFilter] = useState<'all' | 'video' | 'audio'>('all');
  const [query, setQuery] = useState('');
  const inboxFileInputRef = useRef<HTMLInputElement | null>(null);
  const icloudFileInputRef = useRef<HTMLInputElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

  const icloudEnabled = icloudSync.config.enabled;
  const icloudFolder = icloudSync.config.folderName;
  const pendingRemoteFiles = icloudSync.config.pendingRemoteFiles;

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
    }
  }, [initialUrl]);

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

  return (
    <div className="space-y-6">
      {/* Single Way In: Add to Vault */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Add to Vault
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              {icloudEnabled ? (
                <>
                  Paste a video or audio link and tap <strong>Download to Vault</strong>. Files save
                  automatically into <strong>iCloud Drive → {icloudFolder}</strong> so your iPhone
                  and iPad stay in sync.
                </>
              ) : (
                <>
                  Paste a video or audio link and tap <strong>Download to Vault</strong>. Once
                  a-Shell mini finishes, move the file into your Vault and remove the temporary copy
                  so only one version is kept.
                </>
              )}
            </p>
          </div>
          <div className="pt-1 text-xs sm:pt-0 sm:text-right shrink-0">
            {shortcutSetup.setupRecord ? (
              <p className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Ready · yt-dlp {shortcutSetup.setupRecord.ytdlpVersion}</span>
              </p>
            ) : (
              <button
                type="button"
                onClick={onGoToSetup}
                className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Set up Shortcut (15s)</span>
              </button>
            )}
          </div>
        </div>

        {!isOnline && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
            You are offline. All media in your Vault below is playable in Airplane Mode.
          </div>
        )}

        <div className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="media-url-input" className="sr-only">
              Media URL
            </label>
            <div className="relative flex items-center">
              <Link2
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400"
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
                placeholder="Tap here and paste any video or audio URL"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-10 pr-12 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              {urlInput && (
                <button
                  type="button"
                  onClick={() => setUrlInput('')}
                  aria-label="Clear URL"
                  className="absolute right-1.5 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex items-center gap-1 rounded-xl bg-slate-100 p-1"
              role="group"
              aria-label="Media type"
            >
              <button
                type="button"
                onClick={() => setMode('video')}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'video'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Video</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('audio')}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'audio'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Music className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Audio</span>
              </button>
            </div>

            {mode === 'video' && (
              <div
                className="flex items-center gap-1 rounded-xl bg-slate-100 p-1"
                role="group"
                aria-label="Video quality"
              >
                {VIDEO_QUALITIES.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    onClick={() => setVideoQuality(q.value)}
                    className={`min-h-[40px] rounded-lg px-2.5 font-mono text-xs font-medium transition-colors ${
                      videoQuality === q.value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Single Primary Download Button */}
          {hasValidUrl && isOnline ? (
            <a
              href={downloadShortcutHref}
              onClick={() => onStartDownloadToVault(cleanedUrl, mode)}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 active:scale-[0.99]"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {icloudEnabled ? `Download & Sync to iCloud` : 'Download to Vault'}
              </span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="flex min-h-[52px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {icloudEnabled ? `Download & Sync to iCloud` : 'Download to Vault'}
              </span>
            </button>
          )}
        </div>

        {/* Step 2: Import newly downloaded file into Vault */}
        {pendingDownload && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/75 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-display text-sm font-bold text-blue-950">
                {pendingDownload.ready && pendingDownload.title
                  ? `Ready: ${pendingDownload.title}`
                  : 'Download finished in a-Shell mini?'}
              </p>
              <p className="text-xs leading-relaxed text-blue-900/85">
                {icloudEnabled ? (
                  <>
                    Tap <strong>Add to Vault</strong> and pick{' '}
                    {pendingDownload.filename ? (
                      <code className="font-mono font-semibold text-blue-950">
                        {pendingDownload.filename}
                      </code>
                    ) : (
                      'your downloaded file'
                    )}{' '}
                    from <strong>iCloud Drive → {icloudFolder}</strong>. The iCloud copy stays
                    synced for your other device.
                  </>
                ) : (
                  <>
                    Tap <strong>Move into Vault</strong> and pick{' '}
                    {pendingDownload.filename ? (
                      <code className="font-mono font-semibold text-blue-950">
                        {pendingDownload.filename}
                      </code>
                    ) : (
                      'your downloaded file'
                    )}{' '}
                    from <strong>On My iPhone → a-Shell mini → Clipkeep_Inbox</strong>.
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  (icloudEnabled ? icloudFileInputRef : inboxFileInputRef).current?.click()
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <FolderInput className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{icloudEnabled ? 'Add to Vault' : 'Move into Vault'}</span>
              </button>
              <button
                type="button"
                onClick={onDismissPendingDownload}
                aria-label="Dismiss download prompt"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-blue-700/70 hover:bg-blue-100 hover:text-blue-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Single-Copy Cleanup (only when using local Clipkeep_Inbox without iCloud Sync) */}
        {!icloudEnabled && pendingTempCleanup && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-display text-sm font-bold text-emerald-950">
                Saved to Vault — remove temporary copy
              </p>
              <p className="text-xs leading-relaxed text-emerald-900/85">
                Tap <strong>Delete Temp Copy</strong> to erase{' '}
                <code className="font-mono font-semibold text-emerald-950">
                  {pendingTempCleanup}
                </code>{' '}
                from <strong>a-Shell mini</strong> so only one copy stays on your device.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={cleanupShortcutHref}
                onClick={() => onStartTempCleanup()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-900 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Delete Temp Copy</span>
              </a>
              <button
                type="button"
                onClick={onDismissTempCleanup}
                aria-label="Dismiss cleanup reminder"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-emerald-800/70 hover:bg-emerald-100 hover:text-emerald-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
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
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Your Vault
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Play saved videos and audio offline or sync with your other Apple devices.
            </p>
          </div>
          <div className="text-left sm:text-right font-mono tabular-nums">
            <p className="text-xs font-semibold text-slate-900">
              {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalSavedBytes)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {storageInfo.quota > 0
                ? `${formatBytes(storageInfo.usage)} of ${formatBytes(storageInfo.quota)} device quota`
                : 'Offline storage ready'}
              {storageInfo.persisted ? ' · Persistent' : ''}
            </p>
          </div>
        </div>

        {/* iCloud Sync Strip */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
          {icloudEnabled ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 min-w-0">
                <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">
                    iCloud Drive → {icloudFolder}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {formatRelativeSyncTime(icloudSync.config.lastSyncedAt)} · Removes deleted
                    iCloud files &amp; checks for new ones
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {icloudSync.config.awaitingClipboardApply && (
                  <button
                    type="button"
                    onClick={() => void onApplyClipboardSync()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Apply iCloud Sync</span>
                  </button>
                )}
                <a
                  href={scanICloudHref}
                  onClick={onStartICloudScan}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                  <span>Sync iCloud</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Cloud className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <span>Keep iPhone &amp; iPad in sync with a default iCloud Drive folder</span>
              </div>
              <button
                type="button"
                onClick={onGoToSetup}
                className="self-start text-xs font-semibold text-blue-700 hover:underline sm:self-auto whitespace-nowrap"
              >
                Link iCloud Folder →
              </button>
            </div>
          )}
        </div>

        {/* New files detected in iCloud Drive from another device */}
        {icloudEnabled && pendingRemoteFiles.length > 0 && (
          <div className="mt-3.5 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-display text-sm font-bold text-blue-950">
                {pendingRemoteFiles.length} new{' '}
                {pendingRemoteFiles.length === 1 ? 'file' : 'files'} in iCloud Drive →{' '}
                {icloudFolder}
              </p>
              <p className="text-xs leading-relaxed text-blue-900/85">
                Ready to add to this device&apos;s Vault:{' '}
                <span className="font-mono font-medium text-blue-950">
                  {pendingRemoteFiles.slice(0, 3).join(', ')}
                  {pendingRemoteFiles.length > 3
                    ? ` +${pendingRemoteFiles.length - 3} more`
                    : ''}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => icloudFileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <FolderInput className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Import from iCloud</span>
              </button>
              <button
                type="button"
                onClick={icloudSync.dismissPendingRemoteFiles}
                aria-label="Dismiss new iCloud files notice"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-blue-700/70 hover:bg-blue-100 hover:text-blue-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {storageInfo.quota > 0 && items.length > 0 && (
          <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-blue-700 transition-all duration-300"
              style={{width: `${quotaPct}%`}}
            />
          </div>
        )}

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
            {(['all', 'video', 'audio'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your Vault..."
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </section>

      {filteredItems.length === 0 ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <HardDrive className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 font-display text-base font-bold text-slate-900">
            {items.length === 0 ? 'Your Vault is empty' : 'No matching files'}
          </h3>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-600">
            {items.length === 0
              ? 'Paste any video or audio URL above and tap Download to Vault.'
              : 'Try clearing your search or switching the media filter.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() =>
                (icloudEnabled ? icloudFileInputRef : localFileInputRef).current?.click()
              }
              className="mt-4 text-xs font-medium text-blue-700 hover:underline"
            >
              {icloudEnabled
                ? `Or import from iCloud Drive → ${icloudFolder}`
                : 'Or add a file from iCloud Drive or Device'}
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

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5"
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
                      className="group relative h-20 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-900 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    >
                      {item.thumbnailDataUrl ? (
                        <img
                          src={item.thumbnailDataUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-slate-800 text-slate-300">
                          {item.mode === 'video' ? (
                            <Film className="h-6 w-6" aria-hidden="true" />
                          ) : (
                            <Music className="h-6 w-6" aria-hidden="true" />
                          )}
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 transition-colors group-hover:bg-slate-950/20">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-900 shadow-xs">
                          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      {displayDuration && (
                        <span className="absolute bottom-1.5 right-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-white tabular-nums">
                          {displayDuration}
                        </span>
                      )}
                      {progressPct > 0 && (
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-950/50">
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
                        <h3 className="line-clamp-2 font-display text-sm font-bold leading-snug text-slate-900 hover:text-blue-700">
                          {item.title}
                        </h3>
                      </button>
                      <p className="mt-1 truncate text-xs text-slate-500">{item.uploader}</p>
                      <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                        {item.ext.toUpperCase()} · {formatBytes(item.size)}
                        {displayDuration ? ` · ${displayDuration}` : ''}
                        {item.savedAt ? ` · ${formatSavedDate(item.savedAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPlay(item)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>
                          {hasResume && progress
                            ? `Resume ${formatTimestamp(progress.currentTime)}`
                            : 'Play'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onExportFiles(item)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Share2 className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                        <span>Save to Files / Cloud</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRequestDelete(item)}
                      aria-label={`Delete ${item.title}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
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
              className="text-xs font-medium text-slate-500 hover:text-blue-700 hover:underline"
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
