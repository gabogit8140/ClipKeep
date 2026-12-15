export type MediaMode = 'video' | 'audio';
export type VideoQuality = 'best' | '1080' | '720' | '480';

export interface OfflineMediaItem {
  id: string;
  title: string;
  uploader: string;
  extractor: string;
  sourceUrl: string;
  directStreamUrl: string | null;
  mode: MediaMode;
  ext: string;
  mimeType: string;
  filename: string;
  size: number;
  duration: number | null;
  durationString: string;
  videoHeight?: number | null;
  thumbnailDataUrl: string | null;
  savedAt: number;
  blob: Blob;
}
