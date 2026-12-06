export type MediaMode = 'video' | 'audio';
export type AudioFormat = 'm4a' | 'mp3';

export interface DirectFormatOption {
  formatId: string;
  ext: string;
  resolution: string;
  fps: number | null;
  vcodec: string;
  acodec: string;
  filesize: number | null;
  tbr: number | null;
  directUrl: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  isProgressive: boolean;
  label: string;
}

export interface InspectedMedia {
  id: string;
  title: string;
  uploader: string;
  duration: number | null;
  durationString: string;
  thumbnail: string | null;
  extractor: string;
  webpageUrl: string;
  uploadDate: string | null;
  viewCount: number | null;
  description: string;
  directVideoUrl: string | null;
  directAudioUrl: string | null;
  videoFormats: DirectFormatOption[];
  audioFormats: DirectFormatOption[];
}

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
  thumbnailDataUrl: string | null;
  savedAt: number;
  blob: Blob;
}
