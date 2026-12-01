import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  active?: boolean;
  /** Side of the button the tooltip appears on. */
  tipSide?: 'top' | 'right' | 'bottom' | 'left';
};

/** Square toolbar button with an accessible name and tooltip. */
export function IconButton({ label, active, tipSide, className = '', children, ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-tip-side={tipSide}
      aria-pressed={active}
      className={`touch-target inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded px-1.5 transition-[background-color,color,transform] duration-150 enabled:hover:bg-hover enabled:active:scale-[0.94] disabled:opacity-35 ${active ? 'bg-accent-soft text-accent' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
