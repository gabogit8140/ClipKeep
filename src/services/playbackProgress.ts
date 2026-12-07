const STORAGE_KEY = 'clipkeep_playback_progress_v1';

export interface PlaybackProgress {
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export function getAllPlaybackProgress(): Record<string, PlaybackProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PlaybackProgress>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllPlaybackProgress(map: Record<string, PlaybackProgress>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getPlaybackProgress(itemId: string): PlaybackProgress | null {
  const all = getAllPlaybackProgress();
  const entry = all[itemId];
  if (
    entry &&
    typeof entry.currentTime === 'number' &&
    Number.isFinite(entry.currentTime) &&
    entry.currentTime >= 2
  ) {
    return entry;
  }
  return null;
}

export function savePlaybackProgress(
  itemId: string,
  currentTime: number,
  duration: number,
): void {
  if (!Number.isFinite(currentTime)) return;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const all = getAllPlaybackProgress();

  // Clear saved position if at the very beginning or completed (within last 2.5s)
  if (currentTime < 2 || (safeDuration > 5 && safeDuration - currentTime <= 2.5)) {
    if (itemId in all) {
      delete all[itemId];
      writeAllPlaybackProgress(all);
    }
    return;
  }

  all[itemId] = {
    currentTime: Math.floor(currentTime),
    duration: Math.floor(safeDuration),
    updatedAt: Date.now(),
  };
  writeAllPlaybackProgress(all);
}

export function clearPlaybackProgress(itemId: string): void {
  const all = getAllPlaybackProgress();
  if (itemId in all) {
    delete all[itemId];
    writeAllPlaybackProgress(all);
  }
}

export function formatTimestamp(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
