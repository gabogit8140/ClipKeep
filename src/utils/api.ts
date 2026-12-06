export const ASHELL_BRIDGE_BASE = 'http://127.0.0.1:8787';
export const ASHELL_MINI_APP_URL = 'ashellmini://';
export const ASHELL_START_BRIDGE_CMD = 'python3 clipkeep_bridge.py';

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${ASHELL_BRIDGE_BASE}${normalizedPath}`;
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

export function getGitHubPagesBaseUrl(): string {
  if (typeof window !== 'undefined' && isOnGitHubPages()) {
    const dir = window.location.pathname.endsWith('/')
      ? window.location.pathname
      : window.location.pathname.replace(/[^/]*$/, '');
    return `${window.location.origin}${dir}`;
  }
  return 'https://gabogit8140.github.io/ClipKeep/';
}

export function buildAShellSetupCommand(): string {
  const bridgeUrl = `${getGitHubPagesBaseUrl()}clipkeep_bridge.py`;
  return `python3 -c "(__import__('urllib.request').request.urlretrieve('${bridgeUrl}','clipkeep_bridge.py'),__import__('runpy').run_path('clipkeep_bridge.py',run_name='__main__'))"`;
}

export function buildAShellCommand(params: {
  url: string;
  mode: 'video' | 'audio';
  audioFormat: 'm4a' | 'mp3';
  directUrlOnly?: boolean;
}): string {
  const safeUrl = params.url.replace(/'/g, "'\\''");
  if (params.directUrlOnly) {
    if (params.mode === 'audio') {
      return `yt-dlp -g --no-playlist -f "bestaudio[ext=m4a]/bestaudio/best" '${safeUrl}'`;
    }
    return `yt-dlp -g --no-playlist -f "best[ext=mp4]/best" '${safeUrl}'`;
  }
  if (params.mode === 'audio') {
    return `yt-dlp --no-playlist -x --audio-format ${params.audioFormat} -o "~/Documents/%(title)s.%(ext)s" '${safeUrl}'`;
  }
  return `yt-dlp --no-playlist -f "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best" --merge-output-format mp4 -o "~/Documents/%(title)s.%(ext)s" '${safeUrl}'`;
}

export function buildAShellShortcutUrl(command: string, shortcutName = 'Clipkeep a-Shell'): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${encodeURIComponent(command)}`;
}

export async function launchAShellMiniWithCommand(command: string): Promise<{copied: boolean}> {
  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(command);
      copied = true;
    }
  } catch {
    copied = false;
  }

  if (typeof window !== 'undefined') {
    window.location.href = ASHELL_MINI_APP_URL;
  }
  return {copied};
}
