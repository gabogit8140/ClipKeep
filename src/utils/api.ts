import type {MediaMode, VideoQuality} from '../types/media';
import {GRAB_SCRIPT_ZLIB_B64} from './grabScriptPayload';

export const SHORTCUT_NAME = 'Clipkeep a-Shell';
export const SHORTCUT_CREATE_URL = 'shortcuts://create-shortcut';

export interface ICloudSyncManifest {
  v: number;
  folder: string;
  path?: string;
  ts: number;
  files: string[];
  verified?: boolean;
}

export function isOnGitHubPages(): boolean {
  if (typeof window === 'undefined') return false;
  const {protocol, hostname} = window.location;
  if (hostname.endsWith('.github.io')) return true;
  if (
    protocol === 'https:' &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    !hostname.endsWith('.run.app') &&
    !hostname.endsWith('.webcontainer.io') &&
    !hostname.endsWith('.aistudio.google.com')
  ) {
    return true;
  }
  return false;
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & {standalone?: boolean};
  return Boolean(nav.standalone) || window.matchMedia('(display-mode: standalone)').matches;
}

export function getGitHubPagesBaseUrl(): string {
  if (typeof window !== 'undefined' && isOnGitHubPages()) {
    const dir = window.location.pathname.endsWith('/')
      ? window.location.pathname
      : window.location.pathname.replace(/[^/]*$/, '');
    return `${window.location.origin}${dir}`;
  }
  return 'https://gabogit8140.github.io/ClipKeep/';
}

function encodeStrictArg(value: string): string {
  return encodeURIComponent(value).replace(/'/g, '%27');
}

export function sanitizeBookmarkName(name: string): string {
  return name.replace(/["'`;$&|\\\r\n]+/g, '').trim();
}

export function normalizeFilenameKey(name: string): string {
  return name.normalize('NFC').trim().toLowerCase();
}

function buildTildeBookmarkArg(icloudFolder?: string | null): string {
  const clean = sanitizeBookmarkName(icloudFolder || '');
  if (!clean) return '';
  // Pass ~Bookmark as a direct shell arg so a-Shell expands it (no semicolons — Execute Command runs a single command)
  return /^[A-Za-z0-9._-]+$/.test(clean) ? ` ~${clean}` : '';
}

function buildEmbeddedPythonBootstrap(): string {
  // Runs embedded clipkeep_grab.py directly in memory — ZERO network fetch to github.io,
  // ZERO IPv6/DNS stalls, ZERO newlines, ZERO semicolons, and ZERO leftover .py files.
  return `python3 -c "exec(__import__('zlib').decompress(__import__('base64').urlsafe_b64decode('${GRAB_SCRIPT_ZLIB_B64}')),{'__name__':'__main__'})"`;
}

export function buildAShellDownloadToVaultCommand(params: {
  url: string;
  mode: MediaMode;
  quality: VideoQuality;
  icloudFolder?: string | null;
}): string {
  const encodedTargetUrl = encodeStrictArg(params.url.trim());
  const bootstrap = buildEmbeddedPythonBootstrap();
  const cleanFolder = sanitizeBookmarkName(params.icloudFolder || '');
  const baseUrl = getGitHubPagesBaseUrl();
  const standaloneFlag = isStandalonePWA() ? '1' : '0';
  const syncArgs = cleanFolder
    ? ` --sync ${encodeStrictArg(cleanFolder)}${buildTildeBookmarkArg(cleanFolder)}`
    : '';
  const returnArgs = ` --return ${encodeStrictArg(baseUrl)} ${standaloneFlag}`;
  return `${bootstrap} ${encodedTargetUrl} ${params.mode} ${params.quality}${syncArgs}${returnArgs}`;
}

export function buildAShellVerifyCommand(): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const encodedBaseUrl = encodeStrictArg(baseUrl);
  return `${buildEmbeddedPythonBootstrap()} --verify ${encodedBaseUrl}`;
}

/**
 * Opens the native iOS folder picker inside a-Shell mini so the user can bookmark
 * their shared iCloud Drive sync folder once per device.
 */
export function buildAShellPickFolderCommand(): string {
  return 'pickFolder';
}

export function buildAShellVerifyICloudCommand(folderName: string): string {
  const cleanFolder = sanitizeBookmarkName(folderName) || 'Clipkeep';
  const baseUrl = getGitHubPagesBaseUrl();
  const standaloneFlag = isStandalonePWA() ? '1' : '0';
  return `${buildEmbeddedPythonBootstrap()} --check-sync ${encodeStrictArg(cleanFolder)} ${encodeStrictArg(baseUrl)} ${standaloneFlag}${buildTildeBookmarkArg(cleanFolder)}`;
}

export function buildAShellScanICloudCommand(folderName: string): string {
  const cleanFolder = sanitizeBookmarkName(folderName) || 'Clipkeep';
  const baseUrl = getGitHubPagesBaseUrl();
  const standaloneFlag = isStandalonePWA() ? '1' : '0';
  return `${buildEmbeddedPythonBootstrap()} --scan-sync ${encodeStrictArg(cleanFolder)} ${encodeStrictArg(baseUrl)} ${standaloneFlag}${buildTildeBookmarkArg(cleanFolder)}`;
}

/**
 * Deletes the specified media file (and any .icloud stub) from the linked iCloud Sync folder
 * as well as ~/Documents/Clipkeep_Inbox and ~/Documents if present.
 */
export function buildAShellDeleteTempCopyCommand(
  filename: string,
  mode: 'temp' | 'both' = 'temp',
  icloudFolder?: string | null,
): string {
  const encodedName = encodeStrictArg(filename);
  const baseUrl = getGitHubPagesBaseUrl();
  const standaloneFlag = isStandalonePWA() ? '1' : '0';
  const cleanFolder = sanitizeBookmarkName(icloudFolder || '');
  const folderArgs = cleanFolder
    ? ` ${encodeStrictArg(cleanFolder)}${buildTildeBookmarkArg(cleanFolder)}`
    : '';
  return `${buildEmbeddedPythonBootstrap()} --delete ${encodedName} ${encodeStrictArg(baseUrl)} ${standaloneFlag} ${mode}${folderArgs}`;
}

export function buildAShellShortcutUrl(command: string, shortcutName = SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}

export function buildICloudFilesAppUrl(
  folderName: string,
  folderPath?: string | null,
): string {
  if (folderPath && folderPath.startsWith('/')) {
    const encodedPath = folderPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `shareddocuments://${encodedPath}`;
  }
  const cleanFolder = sanitizeBookmarkName(folderName) || 'Clipkeep';
  return `shareddocuments:///private/var/mobile/Library/Mobile%20Documents/com~apple~CloudDocs/${encodeURIComponent(cleanFolder)}`;
}

export function decodeICloudSyncPayload(raw: string): ICloudSyncManifest | null {
  try {
    const trimmed = raw.trim();
    const b64url = trimmed.startsWith('CLIPKEEP_SYNC:')
      ? trimmed.slice('CLIPKEEP_SYNC:'.length).trim()
      : trimmed;
    if (!b64url) return null;
    const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
    const binary = window.atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonText = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonText) as Partial<ICloudSyncManifest>;
    if (!parsed || typeof parsed.folder !== 'string' || !Array.isArray(parsed.files)) {
      return null;
    }
    return {
      v: typeof parsed.v === 'number' ? parsed.v : 1,
      folder: parsed.folder.normalize('NFC'),
      path: typeof parsed.path === 'string' && parsed.path.startsWith('/') ? parsed.path : undefined,
      ts: typeof parsed.ts === 'number' ? parsed.ts : Date.now(),
      files: parsed.files
        .filter((f): f is string => typeof f === 'string')
        .map((f) => f.normalize('NFC')),
      verified: Boolean(parsed.verified),
    };
  } catch {
    return null;
  }
}
