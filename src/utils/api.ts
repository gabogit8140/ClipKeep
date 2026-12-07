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

export function buildAShellDownloadToVaultCommand(params: {
  url: string;
  mode: MediaMode;
  quality: VideoQuality;
}): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  const encodedTargetUrl = encodeURIComponent(params.url.trim());
  // In Safari, auto-reopen Clipkeep with ?pull=1 once download finishes.
  // In standalone Home Screen PWA, stay in the same PWA storage container (switching back auto-pulls).
  const encodedReturnUrl = isStandalonePWA() ? '' : encodeURIComponent(`${baseUrl}?pull=1`);

  // Single command with ZERO newlines, ZERO semicolons, ZERO &&, and percent-encoded URLs
  // so a-Shell mini's Execute Command runs everything in one Python process and never triggers YouTube/Safari.
  const bootstrap = `python3 -c "exec(__import__('urllib.request').request.urlopen('${scriptUrl}',timeout=20).read(),{'__name__':'__main__'})"`;
  return encodedReturnUrl
    ? `${bootstrap} ${encodedTargetUrl} ${params.mode} ${params.quality} ${encodedReturnUrl}`
    : `${bootstrap} ${encodedTargetUrl} ${params.mode} ${params.quality}`;
}

export function buildAShellVerifyCommand(): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  const encodedBaseUrl = encodeURIComponent(baseUrl);
  const bootstrap = `python3 -c "exec(__import__('urllib.request').request.urlopen('${scriptUrl}',timeout=20).read(),{'__name__':'__main__'})"`;
  return `${bootstrap} --verify ${encodedBaseUrl}`;
}

export function buildAShellShortcutUrl(command: string, shortcutName = SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}
