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

function escapeForSingleQuotes(value: string): string {
  return value.replace(/'/g, '%27');
}

export function buildAShellDownloadToVaultCommand(params: {
  url: string;
  mode: MediaMode;
  quality: VideoQuality;
}): string {
  const safeUrl = escapeForSingleQuotes(params.url.trim());
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  // In Safari, auto-reopen Clipkeep with ?pull=1 once download finishes.
  // In standalone Home Screen PWA, keep user in the same PWA storage container (switching back auto-pulls).
  const returnUrl = isStandalonePWA() ? '' : `${baseUrl}?pull=1`;

  return `python3 -c "import os,urllib.request,runpy,sys; os.path.exists('clipkeep_grab.py') or urllib.request.urlretrieve('${scriptUrl}','clipkeep_grab.py'); sys.argv=['clipkeep_grab.py','${safeUrl}','${params.mode}','${params.quality}','${returnUrl}']; runpy.run_path('clipkeep_grab.py',run_name='__main__')"`;
}

export function buildAShellVerifyCommand(): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  return [
    'pip install --no-deps -U yt-dlp',
    `python3 -c "import urllib.request,yt_dlp,urllib.parse,webbrowser; urllib.request.urlretrieve('${scriptUrl}','clipkeep_grab.py'); webbrowser.open('${baseUrl}?setupVerified=1&ytdlp='+urllib.parse.quote(yt_dlp.version.__version__))"`,
  ].join('\n');
}

export function buildAShellShortcutUrl(command: string, shortcutName = SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}
