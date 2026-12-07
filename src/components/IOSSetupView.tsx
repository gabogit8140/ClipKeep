import React, {useState} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Play,
  PlusSquare,
  Share,
  Zap,
} from 'lucide-react';
import type {ShortcutSetupState} from '../hooks/useShortcutSetup';
import {
  SHORTCUT_CREATE_URL,
  SHORTCUT_NAME,
  buildAShellShortcutUrl,
  buildAShellVerifyCommand,
  getGitHubPagesBaseUrl,
} from '../utils/api';
import {copyToClipboard} from '../utils/format';

interface IOSSetupViewProps {
  shortcutSetup: ShortcutSetupState;
  onGoToVault: () => void;
}

export const IOSSetupView: React.FC<IOSSetupViewProps> = ({shortcutSetup, onGoToVault}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const githubPagesBase = getGitHubPagesBaseUrl();
  const shortcutTemplate = `${githubPagesBase}?url=`;
  const verifyShortcutUrl = buildAShellShortcutUrl(buildAShellVerifyCommand());
  const {setupRecord, resetSetup} = shortcutSetup;

  const copyText = async (id: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    }
  };

  const verifiedDateLabel = setupRecord
    ? new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'}).format(
        new Date(setupRecord.verifiedAt),
      )
    : null;

  const shortcutStepsContent = (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Step 1: Create the 1-Action Apple Shortcut */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 lg:col-span-7">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900">
            Step 1 — Create the 1-action Apple Shortcut (15 seconds)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Do this once on your iPhone or iPad so Clipkeep can trigger{' '}
            <code className="font-mono text-slate-800">yt-dlp</code> on demand.
          </p>
        </div>

        <ol className="space-y-2.5 text-xs leading-relaxed text-slate-700">
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
              1
            </span>
            <span>
              Tap <strong>New Shortcut</strong> below to open Apple <strong>Shortcuts</strong>, then
              rename it to exactly{' '}
              <code className="font-mono font-semibold text-slate-900">{SHORTCUT_NAME}</code>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
              2
            </span>
            <span>
              Tap <strong>Add Action</strong>, search for <strong>a-Shell mini</strong>, and choose{' '}
              <strong>Execute Command</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white font-mono text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200">
              3
            </span>
            <span>
              Tap the empty <strong>Command</strong> field in that action and pick{' '}
              <strong>Shortcut Input</strong> from the bar above your keyboard.
            </span>
          </li>
        </ol>

        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href={SHORTCUT_CREATE_URL}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Shortcut</span>
          </a>

          <button
            type="button"
            onClick={() => void copyText('shortcut-name', SHORTCUT_NAME)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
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
        </div>
      </div>

      {/* Step 2: One-Tap Install yt-dlp & Permanent Verification */}
      <div className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 lg:col-span-5">
        <div className="space-y-2">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Step 2 — Install yt-dlp &amp; verify once
          </h2>
          <p className="text-xs leading-relaxed text-slate-600">
            Tap the button below after creating the shortcut. It installs{' '}
            <code className="font-mono text-slate-800">yt-dlp</code> inside{' '}
            <strong>a-Shell mini</strong>, opens Clipkeep right back up to confirm setup is OK once
            and for all, and exits immediately.
          </p>
        </div>

        <div className="space-y-2.5">
          <a
            href={verifyShortcutUrl}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 active:scale-[0.99]"
          >
            <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
            <span>Install yt-dlp &amp; Verify Shortcut</span>
          </a>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Allow Apple Shortcuts when prompted the first time. Nothing stays running in the
            background afterward.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Main Shortcut Setup Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Zap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 sm:text-xl">
              Connect a-Shell mini with Apple Shortcuts
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Runs <code className="font-mono text-xs text-slate-900">yt-dlp</code> on demand for a
              few seconds when you tap <strong>Download to Vault</strong>, then exits immediately —
              no background process, no server, and no environment variables.
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {setupRecord ? (
            <>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-display text-sm font-bold text-emerald-950">
                        Setup complete — {SHORTCUT_NAME} is verified
                      </p>
                      <p className="mt-1 font-mono text-xs text-emerald-900/80">
                        yt-dlp {setupRecord.ytdlpVersion}
                        {verifiedDateLabel ? ` · Verified ${verifiedDateLabel}` : ''} · Zero
                        background processes
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoToVault}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap"
                  >
                    <span>Open Vault</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-4 text-xs font-medium text-slate-700 select-none">
                  <span>Update yt-dlp, view setup steps, or reset verified status</span>
                  <ChevronDown
                    className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="space-y-4 border-t border-slate-100 p-4">
                  {shortcutStepsContent}
                  <div className="flex justify-end border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={resetSetup}
                      className="text-xs font-medium text-slate-500 hover:text-red-700 hover:underline"
                    >
                      Reset verified status
                    </button>
                  </div>
                </div>
              </details>
            </>
          ) : (
            shortcutStepsContent
          )}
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
                Open <code className="font-mono text-xs text-slate-900">{githubPagesBase}</code> in{' '}
                <strong>Safari</strong> on iPhone or iPad.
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
                Launch <strong>Clipkeep</strong> from your Home Screen. Tap{' '}
                <strong>Download to Vault</strong> on any link and your video or audio lands
                straight in your offline <strong>Vault</strong>, ready for Airplane Mode playback or
                export to iCloud Drive.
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
                Open any shared video or audio link directly in Clipkeep
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Clipkeep automatically pre-fills any video or audio link passed via{' '}
            <code className="font-mono text-xs text-slate-900">?url=</code> so you can tap{' '}
            <strong>Download to Vault</strong> right away:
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
