'use client';

import { useEffect, useId, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: 'danger' | 'warning' | 'primary';
  busy?: boolean;
  errorMessage?: string | null;
  alternativeAction?: { label: string; onClick: () => void } | null;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = 'danger',
  busy = false,
  errorMessage = null,
  alternativeAction = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const toneClasses =
    confirmTone === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : confirmTone === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-[#541b0c] hover:bg-[#38150e] text-white';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(e) => {
        if (busy) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (!busy && e.target === dialogRef.current) {
          onCancel();
        }
      }}
      className="pointer-events-auto m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[#4a1a11]/20 bg-white p-0 text-[#2c2c2c] shadow-2xl backdrop:bg-black/50"
    >
      <div className="p-6">
        <h3 id={titleId} className="text-lg font-bold text-[#2c2c2c]">
          {title}
        </h3>
        <p id={descriptionId} className="mt-2 text-sm leading-relaxed text-[#494949]">
          {description}
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-[#4D5557] hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          {alternativeAction && (
            <button
              type="button"
              onClick={alternativeAction.onClick}
              disabled={busy}
              className="rounded-lg border border-amber-600 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {alternativeAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${toneClasses}`}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
