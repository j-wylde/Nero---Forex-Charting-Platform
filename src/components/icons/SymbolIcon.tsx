import type { MarketSymbol } from '@/lib/market/symbols';

/** Our own round market marks: a glyph on a colour, two of them for a currency pair. */
const CURRENCIES: Record<string, [glyph: string, colour: string]> = {
  AUD: ['A$', '#0f766e'], CAD: ['C$', '#b4233c'], CHF: ['Fr', '#c2362b'], CNH: ['¥', '#a8322d'],
  CZK: ['Kč', '#33608c'], DKK: ['kr', '#9b2c3f'], EUR: ['€', '#3351b5'], GBP: ['£', '#7c3a8c'],
  HKD: ['H$', '#a8324a'], HUF: ['Ft', '#3d7a4e'], JPY: ['¥', '#c0392f'], MXN: ['M$', '#1f7a53'],
  NOK: ['kr', '#8f3347'], NZD: ['N$', '#2f4f8f'], PLN: ['zł', '#a63d52'], SEK: ['kr', '#2a6a9e'],
  SGD: ['S$', '#b03a3a'], THB: ['฿', '#3b4f86'], TRY: ['₺', '#bd2f35'], USD: ['$', '#1d74c9'],
  ZAR: ['R', '#2e7d51'],
};

const METALS: Record<string, [string, string]> = {
  XAU: ['Au', '#b8871c'], XAG: ['Ag', '#7b8794'], XPT: ['Pt', '#5f7488'], XPD: ['Pd', '#867767'],
};

const COINS: Record<string, [string, string]> = {
  BTC: ['₿', '#e8850c'], ETH: ['Ξ', '#5568cf'], LTC: ['Ł', '#6b7a8f'], DOGE: ['Ð', '#a98a2a'],
};

const PALETTE = ['#2563a8', '#7a4bb0', '#0f7a6c', '#a8503a', '#8a6d1d', '#3f6d3a', '#9c3f6b', '#4b5aa8'];

function colourOf(text: string) {
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) sum = (sum * 31 + text.charCodeAt(i)) % 9973;
  return PALETTE[sum % PALETTE.length];
}

function single(market: MarketSymbol): [glyph: string, colour: string] {
  const { ticker, category } = market;
  if (category === 'metals') return METALS[ticker.slice(0, 3)] ?? [ticker.slice(0, 1), colourOf(ticker)];
  if (category === 'crypto') {
    const base = ticker.replace(/USDT?$/, '');
    return COINS[base] ?? [base.slice(0, 1), colourOf(base)];
  }
  if (category === 'indices') {
    const digits = /\d+/.exec(ticker)?.[0];
    const glyph = digits ? (digits.length > 3 ? `${digits[0]}k` : digits) : ticker.slice(0, 2);
    return [glyph, colourOf(ticker)];
  }
  return [ticker.replace(/[^A-Za-z0-9]/g, '').slice(0, 1) || '?', colourOf(ticker)];
}

function Mark({ x, y, r, glyph, colour }: { x: number; y: number; r: number; glyph: string; colour: string }) {
  const size = glyph.length > 2 ? r * 0.82 : glyph.length > 1 ? r * 1.02 : r * 1.28;
  return (
    <>
      <circle cx={x} cy={y} r={r} fill={colour} />
      <text x={x} y={y} dy="0.36em" textAnchor="middle" fill="#fff" fontSize={size} fontWeight={600}>{glyph}</text>
    </>
  );
}

export function SymbolIcon({ market, size = 20 }: { market: MarketSymbol; size?: number }) {
  const base = market.category === 'forex' ? CURRENCIES[market.ticker.slice(0, 3)] : undefined;
  const quote = market.category === 'forex' ? CURRENCIES[market.ticker.slice(3, 6)] : undefined;
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className="shrink-0 select-none">
      {base && quote ? (
        <>
          <Mark x={15.2} y={15.2} r={8.6} glyph={quote[0]} colour={quote[1]} />
          <circle cx={9} cy={9} r={9} fill="var(--panel)" />
          <Mark x={9} y={9} r={8.2} glyph={base[0]} colour={base[1]} />
        </>
      ) : (
        <Mark x={12} y={12} r={11} glyph={single(market)[0]} colour={single(market)[1]} />
      )}
    </svg>
  );
}
