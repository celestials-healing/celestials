'use client';

import { useEffect, useId, useRef } from 'react';

interface FormModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  disableClose?: boolean;
  children: React.ReactNode;
}

export default function FormModal({
  open,
  title,
  onClose,
  disableClose = false,
  children,
}: FormModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!disableClose) {
          onClose();
        }
      }}
      onClick={(e) => {
        if (!disableClose && e.target === dialogRef.current) {
          onClose();
        }
      }}
      className="m-auto w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#4a1a11]/20 bg-white p-0 text-[#2c2c2c] shadow-2xl backdrop:bg-black/55"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#4a1a11]/15 bg-[#fae7c9] px-6 py-4">
        <h2 id={titleId} className="text-lg font-bold text-[#2c2c2c] sm:text-xl">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={disableClose}
          aria-label="Close modal"
          className="rounded-lg border border-[#4a1a11]/25 bg-white px-3 py-1 text-xs font-semibold text-[#541b0c] hover:bg-[#541b0c] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Close
        </button>
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </dialog>
  );
}
