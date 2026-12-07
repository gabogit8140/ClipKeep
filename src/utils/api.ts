import type {MediaMode, VideoQuality} from '../types/media';

export const SHORTCUT_NAME = 'Clipkeep a-Shell';
export const SHORTCUT_CREATE_URL = 'shortcuts://create-shortcut';
export const HANDOFF_PULL_URL = 'http://127.0.0.1:8787/pull';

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

function escapeForDoubleQuotes(value: string): string {
  return value.replace(/["`$\\]/g, '');
}

export function buildAShellDownloadToVaultCommand(params: {
  url: string;
  mode: MediaMode;
  quality: VideoQuality;
}): string {
  const safeUrl = escapeForDoubleQuotes(params.url.trim());
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  // In Safari, auto-reopen Clipkeep with ?pull=1 once download finishes.
  // In standalone Home Screen PWA, stay in the same PWA storage container (switching back auto-pulls).
  const returnUrl = isStandalonePWA() ? '' : `${baseUrl}?pull=1`;

  // Two clean newline-separated lines with ZERO semicolons and ZERO && so a-Shell mini's
  // ios_system parser never splits on ';' and never opens the target URL in YouTube/Safari!
  const ensureScriptLine = `python3 -c "__import__('urllib.request').request.urlretrieve('${scriptUrl}','clipkeep_grab.py')"`;
  const runLine = returnUrl
    ? `python3 clipkeep_grab.py "${safeUrl}" ${params.mode} ${params.quality} "${returnUrl}"`
    : `python3 clipkeep_grab.py "${safeUrl}" ${params.mode} ${params.quality}`;

  return [ensureScriptLine, runLine].join('\n');
}

export function buildAShellVerifyCommand(): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  return [
    'pip install --no-deps -U yt-dlp',
    `python3 -c "(__import__('urllib.request').request.urlretrieve('${scriptUrl}','clipkeep_grab.py'),__import__('webbrowser').open('${baseUrl}?setupVerified=1&ytdlp='+__import__('urllib.parse').quote(__import__('yt_dlp').version.__version__)))"`,
  ].join('\n');
}

export function buildAShellShortcutUrl(command: string, shortcutName = SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}
