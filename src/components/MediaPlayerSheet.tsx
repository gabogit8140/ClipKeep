import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Cloud, Film, Music, RotateCcw, Share2, Trash2, X} from 'lucide-react';
import {
  clearPlaybackProgress,
  formatTimestamp,
  getPlaybackProgress,
  savePlaybackProgress,
} from '../services/playbackProgress';
import type {OfflineMediaItem} from '../types/media';
import {formatBytes} from '../utils/format';

interface MediaPlayerSheetProps {
  item: OfflineMediaItem | null;
  isSyncedInICloud?: boolean;
  icloudFolderName?: string;
  openSyncFolderHref?: string;
  onClose: () => void;
  onExportFiles: (item: OfflineMediaItem) => Promise<void>;
  onRequestDelete?: (item: OfflineMediaItem) => void;
  onProgressUpdated?: () => void;
  onDurationDetected?: (
    itemId: string,
    durationSeconds?: number | null,
    videoHeight?: number | null,
  ) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2];

export const MediaPlayerSheet: React.FC<MediaPlayerSheetProps> = ({
  item,
  isSyncedInICloud = false,
  icloudFolderName,
  openSyncFolderHref,
  onClose,
  onExportFiles,
  onRequestDelete,
  onProgressUpdated,
  onDurationDetected,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const [playbackIssue, setPlaybackIssue] = useState<string | null>(null);

  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const hasRestoredRef = useRef(false);
  const lastSavedTickRef = useRef(0);
  const onProgressUpdatedRef = useRef(onProgressUpdated);
  onProgressUpdatedRef.current = onProgressUpdated;
  const onDurationDetectedRef = useRef(onDurationDetected);
  onDurationDetectedRef.current = onDurationDetected;

  const saveCurrentTimeOnly = useCallback(() => {
    const el = mediaRef.current;
    if (!item || !el) return;
    savePlaybackProgress(item.id, el.currentTime, el.duration);
  }, [item]);

  const persistCurrentTimeAndNotify = useCallback(() => {
    const el = mediaRef.current;
    if (!item || !el) return;
    savePlaybackProgress(item.id, el.currentTime, el.duration);
    onProgressUpdatedRef.current?.();
  }, [item]);

  useEffect(() => {
    if (!item || !item.blob) {
      setObjectUrl(null);
      setResumedAt(null);
      return;
    }

    hasRestoredRef.current = false;
    lastSavedTickRef.current = 0;
    setPlaybackIssue(null);
    const saved = getPlaybackProgress(item.id);
    setResumedAt(saved ? saved.currentTime : null);

    const url = URL.createObjectURL(item.blob);
    setObjectUrl(url);
    setPlaybackRate(1);

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist: item.uploader,
          album: 'Clipkeep Offline Vault',
          artwork: item.thumbnailDataUrl
            ? [{src: item.thumbnailDataUrl, sizes: '512x512', type: 'image/jpeg'}]
            : [],
        });
      } catch {
        // MediaSession optional
      }
    }

    return () => {
      if (mediaRef.current) {
        savePlaybackProgress(item.id, mediaRef.current.currentTime, mediaRef.current.duration);
        onProgressUpdatedRef.current?.();
      }
      URL.revokeObjectURL(url);
    };
  }, [item]);

  // Save immediately if user switches apps or locks screen on iPhone/iPad
  useEffect(() => {
    if (!item) return;
    const handleHide = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentTimeAndNotify();
      }
    };
    const handlePageHide = () => persistCurrentTimeAndNotify();

    document.addEventListener('visibilitychange', handleHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleHide);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [item, persistCurrentTimeAndNotify]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const handleLoadedMetadata = () => {
    const el = mediaRef.current;
    if (!item || !el || hasRestoredRef.current) return;
    hasRestoredRef.current = true;

    if (
      item.mode === 'video' &&
      el instanceof HTMLVideoElement &&
      el.videoWidth === 0 &&
      el.videoHeight === 0
    ) {
      setPlaybackIssue(
        'This MP4 file uses a video codec (such as VP9 or AV1) that iOS Safari cannot render. Re-download it to get an iOS-compatible H.264 MP4.',
      );
    } else {
      setPlaybackIssue(null);
    }

    const detectedDuration =
      Number.isFinite(el.duration) && el.duration > 0 && (!item.duration || item.duration <= 0)
        ? el.duration
        : null;
    const detectedHeight =
      el instanceof HTMLVideoElement && el.videoHeight > 0 && !item.videoHeight
        ? el.videoHeight
        : null;
    if (detectedDuration !== null || detectedHeight !== null) {
      onDurationDetectedRef.current?.(item.id, detectedDuration, detectedHeight);
    }

    const saved = getPlaybackProgress(item.id);
    if (saved && saved.currentTime >= 2) {
      const target =
        Number.isFinite(el.duration) && el.duration > 5
          ? Math.min(saved.currentTime, Math.max(0, el.duration - 3))
          : saved.currentTime;
      if (target >= 2) {
        try {
          el.currentTime = target;
          setResumedAt(target);
        } catch {
          // ignore seek errors before buffer ready
        }
      }
    }
  };

  const handleTimeUpdate = () => {
    const el = mediaRef.current;
    if (!item || !el) return;
    const now = Date.now();
    if (now - lastSavedTickRef.current >= 2000) {
      lastSavedTickRef.current = now;
      savePlaybackProgress(item.id, el.currentTime, el.duration);
    }
  };

  const handleEnded = () => {
    if (!item) return;
    clearPlaybackProgress(item.id);
    setResumedAt(null);
    onProgressUpdatedRef.current?.();
  };

  const handleRestartFromBeginning = () => {
    const el = mediaRef.current;
    if (!item || !el) return;
    el.currentTime = 0;
    clearPlaybackProgress(item.id);
    setResumedAt(null);
    onProgressUpdatedRef.current?.();
  };

  const handleClose = () => {
    persistCurrentTimeAndNotify();
    onClose();
  };

  if (!item || !objectUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-sheet-title"
      onClick={handleClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-300 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-400 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id="player-sheet-title"
              className="font-display text-lg font-bold leading-snug text-slate-950"
            >
              {item.title}
            </h2>
            <p className="mt-1 text-xs font-medium text-slate-700 font-mono tabular-nums">
              {item.uploader} · {item.ext.toUpperCase()}
              {item.mode === 'video' && item.videoHeight && item.videoHeight > 0
                ? ` · ${item.videoHeight}p`
                : ''}
              {' · '}
              {formatBytes(item.size)}
              {item.duration && item.duration > 0
                ? ` · ${formatTimestamp(item.duration)}`
                : item.durationString && item.durationString.toLowerCase() !== 'offline'
                  ? ` · ${item.durationString}`
                  : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close player"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-slate-800 transition-colors hover:bg-slate-200 hover:text-slate-950"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-sm">
          {item.mode === 'video' ? (
            <video
              ref={(el) => {
                mediaRef.current = el;
              }}
              src={objectUrl}
              controls
              playsInline
              preload="metadata"
              poster={item.thumbnailDataUrl ?? undefined}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onPause={persistCurrentTimeAndNotify}
              onSeeked={saveCurrentTimeOnly}
              onEnded={handleEnded}
              onError={() =>
                setPlaybackIssue(
                  'iOS could not decode this video file (unsupported codec or incomplete MP4 header). Re-download it to get an iOS-compatible H.264 MP4.',
                )
              }
              className="aspect-video w-full bg-black object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-5 bg-slate-900 px-6 py-8 text-white">
              {item.thumbnailDataUrl ? (
                <img
                  src={item.thumbnailDataUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="h-36 w-36 rounded-2xl object-cover shadow-lg"
                />
              ) : (
                <div className="flex h-32 w-32 items-center justify-center rounded-2xl bg-slate-800 text-slate-200">
                  <Music className="h-12 w-12" aria-hidden="true" />
                </div>
              )}
              <audio
                ref={(el) => {
                  mediaRef.current = el;
                }}
                src={objectUrl}
                controls
                preload="metadata"
                onLoadedMetadata={handleLoadedMetadata}
                onTimeUpdate={handleTimeUpdate}
                onPause={persistCurrentTimeAndNotify}
                onSeeked={saveCurrentTimeOnly}
                onEnded={handleEnded}
                onError={() =>
                  setPlaybackIssue('iOS could not play this audio file. Try re-downloading it.')
                }
                className="w-full"
              />
            </div>
          )}
        </div>

        {playbackIssue && (
          <div className="mt-3 rounded-xl border border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-amber-950">
            {playbackIssue}
          </div>
        )}

        {resumedAt !== null && resumedAt >= 2 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-800">
            <span className="font-mono tabular-nums">
              Resumed at {formatTimestamp(resumedAt)}
            </span>
            <button
              type="button"
              onClick={handleRestartFromBeginning}
              className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-blue-700 hover:underline whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Start Over</span>
            </button>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-200/90 p-1">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackRate(rate)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-mono font-semibold tabular-nums transition-colors ${
                  playbackRate === rate
                    ? 'bg-slate-950 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
            {item.mode === 'video' ? (
              <Film className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            ) : (
              <Music className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            )}
            <span>Playing from Vault · position auto-saved</span>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2">
          {isSyncedInICloud && openSyncFolderHref ? (
            <>
              <a
                href={openSyncFolderHref}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 active:scale-[0.99]"
              >
                <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Open iCloud Folder</span>
              </a>
              <button
                type="button"
                onClick={() => void onExportFiles(item)}
                aria-label={`Share or save copy of ${item.title}`}
                title="Share or save copy"
                className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl border border-slate-400 bg-white px-3 text-slate-800 transition-colors hover:border-slate-500 hover:bg-slate-100 active:scale-[0.99]"
              >
                <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void onExportFiles(item)}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 active:scale-[0.99]"
            >
              {icloudFolderName ? (
                <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{icloudFolderName ? 'Save to iCloud' : 'Save to Files / Cloud'}</span>
            </button>
          )}
          {onRequestDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(item)}
              aria-label={`Delete ${item.title}`}
              className="flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 active:scale-[0.99]"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
