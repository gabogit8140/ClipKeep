import React, {useState} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Play,
  PlusSquare,
  RefreshCw,
  Share,
  Terminal,
  Zap,
} from 'lucide-react';
import type {AShellBridgeStatus} from '../hooks/useAShellBridge';
import {
  ASHELL_BRIDGE_BASE,
  ASHELL_START_BRIDGE_CMD,
  buildAShellSetupCommand,
  buildAShellShortcutUrl,
  getGitHubPagesBaseUrl,
  isOnGitHubPages,
  launchAShellMiniWithCommand,
} from '../utils/api';

interface IOSSetupViewProps {
  bridge: AShellBridgeStatus;
  onGoToFetch: () => void;
}

export const IOSSetupView: React.FC<IOSSetupViewProps> = ({bridge, onGoToFetch}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [launchFeedback, setLaunchFeedback] = useState<string | null>(null);
  const [checkingManual, setCheckingManual] = useState(false);

  const githubPagesBase = getGitHubPagesBaseUrl();
  const onGitHubPages = isOnGitHubPages();
  const oneLineBridgeCmd = buildAShellSetupCommand();
  const shortcutTemplate = `${githubPagesBase}?url=`;

  const {setupRecord, bridgeState, waitingForBridge, checkNow, startWaitingForBridge, resetSetup} =
    bridge;

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleOneTapSetup = async () => {
    startWaitingForBridge();
    const {copied} = await launchAShellMiniWithCommand(oneLineBridgeCmd);
    setLaunchFeedback(
      copied
        ? 'Command copied and opening a-Shell mini. Paste, press Return, then switch back — Clipkeep detects it automatically.'
        : 'Opening a-Shell mini. If clipboard was blocked, expand Manual options below to copy the command.',
    );
  };

  const handleOneTapStartBridge = async () => {
    startWaitingForBridge();
    const {copied} = await launchAShellMiniWithCommand(ASHELL_START_BRIDGE_CMD);
    setLaunchFeedback(
      copied
        ? 'Start command copied and opening a-Shell mini. Paste, press Return, then switch back.'
        : 'Opening a-Shell mini — run "python3 clipkeep_bridge.py" and switch back.',
    );
  };

  const handleManualCheck = async () => {
    setCheckingManual(true);
    const ok = await checkNow();
    setCheckingManual(false);
    if (ok) {
      setLaunchFeedback(null);
    } else {
      setLaunchFeedback(
        `No response on ${ASHELL_BRIDGE_BASE} yet. Make sure "python3 clipkeep_bridge.py" is running in a-Shell mini.`,
      );
    }
  };

  const verifiedDateLabel = setupRecord
    ? new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'}).format(
        new Date(setupRecord.verifiedAt),
      )
    : null;

  return (
    <div className="space-y-6">
      {/* Primary a-Shell mini Integration Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Terminal className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 sm:text-xl">
              Run yt-dlp locally with a-Shell mini
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Clipkeep runs purely from GitHub Pages and uses your iPhone or iPad&apos;s{' '}
              <strong>a-Shell mini</strong> app to run{' '}
              <code className="font-mono text-xs text-slate-900">yt-dlp</code> locally — no external
              servers, no cloud accounts, and no environment variables.
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Option 1: One-Button Automated Live Bridge Setup */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 lg:col-span-7">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Option 1 — One-Tap a-Shell mini Bridge (full in-app experience)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Installs Clipkeep&apos;s private local bridge from this GitHub Pages URL so Clipkeep
                can inspect formats, show direct video/audio URLs, save to Offline Vault, and export
                to iOS Files.
              </p>
            </div>

            {setupRecord ? (
              /* Permanent Verified State ("once and for all") */
              <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/75 p-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-bold text-emerald-950">
                      Setup complete — a-Shell mini is configured
                    </p>
                    <p className="mt-1 font-mono text-xs text-emerald-900/80">
                      yt-dlp {setupRecord.ytdlpVersion}
                      {setupRecord.ffmpegAvailable ? ' · ffmpeg ready' : ''}
                      {verifiedDateLabel ? ` · Verified ${verifiedDateLabel}` : ''}
                    </p>
                  </div>
                </div>

                {bridgeState === 'connected' ? (
                  <div className="flex flex-col gap-3 border-t border-emerald-200/80 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs font-medium text-emerald-900">
                      Local bridge is active right now — you&apos;re all set to fetch media.
                    </p>
                    <button
                      type="button"
                      onClick={onGoToFetch}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap"
                    >
                      <span>Go to Fetch</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 border-t border-emerald-200/80 pt-3.5">
                    <p className="text-xs leading-relaxed text-emerald-900">
                      {bridgeState === 'checking'
                        ? 'Checking if a-Shell mini is currently running...'
                        : 'One-time setup is done. Tap once whenever you reopen Clipkeep to wake the bridge in a-Shell mini.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOneTapStartBridge()}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:flex-initial"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>Start Bridge in a-Shell mini</span>
                      </button>
                      <button
                        type="button"
                        disabled={checkingManual || bridgeState === 'checking'}
                        onClick={() => void handleManualCheck()}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 text-xs font-medium text-emerald-950 transition-colors hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap"
                      >
                        {checkingManual || bridgeState === 'checking' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Check Bridge</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* First-Time One-Button Automated Setup */
              <div className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
                <button
                  type="button"
                  onClick={() => void handleOneTapSetup()}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 active:scale-[0.99]"
                >
                  <Terminal className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Set Up &amp; Open a-Shell mini</span>
                </button>

                <p className="text-xs leading-relaxed text-slate-600">
                  One tap copies the setup command for your GitHub Pages URL and opens{' '}
                  <strong>a-Shell mini</strong>. Tap <strong>Paste</strong>, press{' '}
                  <strong>Return</strong>, and switch back here — Clipkeep automatically confirms
                  when setup is complete.
                </p>

                {!onGitHubPages && (
                  <p className="text-[11px] text-slate-500">
                    When opened from your live GitHub Pages URL, the button automatically targets
                    your deployed site with zero configuration.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="flex items-center gap-1.5 text-xs text-slate-600">
                    {waitingForBridge || bridgeState === 'checking' ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-blue-700"
                          aria-hidden="true"
                        />
                        <span>Waiting for a-Shell mini bridge...</span>
                      </>
                    ) : (
                      <span>Not verified yet on this device</span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={checkingManual}
                    onClick={() => void handleManualCheck()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingManual ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Check Now</span>
                  </button>
                </div>
              </div>
            )}

            {launchFeedback && bridgeState !== 'connected' && (
              <p role="status" className="text-xs leading-relaxed font-medium text-blue-900">
                {launchFeedback}
              </p>
            )}

            {/* Collapsible Manual / Advanced / Reinstall Options */}
            <details className="group rounded-xl border border-slate-200 bg-white">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-4 text-xs font-medium text-slate-700 select-none">
                <span>
                  {setupRecord
                    ? 'Update yt-dlp, view manual command, or reset setup'
                    : 'Manual command, Shortcut install, or download script'}
                </span>
                <ChevronDown
                  className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>

              <div className="space-y-3 border-t border-slate-100 p-4">
                <p className="break-all rounded-lg bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 select-all">
                  {oneLineBridgeCmd}
                </p>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText('setup-cmd', oneLineBridgeCmd)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copiedId === 'setup-cmd' ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span>Copied Command</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        <span>Copy Command</span>
                      </>
                    )}
                  </button>

                  <a
                    href={buildAShellShortcutUrl(oneLineBridgeCmd)}
                    onClick={() => startWaitingForBridge()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Zap className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <span>Run via Clipkeep Shortcut</span>
                  </a>

                  <a
                    href="./clipkeep_bridge.py"
                    download="clipkeep_bridge.py"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    <span>Download Script</span>
                  </a>
                </div>

                {setupRecord && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleOneTapSetup()}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Re-run setup &amp; update yt-dlp
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetSetup();
                        setLaunchFeedback(null);
                      }}
                      className="text-xs font-medium text-slate-500 hover:text-red-700 hover:underline"
                    >
                      Reset verified status
                    </button>
                  </div>
                )}
              </div>
            </details>
          </div>

          {/* Option 2: Optional Apple Shortcuts Alternative (no bridge running) */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 lg:col-span-5">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Option 2 — Apple Shortcut (optional, no bridge needed)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Prefer not to start the Option 1 bridge each time? Create this 1-action Apple
                Shortcut once. When you paste a link on <strong>Fetch</strong> and tap{' '}
                <strong>Run in a-Shell mini Shortcut</strong>, Clipkeep hands the{' '}
                <code className="font-mono text-slate-800">yt-dlp</code> download command straight
                to a-Shell mini without opening a local server.
              </p>
            </div>

            {!setupRecord && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                <span>
                  Needs <code className="font-mono text-slate-900">yt-dlp</code> installed once in
                  a-Shell mini.
                </span>
                <button
                  type="button"
                  onClick={() => void launchAShellMiniWithCommand('pip install --no-deps -U yt-dlp')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  Install yt-dlp
                </button>
              </div>
            )}

            <ol className="space-y-2.5 text-xs leading-relaxed text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
                  1
                </span>
                <span>
                  Tap <strong>New Shortcut</strong> below to open Apple <strong>Shortcuts</strong>,
                  then rename the shortcut to exactly{' '}
                  <code className="font-mono font-semibold text-slate-900">Clipkeep a-Shell</code>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
                  2
                </span>
                <span>
                  Tap <strong>Add Action</strong>, search for <strong>a-Shell mini</strong>, and
                  pick <strong>Execute Command</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
                  3
                </span>
                <span>
                  Tap the empty <strong>Command</strong> box in that action and select{' '}
                  <strong>Shortcut Input</strong> from the bar above your keyboard.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
                  4
                </span>
                <span>
                  Done. Downloads save directly into{' '}
                  <strong>Files → On My iPhone → a-Shell mini</strong> (ready to play, move to
                  iCloud Drive, or import into <strong>Offline Vault</strong>).
                </span>
              </li>
            </ol>

            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href="shortcuts://create-shortcut"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Shortcut</span>
              </a>

              <button
                type="button"
                onClick={() => void copyText('shortcut-name', 'Clipkeep a-Shell')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedId === 'shortcut-name' ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <span>Copied Name</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    <span>Copy Name</span>
                  </>
                )}
              </button>

              <a
                href={buildAShellShortcutUrl('yt-dlp --version')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Test Shortcut</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Home Screen Install & Share Sheet Shortcut */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-4">
            <div className="shrink-0">
              <img
                src="./apple-touch-icon.png"
                alt="Clipkeep iOS Home Screen icon"
                className="h-14 w-14 rounded-[14px] shadow-sm ring-1 ring-slate-900/10"
              />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Install Clipkeep on iOS
              </h2>
              <p className="text-xs text-slate-500">
                Full-screen standalone PWA with persistent offline storage
              </p>
            </div>
          </div>

          <ol className="mt-5 space-y-4 text-sm text-slate-700">
            <li className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs font-semibold text-slate-900">
                1
              </span>
              <p className="pt-0.5 leading-relaxed">
                Open your Clipkeep GitHub Pages URL in <strong>Safari</strong> on iPhone or iPad.
              </p>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs font-semibold text-slate-900">
                2
              </span>
              <p className="pt-0.5 leading-relaxed">
                Tap the <Share className="mx-0.5 inline h-4 w-4 text-blue-700" aria-hidden="true" />{' '}
                <strong>Share</strong> icon in Safari&apos;s toolbar, scroll down, and tap{' '}
                <PlusSquare className="mx-0.5 inline h-4 w-4 text-blue-700" aria-hidden="true" />{' '}
                <strong>Add to Home Screen</strong>.
              </p>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs font-semibold text-slate-900">
                3
              </span>
              <p className="pt-0.5 leading-relaxed">
                Launch <strong>Clipkeep</strong> from your Home Screen. Saved videos and audio in{' '}
                <strong>Offline Vault</strong> play even in Airplane Mode, and tapping{' '}
                <strong>Save to Files</strong> lets you store copies in iCloud Drive or any
                connected drive in the iOS Files app.
              </p>
            </li>
          </ol>
        </section>

        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-900">
              <Zap className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Send Links from Safari Share Sheet
              </h2>
              <p className="text-xs text-slate-500">
                Auto-load any shared video or audio link into Clipkeep
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Clipkeep automatically inspects links passed via{' '}
            <code className="font-mono text-xs text-slate-900">?url=</code> (or receives direct
            stream URLs via <code className="font-mono text-xs text-slate-900">?directUrl=</code>):
          </p>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">GitHub Pages Share URL Prefix</p>
            <p className="mt-1 break-all font-mono text-xs text-slate-900 select-all">
              {shortcutTemplate}
            </p>
            <button
              type="button"
              onClick={() => void copyText('share-prefix', shortcutTemplate)}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              {copiedId === 'share-prefix' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>Copied URL Prefix</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  <span>Copy URL Prefix</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
