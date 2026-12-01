'use client';

import { Bell, X } from 'lucide-react';
import { formatPrice } from '@/chart/format';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { useRuntime } from '@/store/runtime';
import { IconButton } from '@/components/ui/IconButton';

export function Toasts() {
  const toasts = useRuntime((s) => s.toasts);
  return (
    <div aria-live="assertive" className="pointer-events-none fixed right-3 bottom-14 z-50 flex w-[min(22rem,calc(100%-1.5rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} role="alert" className="anim-slide pointer-events-auto flex items-start gap-2 rounded-md border border-accent bg-raised p-2.5 shadow-xl shadow-black/30">
          <Bell size={16} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{tickerOf(t.symbol)} alert</p>
            <p className="break-words">{t.message}</p>
            <p className="text-[11px] text-mute">{new Date(t.at).toLocaleTimeString()} · price {formatPrice(t.price, findSymbol(t.symbol)?.precision ?? 5)}</p>
          </div>
          <IconButton label="Dismiss alert" onClick={() => useRuntime.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }))}>
            <X size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
