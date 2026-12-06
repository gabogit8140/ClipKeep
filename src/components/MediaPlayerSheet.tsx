import React, {useEffect, useRef, useState} from 'react';
import {Film, Music, Share2, X} from 'lucide-react';
import type {OfflineMediaItem} from '../types/media';
import {formatBytes} from '../utils/format';

interface MediaPlayerSheetProps {
  item: OfflineMediaItem | null;
  onClose: () => void;
  onExportFiles: (item: OfflineMediaItem) => Promise<void>;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2];

export const MediaPlayerSheet: React.FC<MediaPlayerSheetProps> = ({
  item,
  onClose,
  onExportFiles,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!item || !item.blob) {
      setObjectUrl(null);
      return;
    }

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
      URL.revokeObjectURL(url);
    };
  }, [item]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  if (!item || !objectUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-sheet-title"
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="player-sheet-title" className="font-display text-lg font-bold leading-snug text-slate-900">
              {item.title}
            </h2>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {item.uploader} · {item.ext.toUpperCase()} · {formatBytes(item.size)} · {item.durationString}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl bg-slate-950">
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
                <div className="flex h-32 w-32 items-center justify-center rounded-2xl bg-slate-800 text-slate-300">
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
                className="w-full"
              />
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackRate(rate)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-mono font-medium tabular-nums transition-colors ${
                  playbackRate === rate
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            {item.mode === 'video' ? (
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Music className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Playing from local device storage</span>
          </div>
        </div>

        <div className="mt-5">
          <button
            type="button"
            onClick={() => void onExportFiles(item)}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 active:scale-[0.99]"
          >
            <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Save to iOS Files / iCloud Drive</span>
          </button>
        </div>
      </div>
    </div>
  );
};
