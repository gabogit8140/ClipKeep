import React, {useEffect, useMemo, useState} from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Film,
  HardDriveDownload,
  Link2,
  Loader2,
  Music,
  Play,
  Share2,
  Terminal,
  X,
} from 'lucide-react';
import type {AShellBridgeStatus} from '../hooks/useAShellBridge';
import type {AudioFormat, DirectFormatOption, InspectedMedia, MediaMode, OfflineMediaItem} from '../types/media';
import {
  ASHELL_START_BRIDGE_CMD,
  apiUrl,
  buildAShellCommand,
  buildAShellShortcutUrl,
  launchAShellMiniWithCommand,
} from '../utils/api';
import {extractFirstUrl, formatBytes, isSafeHttpUrl} from '../utils/format';

interface FetchViewProps {
  isOnline: boolean;
  bridge: AShellBridgeStatus;
  initialUrl: string;
  incomingDirectMedia: {url: string; title?: string; mode?: MediaMode} | null;
  onGoToIOSSetup: () => void;
  onSaveLocal: (params: {
    media: InspectedMedia;
    mode: MediaMode;
    formatId?: string;
    audioFormat: AudioFormat;
    directStreamUrl: string | null;
    exportImmediately?: boolean;
    onProgress: (loaded: number, total: number | null) => void;
  }) => Promise<OfflineMediaItem>;
  onPlaySavedItem: (item: OfflineMediaItem) => void;
  onGoToVault: () => void;
}

export const FetchView: React.FC<FetchViewProps> = ({
  isOnline,
  bridge,
  initialUrl,
  incomingDirectMedia,
  onGoToIOSSetup,
  onSaveLocal,
  onPlaySavedItem,
  onGoToVault,
}) => {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [mode, setMode] = useState<MediaMode>('video');
  const [audioFormat, setAudioFormat] = useState<AudioFormat>('m4a');
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bridgeMissingHint, setBridgeMissingHint] = useState(false);
  const [media, setMedia] = useState<InspectedMedia | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [thumbFailed, setThumbFailed] = useState(false);
  const [copiedDirectUrl, setCopiedDirectUrl] = useState(false);
  const [copiedAShellCmd, setCopiedAShellCmd] = useState(false);

  const [savingTarget, setSavingTarget] = useState<'local' | 'files' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{loaded: number; total: number | null} | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastSavedItem, setLastSavedItem] = useState<OfflineMediaItem | null>(null);

  const runInspect = async (raw: string) => {
    const cleaned = extractFirstUrl(raw);
    if (!cleaned) {
      setError('Paste a video or audio URL to inspect.');
      return;
    }
    if (!isOnline) {
      setError('You are offline. Reconnect to inspect new links or open Offline Vault to play saved files.');
      return;
    }

    setError(null);
    setBridgeMissingHint(false);
    setStatusMessage(null);
    setLastSavedItem(null);
    setThumbFailed(false);
    setInspecting(true);

    try {
      const res = await fetch(apiUrl('/api/ytdlp/inspect'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({url: cleaned}),
      });
      const data = (await res.json()) as InspectedMedia & {error?: string};
      if (!res.ok) {
        throw new Error(data.error || 'Unable to inspect this URL with yt-dlp.');
      }
      setMedia(data);
      setUrlInput(cleaned);
      setSelectedFormatId('');
      if (!bridge.setupRecord || bridge.bridgeState !== 'connected') {
        void bridge.checkNow();
      }
    } catch (err) {
      setMedia(null);
      if (err instanceof TypeError) {
        setBridgeMissingHint(true);
        setError(
          'Could not reach a-Shell mini on this device. Start "python3 clipkeep_bridge.py" in a-Shell mini, or use the Shortcut button below.',
        );
      } else {
        setError(err instanceof Error ? err.message : 'Inspection failed.');
      }
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
      void runInspect(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  useEffect(() => {
    if (incomingDirectMedia && isSafeHttpUrl(incomingDirectMedia.url)) {
      const incomingMode = incomingDirectMedia.mode ?? 'video';
      setMode(incomingMode);
      setMedia({
        id: `ashell-${Date.now()}`,
        title: incomingDirectMedia.title || 'Direct Stream from a-Shell mini',
        uploader: 'a-Shell mini',
        duration: null,
        durationString: 'Direct',
        thumbnail: null,
        extractor: 'a-Shell mini',
        webpageUrl: incomingDirectMedia.url,
        uploadDate: null,
        viewCount: null,
        description: '',
        directVideoUrl: incomingMode === 'video' ? incomingDirectMedia.url : null,
        directAudioUrl: incomingMode === 'audio' ? incomingDirectMedia.url : null,
        videoFormats: [],
        audioFormats: [],
      });
      setStatusMessage('Received direct media URL from a-Shell mini.');
    }
  }, [incomingDirectMedia]);

  const activeFormats: DirectFormatOption[] = useMemo(() => {
    if (!media) return [];
    return mode === 'video' ? media.videoFormats : media.audioFormats;
  }, [media, mode]);

  const selectedFormat = useMemo(() => {
    if (!activeFormats.length || !selectedFormatId) return null;
    return activeFormats.find((f) => f.formatId === selectedFormatId) ?? null;
  }, [activeFormats, selectedFormatId]);

  const activeDirectUrl = useMemo(() => {
    if (!media) return null;
    if (selectedFormat?.directUrl) return selectedFormat.directUrl;
    return mode === 'video' ? media.directVideoUrl : media.directAudioUrl;
  }, [media, mode, selectedFormat]);

  const handlePaste = async () => {
    setError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setError('Clipboard is empty.');
        return;
      }
      setUrlInput(extractFirstUrl(clip));
    } catch {
      setError('Safari blocked automatic clipboard read. Tap the input field and choose Paste.');
    }
  };

  const handleCopyDirectUrl = async () => {
    if (!activeDirectUrl) return;
    try {
      await navigator.clipboard.writeText(activeDirectUrl);
      setCopiedDirectUrl(true);
      setTimeout(() => setCopiedDirectUrl(false), 2000);
    } catch {
      setError('Unable to copy automatically. Tap and hold the URL to copy.');
    }
  };

  const handleSaveToLocal = async (exportImmediately: boolean) => {
    if (!media || savingTarget) return;
    setError(null);
    setStatusMessage(null);
    setSavingTarget(exportImmediately ? 'files' : 'local');
    setDownloadProgress({loaded: 0, total: null});

    try {
      const saved = await onSaveLocal({
        media,
        mode,
        formatId: selectedFormatId || undefined,
        audioFormat,
        directStreamUrl: activeDirectUrl,
        exportImmediately,
        onProgress: (loaded, total) => setDownloadProgress({loaded, total}),
      });
      setLastSavedItem(saved);
      setStatusMessage(
        exportImmediately
          ? `Saved "${saved.filename}" to Offline Vault and opened iOS Files share sheet.`
          : `Saved "${saved.filename}" (${formatBytes(saved.size)}) for offline playback.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setSavingTarget(null);
      setDownloadProgress(null);
    }
  };

  const progressPercent =
    downloadProgress && downloadProgress.total && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.loaded / downloadProgress.total) * 100))
      : null;

  const handleWakeBridge = async () => {
    bridge.startWaitingForBridge();
    await launchAShellMiniWithCommand(ASHELL_START_BRIDGE_CMD);
    setStatusMessage('Start command copied — paste & press Return in a-Shell mini, then switch back.');
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
      {/* Primary Input & Direct URL Column */}
      <div className="space-y-6 lg:col-span-7">
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Extract video or audio with a-Shell mini
            </h1>
            <p className="text-sm text-slate-600">
              Run <code className="font-mono text-xs text-slate-800">yt-dlp</code> locally on your iPhone or iPad to receive direct stream URLs and save offline to local storage or iOS Files.
            </p>
            <div className="pt-0.5 text-xs">
              {bridge.setupRecord ? (
                bridge.bridgeState === 'connected' ? (
                  <p className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      a-Shell mini setup complete · Bridge ready (yt-dlp {bridge.setupRecord.ytdlpVersion})
                    </span>
                  </p>
                ) : (
                  <p className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 text-slate-600">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span className="font-medium text-emerald-800">a-Shell mini setup complete</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => void handleWakeBridge()}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      Wake bridge
                    </button>
                  </p>
                )
              ) : (
                <button
                  type="button"
                  onClick={onGoToIOSSetup}
                  className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
                >
                  <Terminal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>First time? Complete one-tap a-Shell mini setup</span>
                </button>
              )}
            </div>
          </div>

          {!isOnline && (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-amber-950">
                You are currently offline. Saved media in your Offline Vault is still playable.
              </p>
              <button
                type="button"
                onClick={onGoToVault}
                className="min-h-[44px] shrink-0 rounded-xl bg-amber-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-950 whitespace-nowrap"
              >
                Open Offline Vault
              </button>
            </div>
          )}

          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void runInspect(urlInput);
            }}
          >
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
                  placeholder="https://vimeo.com/... or any yt-dlp supported URL"
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-10 pr-12 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
                {urlInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setUrlInput('');
                      setError(null);
                      setBridgeMissingHint(false);
                    }}
                    aria-label="Clear URL"
                    className="absolute right-1.5 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Media type">
                <button
                  type="button"
                  onClick={() => {
                    setMode('video');
                    setSelectedFormatId('');
                  }}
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
                  onClick={() => {
                    setMode('audio');
                    setSelectedFormatId('');
                  }}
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

              {mode === 'audio' && (
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Audio format">
                  {(['m4a', 'mp3'] as AudioFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setAudioFormat(fmt)}
                      className={`min-h-[40px] rounded-lg px-3 font-mono text-xs font-medium uppercase transition-colors ${
                        audioFormat === fmt
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 active:scale-[0.99] sm:col-span-4 whitespace-nowrap"
              >
                <ClipboardPaste className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                <span>Paste Link</span>
              </button>
              <button
                type="submit"
                disabled={inspecting || !urlInput.trim() || !isOnline}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-8 whitespace-nowrap"
              >
                {inspecting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>Running yt-dlp in a-Shell mini...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Inspect &amp; Get Direct URL</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {isSafeHttpUrl(extractFirstUrl(urlInput)) && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Terminal className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                  <span>Direct a-Shell mini handoff (no bridge needed)</span>
                </span>
                <button
                  type="button"
                  onClick={onGoToIOSSetup}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  Setup guide
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <a
                  href={buildAShellShortcutUrl(
                    buildAShellCommand({
                      url: extractFirstUrl(urlInput),
                      mode,
                      audioFormat,
                    }),
                  )}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Run in a-Shell mini Shortcut</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const cmd = buildAShellCommand({
                      url: extractFirstUrl(urlInput),
                      mode,
                      audioFormat,
                    });
                    try {
                      await navigator.clipboard.writeText(cmd);
                      setCopiedAShellCmd(true);
                      setTimeout(() => setCopiedAShellCmd(false), 2000);
                    } catch {
                      setError('Unable to copy automatically.');
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedAShellCmd ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      <span>Copied Command</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                      <span>Copy yt-dlp Command</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex flex-col gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
            >
              <span>{error}</span>
              {bridgeMissingHint && (
                bridge.setupRecord ? (
                  <button
                    type="button"
                    onClick={() => void handleWakeBridge()}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-red-800 px-3.5 text-xs font-medium text-white transition-colors hover:bg-red-900 whitespace-nowrap"
                  >
                    Wake a-Shell mini Bridge
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToIOSSetup}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-red-800 px-3.5 text-xs font-medium text-white transition-colors hover:bg-red-900 whitespace-nowrap"
                  >
                    One-Tap a-Shell Setup
                  </button>
                )
              )}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 sm:flex-row sm:items-center sm:justify-between"
            >
              <span>{statusMessage}</span>
              {lastSavedItem && (
                <button
                  type="button"
                  onClick={() => onPlaySavedItem(lastSavedItem)}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Play Offline</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Direct Media Stream URL & Formats Inspector */}
        {media && (
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                Direct {mode === 'video' ? 'video' : 'audio'} stream URL
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {selectedFormat ? `Format ${selectedFormat.formatId}` : 'Auto best iOS stream'}
              </span>
            </div>

            {activeDirectUrl && isSafeHttpUrl(activeDirectUrl) ? (
              <div className="mt-3 space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                  <p className="break-all font-mono text-xs leading-relaxed text-slate-700 select-all line-clamp-3">
                    {activeDirectUrl}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyDirectUrl()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copiedDirectUrl ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>Copied URL</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        <span>Copy Direct URL</span>
                      </>
                    )}
                  </button>
                  <a
                    href={activeDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    <span>Open Direct Stream</span>
                  </a>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-500">
                This source uses segmented streams; save directly to Offline Vault or iOS Files to mux a single playable file.
              </p>
            )}

            {activeFormats.length > 0 && (
              <div className="mt-6 border-t border-slate-100 pt-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Quality &amp; stream selection
                  </h3>
                  <span className="text-xs text-slate-500">Tap to choose format</span>
                </div>

                <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setSelectedFormatId('')}
                    className={`flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      selectedFormatId === '' ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {mode === 'video'
                          ? 'Best iOS Compatible (Auto MP4)'
                          : `Best Audio (Auto ${audioFormat.toUpperCase()})`}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Recommended for Safari &amp; Files playback
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium text-blue-700 shrink-0">
                      {selectedFormatId === '' ? 'Selected' : 'Auto'}
                    </span>
                  </button>

                  {activeFormats.map((fmt) => {
                    const isSelected = selectedFormatId === fmt.formatId;
                    return (
                      <button
                        key={fmt.formatId}
                        type="button"
                        onClick={() => setSelectedFormatId(fmt.formatId)}
                        className={`flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                          isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{fmt.label}</p>
                          <p className="mt-0.5 truncate font-mono text-xs text-slate-500 tabular-nums">
                            ID {fmt.formatId} · {fmt.tbr ? `${fmt.tbr} kbps` : fmt.vcodec}
                            {fmt.isProgressive ? ' · Direct single file' : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                            {formatBytes(fmt.filesize)}
                          </p>
                          {isSelected && <p className="text-xs font-medium text-blue-700">Selected</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right Column: Media Preview & Destination Actions */}
      <div className="space-y-6 lg:col-span-5">
        {media ? (
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
            <div className="overflow-hidden rounded-xl bg-slate-900">
              {media.thumbnail && !thumbFailed ? (
                <img
                  src={media.thumbnail}
                  alt={media.title}
                  referrerPolicy="no-referrer"
                  onError={() => setThumbFailed(true)}
                  className="aspect-video w-full object-cover"
                />
              ) : (
                <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 to-slate-950 p-6 text-slate-300">
                  {mode === 'video' ? (
                    <Film className="h-9 w-9 text-slate-400" aria-hidden="true" />
                  ) : (
                    <Music className="h-9 w-9 text-slate-400" aria-hidden="true" />
                  )}
                  <span className="max-w-xs truncate text-xs text-slate-400">{media.extractor}</span>
                </div>
              )}
            </div>

            <div className="mt-4">
              <h2 className="font-display text-lg font-bold leading-snug text-slate-900">
                {media.title}
              </h2>
              <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                {media.uploader} · {media.extractor} · {media.durationString}
              </p>
              {media.description && (
                <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-600">
                  {media.description}
                </p>
              )}
            </div>

            {savingTarget && (
              <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-950">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
                    Downloading via a-Shell mini...
                  </span>
                  {downloadProgress && downloadProgress.loaded > 0 && (
                    <span className="font-mono tabular-nums">
                      {formatBytes(downloadProgress.loaded)}
                      {downloadProgress.total ? ` / ${formatBytes(downloadProgress.total)}` : ''}
                    </span>
                  )}
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-200/80">
                  <div
                    className={`h-full rounded-full bg-blue-700 transition-all duration-150 ${
                      progressPercent === null ? 'w-1/2 animate-pulse' : ''
                    }`}
                    style={progressPercent !== null ? {width: `${progressPercent}%`} : undefined}
                  />
                </div>
              </div>
            )}

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={Boolean(savingTarget)}
                onClick={() => void handleSaveToLocal(false)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <HardDriveDownload className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Save to Local Offline Vault</span>
              </button>

              <button
                type="button"
                disabled={Boolean(savingTarget)}
                onClick={() => void handleSaveToLocal(true)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Save to iOS Files / Cloud Drive</span>
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
            <h2 className="font-display text-base font-bold text-slate-900">
              How Clipkeep works on iOS
            </h2>
            <ol className="mt-4 space-y-4 text-sm text-slate-600">
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-800">
                  1
                </span>
                <div>
                  <p className="font-medium text-slate-900">Run yt-dlp on your device</p>
                  <p className="mt-0.5 leading-relaxed">
                    Uses your iPhone or iPad&apos;s a-Shell mini app to inspect qualities and pull direct video or audio stream URLs with no external server.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-800">
                  2
                </span>
                <div>
                  <p className="font-medium text-slate-900">Play offline in Airplane Mode</p>
                  <p className="mt-0.5 leading-relaxed">
                    Store files in your local Offline Vault (IndexedDB) with an inline player, speed controls, and Lock Screen metadata.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-800">
                  3
                </span>
                <div>
                  <p className="font-medium text-slate-900">Save to iCloud Drive or any drive in Files</p>
                  <p className="mt-0.5 leading-relaxed">
                    Export directly through the native iOS Share Sheet into On My iPhone, iCloud Drive, or any connected storage provider in the Files app.
                  </p>
                </div>
              </li>
            </ol>
            {bridge.setupRecord ? (
              bridge.bridgeState === 'connected' ? (
                <p className="mt-5 flex items-center gap-2 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>a-Shell mini setup verified and bridge is active.</span>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleWakeBridge()}
                  className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Start Bridge in a-Shell mini</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onGoToIOSSetup}
                className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-800"
              >
                <Terminal className="h-4 w-4" aria-hidden="true" />
                <span>One-Tap a-Shell mini Setup</span>
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
