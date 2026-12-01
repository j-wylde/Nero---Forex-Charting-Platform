'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './IconButton';
import { useDialogDrag } from './useDialogDrag';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
}

/** Native modal dialog: focus trapping and Escape come from the browser. */
export function Dialog({ title, onClose, children, width = 'max-w-lg' }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const drag = useDialogDrag(ref);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // React's autoFocus runs while the dialog is still closed, and opening it
      // then focuses the first button. The field marked here gets the focus instead.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
      style={drag.style}
      data-moved={drag.style ? '' : undefined}
      className={`m-auto max-h-[85dvh] w-[calc(100%-1.5rem)] ${width} overflow-hidden rounded-lg border border-line bg-raised p-0 text-ink shadow-2xl shadow-black/40`}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header {...drag.handle}
          className="flex cursor-grab touch-none items-center justify-between border-b border-line py-2 pr-2 pl-4 select-none active:cursor-grabbing">
          <h2 id={heading} className="text-[15px] font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}><X size={17} /></IconButton>
        </header>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
}
