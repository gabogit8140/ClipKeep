import React, {useState} from 'react';
import {Download, PlusSquare, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-400 bg-white px-3.5 py-2 text-sm font-semibold text-slate-950 shadow-2xs transition-colors hover:border-slate-500 hover:bg-slate-100 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        <Smartphone className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
        <span>{isIOS ? 'Install on iOS' : 'Add to Home'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl border border-slate-300 bg-white p-6 shadow-2xl sm:rounded-2xl pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-400 sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="ios-install-title" className="font-display text-lg font-bold text-slate-950">
                  Install Clipkeep on iPhone or iPad
                </h2>
                <p className="mt-1 text-sm text-slate-700">
                  Run full-screen with persistent offline storage and Home Screen access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close installation guide"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-slate-800 transition-colors hover:bg-slate-200 hover:text-slate-950"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ol className="mt-5 space-y-4 text-sm text-slate-800">
              <li className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
                  1
                </span>
                <p className="pt-0.5 leading-relaxed">
                  Open this page in <strong>Safari</strong> on your iPhone or iPad.
                </p>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
                  2
                </span>
                <p className="pt-0.5 leading-relaxed">
                  Tap the <Share className="mx-0.5 inline h-4 w-4 text-blue-700" aria-hidden="true" />{' '}
                  <strong>Share</strong> button in Safari&apos;s bottom toolbar.
                </p>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 font-mono text-xs font-bold text-slate-950">
                  3
                </span>
                <p className="pt-0.5 leading-relaxed">
                  Scroll down and tap{' '}
                  <PlusSquare className="mx-0.5 inline h-4 w-4 text-blue-700" aria-hidden="true" />{' '}
                  <strong>Add to Home Screen</strong>, then confirm <strong>Add</strong>.
                </p>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-6 flex min-h-[44px] w-full items-center justify-center rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
