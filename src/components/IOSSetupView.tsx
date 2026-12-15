import React, {useState} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Copy,
  FolderOpen,
  Play,
  PlusSquare,
  RefreshCw,
  Share,
  Zap,
} from 'lucide-react';
import type {ICloudSyncState} from '../hooks/useICloudSync';
import type {ShortcutSetupState} from '../hooks/useShortcutSetup';
import {
  SHORTCUT_CREATE_URL,
  SHORTCUT_NAME,
  buildAShellPickFolderCommand,
  buildAShellScanICloudCommand,
  buildAShellShortcutUrl,
  buildAShellVerifyCommand,
  buildAShellVerifyICloudCommand,
  getGitHubPagesBaseUrl,
  sanitizeBookmarkName,
} from '../utils/api';
import {copyToClipboard} from '../utils/format';

interface IOSSetupViewProps {
  shortcutSetup: ShortcutSetupState;
  icloudSync: ICloudSyncState;
  onStartICloudScan: () => void;
  onApplyClipboardSync: () => Promise<void>;
  onGoToVault: () => void;
}

export const IOSSetupView: React.FC<IOSSetupViewProps> = ({
  shortcutSetup,
  icloudSync,
  onStartICloudScan,
  onApplyClipboardSync,
  onGoToVault,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const githubPagesBase = getGitHubPagesBaseUrl();
  const verifyShortcutUrl = buildAShellShortcutUrl(buildAShellVerifyCommand());
  const pickFolderUrl = buildAShellShortcutUrl(buildAShellPickFolderCommand());
  const cleanFolderName = sanitizeBookmarkName(icloudSync.config.folderName) || 'Clipkeep';
  const verifyICloudUrl = buildAShellShortcutUrl(buildAShellVerifyICloudCommand(cleanFolderName));
  const scanICloudUrl = buildAShellShortcutUrl(buildAShellScanICloudCommand(cleanFolderName));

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
      <div className="space-y-4 rounded-xl border border-slate-300 bg-slate-100/90 p-4 sm:p-5 lg:col-span-7">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-950">
            Step 1 — Create the 1-action Apple Shortcut (15 seconds)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-700">
            Do this once on your iPhone or iPad so Clipkeep can trigger{' '}
            <code className="font-mono font-semibold text-slate-950">yt-dlp</code> on demand.
          </p>
        </div>

        <ol className="space-y-2.5 text-xs leading-relaxed text-slate-800">
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white font-mono text-[11px] font-bold text-slate-950">
              1
            </span>
            <span>
              Tap <strong>New Shortcut</strong> below to open Apple <strong>Shortcuts</strong>, then
              rename it to exactly{' '}
              <code className="font-mono font-bold text-slate-950">{SHORTCUT_NAME}</code>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white font-mono text-[11px] font-bold text-slate-950">
              2
            </span>
            <span>
              Tap <strong>Add Action</strong>, search for <strong>a-Shell mini</strong>, and choose{' '}
              <strong>Execute Command</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white font-mono text-[11px] font-bold text-slate-950">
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
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Shortcut</span>
          </a>

          <button
            type="button"
            onClick={() => void copyText('shortcut-name', SHORTCUT_NAME)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-400 bg-white px-4 text-xs font-semibold text-slate-950 shadow-2xs transition-colors hover:bg-slate-100 whitespace-nowrap"
          >
            {copiedId === 'shortcut-name' ? (
              <>
                <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>Copied Name</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <span>Copy Name</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Step 2: One-Tap Install yt-dlp & Permanent Verification */}
      <div className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-300 bg-slate-100/90 p-4 sm:p-5 lg:col-span-5">
        <div className="space-y-2">
          <h2 className="font-display text-sm font-bold text-slate-950">
            Step 2 — Install yt-dlp &amp; verify once
          </h2>
          <p className="text-xs leading-relaxed text-slate-700">
            Tap the button below after creating the shortcut. It installs{' '}
            <code className="font-mono font-semibold text-slate-950">yt-dlp</code> inside{' '}
            <strong>a-Shell mini</strong>, opens Clipkeep right back up to confirm setup is OK once
            and for all, and exits immediately.
          </p>
        </div>

        <div className="space-y-2.5">
          <a
            href={verifyShortcutUrl}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 active:scale-[0.99]"
          >
            <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
            <span>Install yt-dlp &amp; Verify Shortcut</span>
          </a>
          <p className="text-xs leading-relaxed text-slate-600">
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
      <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-100 text-blue-800">
            <Zap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-950 sm:text-xl">
              Connect a-Shell mini with Apple Shortcuts
            </h1>
            <p className="mt-1 text-sm text-slate-700">
              Runs <code className="font-mono text-xs font-semibold text-slate-950">yt-dlp</code> on
              demand for a few seconds when you tap <strong>Download to Vault</strong>, then exits
              immediately — no background process, no server, and no environment variables.
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {setupRecord ? (
            <>
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-800"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-display text-sm font-bold text-emerald-950">
                        Setup complete — {SHORTCUT_NAME} is verified
                      </p>
                      <p className="mt-1 font-mono text-xs font-medium text-emerald-900">
                        yt-dlp {setupRecord.ytdlpVersion}
                        {verifiedDateLabel ? ` · Verified ${verifiedDateLabel}` : ''} · Zero
                        background processes
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoToVault}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-900 whitespace-nowrap"
                  >
                    <span>Open Vault</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <details className="group rounded-xl border border-slate-300 bg-white">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-4 text-xs font-semibold text-slate-900 select-none hover:bg-slate-50">
                  <span>Update yt-dlp, view setup steps, or reset verified status</span>
                  <ChevronDown
                    className="h-4 w-4 text-slate-600 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="space-y-4 border-t border-slate-200 p-4">
                  {shortcutStepsContent}
                  <div className="flex justify-end border-t border-slate-200 pt-3">
                    <button
                      type="button"
                      onClick={resetSetup}
                      className="text-xs font-semibold text-slate-700 hover:text-red-700 hover:underline"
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

      {/* iCloud Drive Sync & Home Screen Install */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Interactive iCloud Drive Sync Setup */}
        <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-xs sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-100 text-blue-800">
              <Cloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">
                iCloud Drive Sync (iPhone &amp; iPad)
              </h2>
              <p className="text-xs font-medium text-slate-600">
                Save downloads straight to a shared iCloud folder &amp; keep both devices in sync
              </p>
            </div>
          </div>

          {icloudSync.config.enabled ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-800"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-bold text-emerald-950">
                      Linked to iCloud Drive → {icloudSync.config.folderName}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-emerald-950">
                      New downloads save directly into this iCloud folder by default. Deleting a
                      video removes it from both your Vault and iCloud Drive, and tapping{' '}
                      <strong>Sync iCloud</strong> removes files deleted on your other device.
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap gap-2">
                  <a
                    href={scanICloudUrl}
                    onClick={onStartICloudScan}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-900 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sync iCloud Now</span>
                  </a>
                  {icloudSync.config.awaitingClipboardApply && (
                    <button
                      type="button"
                      onClick={() => void onApplyClipboardSync()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Apply iCloud Sync</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-700">
                <span>Link the same iCloud folder on both your iPhone and iPad.</span>
                <button
                  type="button"
                  onClick={icloudSync.disableSync}
                  className="font-semibold text-slate-800 hover:text-red-700 hover:underline"
                >
                  Change or unlink folder
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <ol className="space-y-3.5 text-xs leading-relaxed text-slate-800">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-slate-100 font-mono text-[11px] font-bold text-slate-950">
                    1
                  </span>
                  <div className="space-y-2">
                    <p className="pt-0.5">
                      Tap <strong>Link iCloud Folder</strong> below. In the iOS picker, go to{' '}
                      <strong>iCloud Drive</strong>, select (or create) your shared sync folder
                      (e.g. <code className="font-mono font-bold text-slate-950">Clipkeep</code>
                      ), and tap <strong>Open</strong>.
                    </p>
                    <a
                      href={pickFolderUrl}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      <FolderOpen className="h-4 w-4" aria-hidden="true" />
                      <span>Link iCloud Folder</span>
                    </a>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-slate-100 font-mono text-[11px] font-bold text-slate-950">
                    2
                  </span>
                  <div className="w-full space-y-2.5">
                    <p className="pt-0.5">
                      Confirm the exact name of that iCloud folder (avoid spaces if possible), then
                      tap <strong>Verify &amp; Enable iCloud Sync</strong>:
                    </p>
                    <div>
                      <label htmlFor="icloud-folder-name" className="sr-only">
                        iCloud Drive folder name
                      </label>
                      <input
                        id="icloud-folder-name"
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={icloudSync.config.folderName}
                        onChange={(e) => icloudSync.setFolderName(e.target.value)}
                        placeholder="Clipkeep"
                        className="min-h-[44px] w-full rounded-xl border border-slate-400 bg-white px-3.5 font-mono text-sm font-semibold text-slate-950 shadow-2xs focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={verifyICloudUrl}
                        onClick={onStartICloudScan}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Cloud className="h-4 w-4" aria-hidden="true" />
                        <span>Verify &amp; Enable iCloud Sync</span>
                      </a>
                      {icloudSync.config.awaitingClipboardApply && (
                        <button
                          type="button"
                          onClick={() => void onApplyClipboardSync()}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-400 bg-blue-100 px-4 text-xs font-bold text-blue-950 transition-colors hover:bg-blue-200 whitespace-nowrap"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>Apply Sync Result</span>
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              </ol>

              <p className="text-xs leading-relaxed text-slate-600">
                Do these 2 quick taps once on your iPhone and once on your iPad using the same
                iCloud Drive folder.
              </p>
            </div>
          )}
        </section>

        {/* Home Screen Install */}
        <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-xs sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-4">
            <div className="shrink-0">
              <img
                src="./apple-touch-icon.png"
                alt="Clipkeep iOS Home Screen icon"
                className="h-14 w-14 rounded-[14px] shadow-sm ring-1 ring-slate-900/15"
              />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">
                Install Clipkeep on iOS
              </h2>
              <p className="text-xs font-medium text-slate-600">
                Full-screen standalone PWA with persistent offline storage
              </p>
            </div>
          </div>

          <ol className="mt-5 space-y-4 text-sm text-slate-800">
            <li className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
                1
              </span>
              <p className="pt-0.5 leading-relaxed">
                Open{' '}
                <code className="font-mono text-xs font-semibold text-slate-950">
                  {githubPagesBase}
                </code>{' '}
                in <strong>Safari</strong> on iPhone or iPad.
              </p>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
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
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
                3
              </span>
              <p className="pt-0.5 leading-relaxed">
                Launch <strong>Clipkeep</strong> from your Home Screen. Tap{' '}
                <strong>Download to Vault</strong> on any link and your video or audio lands
                straight in your iCloud sync folder and offline <strong>Vault</strong>, ready for
                Airplane Mode playback.
              </p>
            </li>
          </ol>

          <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs leading-relaxed text-blue-950">
            <p className="font-bold text-blue-950">
              Auto-return after a-Shell mini finishes
            </p>
            <p className="mt-1">
              When you use Clipkeep in <strong>Safari</strong> (for example as a pinned tab),
              <strong> a-Shell mini</strong> automatically jumps straight back to Clipkeep after
              every download, sync, or delete. When launched from a <strong>Home Screen icon</strong>
              , iOS routes web links to Safari instead of the Home Screen app, so you switch back to
              Clipkeep manually.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};
