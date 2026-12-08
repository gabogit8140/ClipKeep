import type {MediaMode, VideoQuality} from '../types/media';

export const SHORTCUT_NAME = 'Clipkeep a-Shell';
export const SHORTCUT_CREATE_URL = 'shortcuts://create-shortcut';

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

export function buildAShellDownloadToVaultCommand(params: {
  url: string;
  mode: MediaMode;
  quality: VideoQuality;
}): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  const encodedTargetUrl = encodeStrictArg(params.url.trim());
  // In Safari, auto-reopen Clipkeep with ?ready=1&... once download finishes.
  // In standalone Home Screen PWA, stay in the same PWA storage container.
  const encodedReturnBaseUrl = isStandalonePWA() ? '' : encodeStrictArg(baseUrl);

  // Single command with ZERO newlines, ZERO semicolons, ZERO &&, and ZERO '?' in scriptUrl
  // so a-Shell mini's Execute Command runs everything cleanly in one Python process.
  const bootstrap = `python3 -c "(print('Fetching Clipkeep...',flush=True),exec(__import__('urllib.request').request.urlopen('${scriptUrl}',timeout=20).read(),{'__name__':'__main__'}))"`;
  return encodedReturnBaseUrl
    ? `${bootstrap} ${encodedTargetUrl} ${params.mode} ${params.quality} ${encodedReturnBaseUrl}`
    : `${bootstrap} ${encodedTargetUrl} ${params.mode} ${params.quality}`;
}

export function buildAShellVerifyCommand(): string {
  const baseUrl = getGitHubPagesBaseUrl();
  const scriptUrl = `${baseUrl}clipkeep_grab.py`;
  const encodedBaseUrl = encodeStrictArg(baseUrl);
  const bootstrap = `python3 -c "(print('Fetching Clipkeep...',flush=True),exec(__import__('urllib.request').request.urlopen('${scriptUrl}',timeout=20).read(),{'__name__':'__main__'}))"`;
  return `${bootstrap} --verify ${encodedBaseUrl}`;
}

/**
 * Offline, single-command cleanup that deletes ONLY the specified temporary file
 * inside ~/Documents/Clipkeep_Inbox so only the single copy in Clipkeep Vault remains.
 */
export function buildAShellDeleteTempCopyCommand(filename: string): string {
  const encodedName = encodeStrictArg(filename);
  const baseUrl = getGitHubPagesBaseUrl();
  const returnStep = isStandalonePWA()
    ? ''
    : `,__import__('webbrowser').open('${baseUrl}?cleaned=1')`;
  return `python3 -c "(__import__('pathlib').Path.home().joinpath('Documents','Clipkeep_Inbox',__import__('os').path.basename(__import__('urllib.parse').parse.unquote('${encodedName}'))).unlink(missing_ok=True),print('Removed temporary copy from a-Shell. Only Vault copy remains.')${returnStep})"`;
}

export function buildAShellShortcutUrl(command: string, shortcutName = SHORTCUT_NAME): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}
