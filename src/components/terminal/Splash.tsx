const BARS = [
  { height: 14, up: false }, { height: 22, up: true }, { height: 18, up: true },
  { height: 12, up: false }, { height: 28, up: true }, { height: 20, up: false }, { height: 34, up: true },
];

/** Candles rising in turn while something loads. */
export function CandleLoader({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-mute">
      <div aria-hidden className="flex h-10 items-end gap-1.5">
        {BARS.map((bar, i) => (
          <span key={i} className={`candle-load w-1.5 rounded-sm ${bar.up ? 'bg-up' : 'bg-down'}`}
            style={{ height: bar.height, animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
      <span>{label}</span>
    </div>
  );
}

export function Splash() {
  return (
    <div role="status" className="grid h-dvh place-items-center">
      <CandleLoader label="Loading workspace…" />
    </div>
  );
}
