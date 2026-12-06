import React, {useMemo, useRef, useState} from 'react';
import {
  Film,
  FolderInput,
  HardDrive,
  Music,
  Play,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type {OfflineMediaItem} from '../types/media';
import {formatBytes, formatSavedDate} from '../utils/format';

interface VaultViewProps {
  items: OfflineMediaItem[];
  storageInfo: {usage: number; quota: number; persisted: boolean};
  onPlay: (item: OfflineMediaItem) => void;
  onExportFiles: (item: OfflineMediaItem) => Promise<void>;
  onRequestDelete: (item: OfflineMediaItem) => void;
  onImportLocalFiles: (files: FileList) => Promise<void>;
  onGoToFetch: () => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  items,
  storageInfo,
  onPlay,
  onExportFiles,
  onRequestDelete,
  onImportLocalFiles,
  onGoToFetch,
}) => {
  const [filter, setFilter] = useState<'all' | 'video' | 'audio'>('all');
  const [query, setQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.mode !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.uploader.toLowerCase().includes(q) ||
        item.extractor.toLowerCase().includes(q)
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
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Offline Vault
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Stored locally on your device for zero-network playback and 1-tap export to iOS Files or iCloud Drive.
            </p>
          </div>
          <div className="text-left sm:text-right font-mono tabular-nums">
            <p className="text-sm font-semibold text-slate-900">
              {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalSavedBytes)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {storageInfo.quota > 0
                ? `${formatBytes(storageInfo.usage)} of ${formatBytes(storageInfo.quota)} device quota`
                : 'Local IndexedDB ready'}
              {storageInfo.persisted ? ' · Persistent' : ''}
            </p>
          </div>
        </div>

        {storageInfo.quota > 0 && (
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-blue-700 transition-all duration-300"
              style={{width: `${quotaPct}%`}}
            />
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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

          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*,.mp4,.m4a,.mp3,.mov,.webm,.mkv,.aac,.wav"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onImportLocalFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FolderInput className="h-4 w-4 text-blue-700" aria-hidden="true" />
              <span>Import from a-Shell mini / Files</span>
            </button>
            <div className="relative w-full sm:w-56">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved media..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      {filteredItems.length === 0 ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <HardDrive className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-base font-bold text-slate-900">
            {items.length === 0 ? 'No offline media saved yet' : 'No matching saved files'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-600">
            {items.length === 0
              ? 'Fetch a URL using a-Shell mini or import downloads directly from your iOS Files app.'
              : 'Try clearing your search or switching the media filter.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={onGoToFetch}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-blue-700 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-800"
            >
              Fetch a Media URL
            </button>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5"
            >
              <div className="flex gap-3.5">
                <button
                  type="button"
                  onClick={() => onPlay(item)}
                  aria-label={`Play ${item.title}`}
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
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {item.uploader} · {item.extractor}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                    {item.ext.toUpperCase()} · {formatBytes(item.size)} · {item.durationString}
                    {item.savedAt ? ` · ${formatSavedDate(item.savedAt)}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlay(item)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Play</span>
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
                  aria-label={`Delete ${item.title} from local storage`}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
