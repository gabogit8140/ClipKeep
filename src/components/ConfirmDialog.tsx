import React from 'react';
import {AlertTriangle} from 'lucide-react';

interface ConfirmDialogLinkAction {
  label: string;
  href: string;
  onClick: () => void;
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  primaryLinkAction?: ConfirmDialogLinkAction;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  destructive = true,
  busy = false,
  primaryLinkAction,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-t-3xl border border-slate-300 bg-white p-6 shadow-2xl sm:rounded-2xl pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-400 sm:hidden" />
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              destructive
                ? 'border-red-300 bg-red-100 text-red-800'
                : 'border-blue-300 bg-blue-100 text-blue-800'
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="confirm-dialog-title" className="font-display text-base font-bold text-slate-950">
              {title}
            </h2>
            <p id="confirm-dialog-desc" className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {description}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-400 bg-white px-4 py-2 text-sm font-semibold text-slate-900 shadow-2xs transition-colors hover:bg-slate-100 disabled:opacity-50"
          >
            {cancelLabel}
          </button>

          {primaryLinkAction ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={onConfirm}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 disabled:opacity-50"
              >
                {busy ? 'Working...' : confirmLabel}
              </button>
              <a
                href={primaryLinkAction.href}
                onClick={primaryLinkAction.onClick}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-red-800"
              >
                {primaryLinkAction.label}
              </a>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors disabled:opacity-50 ${
                destructive ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {busy ? 'Working...' : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
