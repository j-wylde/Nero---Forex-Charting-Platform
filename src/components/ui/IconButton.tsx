import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean };

/** Square toolbar button with an accessible name and tooltip. */
export function IconButton({ label, active, className = '', children, ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`touch-target inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded px-1.5 transition-colors enabled:hover:bg-hover disabled:opacity-35 ${active ? 'bg-accent-soft text-accent' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
