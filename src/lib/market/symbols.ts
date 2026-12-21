import type { Category, ProviderId } from './types';
import { FUTURES } from './tickstream/protocol';

/** One market at one broker. The same pair at two brokers is two symbols. */
export interface MarketSymbol {
  /** "BROKER:KEY", e.g. "CAPITAL:XAUUSD". Unique, and what the app stores. */
  id: string;
  /** Short name shown on screen, e.g. "XAUUSD". */
  ticker: string;
  source: ProviderId;
  /** The broker's own code for the instrument. */
  code: string;
  name: string;
  category: Category;
  /** Decimal places shown on the price scale. */
  precision: number;
  /** Shown when a broker's instrument differs from the ticker. */
  note?: string;
  /** True until the broker's market list has supplied the details. */
  pending?: boolean;
}

export const SOURCE_NAMES: Record<ProviderId, string> = {
  binance: 'Binance',
  deriv: 'Deriv',
  capital: 'Capital.com',
  tickstream: 'Tick-stream',
  mt: 'MetaTrader',
  biquote: 'BiQuote',
  fastforex: 'FastForex',
};

/** Which broker a plain ticker such as "XAUUSD" means, in order of preference. */
export const SOURCE_ORDER: readonly ProviderId[] = ['binance', 'deriv', 'capital', 'tickstream', 'mt', 'biquote', 'fastforex'];

export const CATEGORY_LABELS: Record<Category, string> = {
  forex: 'Forex',
  metals: 'Metals',
  indices: 'Indices',
  commodities: 'Commodities',
  crypto: 'Crypto',
  stocks: 'Stocks',
  etfs: 'ETFs',
  synthetics: 'Synthetics',
  futures: 'Futures',
};

const CURRENCIES: Record<string, string> = {
  AUD: 'Australian Dollar', CAD: 'Canadian Dollar', CHF: 'Swiss Franc', CNH: 'Offshore Yuan',
  CZK: 'Czech Koruna', DKK: 'Danish Krone', EUR: 'Euro', GBP: 'British Pound',
  HKD: 'Hong Kong Dollar', HUF: 'Hungarian Forint', JPY: 'Japanese Yen', MXN: 'Mexican Peso',
  NOK: 'Norwegian Krone', NZD: 'New Zealand Dollar', PLN: 'Polish Zloty', SEK: 'Swedish Krona',
  SGD: 'Singapore Dollar', THB: 'Thai Baht', TRY: 'Turkish Lira', USD: 'US Dollar',
  ZAR: 'South African Rand',
};

const FOREX_PAIRS = [
  // Majors
  'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'NZDUSD', 'USDCAD',
  // Crosses
  'EURGBP', 'EURJPY', 'GBPJPY', 'GBPCAD', 'GBPAUD', 'GBPCHF', 'GBPNZD', 'EURAUD', 'EURCAD',
  'EURCHF', 'EURNZD', 'AUDCAD', 'AUDCHF', 'AUDJPY', 'AUDNZD', 'CADCHF', 'CADJPY', 'CHFJPY',
  'NZDCAD', 'NZDCHF', 'NZDJPY',
  // Exotics
  'USDCNH', 'USDCZK', 'USDDKK', 'USDHKD', 'USDHUF', 'USDMXN', 'USDNOK', 'USDPLN', 'USDSEK',
  'USDSGD', 'USDTHB', 'USDTRY', 'USDZAR', 'EURNOK', 'EURPLN', 'EURSEK', 'EURTRY', 'GBPZAR',
];

/** Missing from Deriv's active symbol list on 28 November 2026. */
const NOT_ON_DERIV = new Set([
  'CADCHF', 'CADJPY', 'CHFJPY', 'NZDCAD', 'NZDCHF',
  'USDCNH', 'USDCZK', 'USDDKK', 'USDHKD', 'USDHUF', 'USDNOK', 'USDSEK', 'USDSGD', 'USDTHB',
  'USDTRY', 'USDZAR', 'EURNOK', 'EURPLN', 'EURSEK', 'EURTRY', 'GBPZAR',
]);

/** An instrument and the code each broker uses for it. */
interface Instrument {
  ticker: string;
  name: string;
  category: Category;
  precision: number;
  codes: Partial<Record<ProviderId, string>>;
}

const forex: Instrument[] = FOREX_PAIRS.map((ticker) => {
  const base = ticker.slice(0, 3);
  const quote = ticker.slice(3);
  return {
    ticker,
    name: `${CURRENCIES[base]} / ${CURRENCIES[quote]}`,
    category: 'forex',
    precision: quote === 'JPY' || quote === 'HUF' || quote === 'THB' ? 3 : 5,
    codes: { ...(NOT_ON_DERIV.has(ticker) ? {} : { deriv: `frx${ticker}` }), capital: ticker, biquote: ticker, fastforex: ticker },
  };
});

function metal(ticker: string, name: string, precision: number, capital: string): Instrument {
  return { ticker, name, category: 'metals', precision, codes: { deriv: `frx${ticker}`, capital, biquote: ticker, fastforex: ticker } };
}

/** Index and commodity contracts. `deriv` is Deriv's own over-the-counter index, where it offers one. */
function cfd(
  ticker: string, name: string, category: Category, precision: number, capital: string, deriv?: string,
): Instrument {
  return { ticker, name, category, precision, codes: { ...(deriv ? { deriv } : {}), capital } };
}

/** Deriv's public data covers only these crypto markets. */
const DERIV_CRYPTO = new Set(['BTC', 'ETH']);

function crypto(base: string, name: string, precision: number): Instrument {
  return {
    ticker: `${base}USD`,
    name: `${name} / US Dollar`,
    category: 'crypto',
    precision,
    codes: {
      binance: `${base}USDT`,
      ...(DERIV_CRYPTO.has(base) ? { deriv: `cry${base}USD` } : {}),
      capital: `${base}USD`,
      biquote: `${base}USD`,
    },
  };
}

function equity(ticker: string, name: string, category: 'stocks' | 'etfs'): Instrument {
  return { ticker, name, category, precision: 2, codes: { capital: ticker } };
}

// Capital.com codes ("epics") are checked against its live market list at run
// time: a market Capital does not offer is left out of search.
const INSTRUMENTS: readonly Instrument[] = [
  ...forex,
  metal('XAUUSD', 'Gold / US Dollar', 3, 'GOLD'),
  metal('XAGUSD', 'Silver / US Dollar', 4, 'SILVER'),
  metal('XPTUSD', 'Platinum / US Dollar', 3, 'PLATINUM'),
  metal('XPDUSD', 'Palladium / US Dollar', 3, 'PALLADIUM'),
  cfd('US30', 'Dow Jones 30', 'indices', 1, 'US30', 'OTC_DJI'),
  cfd('NAS100', 'Nasdaq 100', 'indices', 1, 'US100', 'OTC_NDX'),
  cfd('US500', 'S&P 500', 'indices', 1, 'US500', 'OTC_SPC'),
  cfd('US2000', 'Russell 2000', 'indices', 2, 'RTY'),
  cfd('GER40', 'Germany 40', 'indices', 1, 'DE40', 'OTC_GDAXI'),
  cfd('UK100', 'UK 100', 'indices', 1, 'UK100', 'OTC_FTSE'),
  cfd('FRA40', 'France 40', 'indices', 1, 'FR40', 'OTC_FCHI'),
  cfd('EU50', 'Euro Stoxx 50', 'indices', 1, 'EU50', 'OTC_SX5E'),
  cfd('JP225', 'Japan 225', 'indices', 1, 'J225', 'OTC_N225'),
  cfd('AU200', 'Australia 200', 'indices', 1, 'AU200', 'OTC_AS51'),
  cfd('HK33', 'Hong Kong 33', 'indices', 1, 'HK50', 'OTC_HSI'),
  cfd('USOIL', 'WTI Crude Oil', 'commodities', 3, 'OIL_CRUDE'),
  cfd('UKOIL', 'Brent Crude Oil', 'commodities', 3, 'OIL_BRENT'),
  cfd('NATGAS', 'Natural Gas', 'commodities', 3, 'NATURALGAS'),
  cfd('COPPER', 'Copper', 'commodities', 5, 'COPPER'),
  cfd('CORN', 'Corn', 'commodities', 3, 'CORN'),
  cfd('WHEAT', 'Wheat', 'commodities', 3, 'WHEAT'),
  cfd('SOYBEAN', 'Soybeans', 'commodities', 3, 'SOYBEAN'),
  cfd('SUGAR', 'Sugar', 'commodities', 5, 'SUGAR'),
  crypto('BTC', 'Bitcoin', 2),
  crypto('ETH', 'Ethereum', 2),
  crypto('SOL', 'Solana', 2),
  crypto('XRP', 'XRP', 4),
  crypto('BNB', 'BNB', 2),
  crypto('ADA', 'Cardano', 4),
  crypto('DOGE', 'Dogecoin', 5),
  crypto('AVAX', 'Avalanche', 3),
  crypto('LINK', 'Chainlink', 3),
  crypto('DOT', 'Polkadot', 3),
  crypto('LTC', 'Litecoin', 2),
  crypto('BCH', 'Bitcoin Cash', 2),
  equity('AAPL', 'Apple', 'stocks'),
  equity('MSFT', 'Microsoft', 'stocks'),
  equity('NVDA', 'NVIDIA', 'stocks'),
  equity('AMZN', 'Amazon', 'stocks'),
  equity('GOOGL', 'Alphabet', 'stocks'),
  equity('META', 'Meta Platforms', 'stocks'),
  equity('TSLA', 'Tesla', 'stocks'),
  equity('AMD', 'AMD', 'stocks'),
  equity('NFLX', 'Netflix', 'stocks'),
  equity('JPM', 'JPMorgan Chase', 'stocks'),
  equity('V', 'Visa', 'stocks'),
  equity('XOM', 'Exxon Mobil', 'stocks'),
  ...FUTURES.map((f): Instrument => ({
    ticker: f.root, name: `${f.name} futures`, category: f.category, precision: f.precision, codes: { tickstream: f.root },
  })),
  equity('SPY', 'SPDR S&P 500 ETF', 'etfs'),
  equity('QQQ', 'Invesco QQQ', 'etfs'),
  equity('IWM', 'iShares Russell 2000', 'etfs'),
  equity('DIA', 'SPDR Dow Jones ETF', 'etfs'),
  equity('GLD', 'SPDR Gold Shares', 'etfs'),
  equity('TLT', 'iShares 20+ Year Treasury', 'etfs'),
];

function noteFor(source: ProviderId, instrument: Instrument): string | undefined {
  if (source === 'binance') return 'Binance quotes this market in USDT (Tether), not US dollars.';
  if (source === 'biquote') return 'BiQuote’s feed comes from a MetaTrader broker (CFD pricing), not an exchange. Candles use the mid price and carry tick counts, not traded size.';
  if (source === 'fastforex') return 'FastForex candles are built from the bid price and carry no volume.';
  if (source === 'tickstream') return 'Exchange futures: the front-month contract, joined at each roll without adjusting prices. Volume is contracts traded.';
  if (instrument.category === 'indices' || instrument.category === 'commodities') {
    return `Prices are ${SOURCE_NAMES[source]}’s own contract (${instrument.codes[source]}), not the exchange price.`;
  }
  return undefined;
}

export const symbolId = (source: ProviderId, key: string) => `${source.toUpperCase()}:${key}`;

/** The built-in catalogue: every instrument at every broker that offers it. */
export const SYMBOLS: readonly MarketSymbol[] = INSTRUMENTS.flatMap((instrument) =>
  SOURCE_ORDER.filter((source) => instrument.codes[source]).map((source) => ({
    id: symbolId(source, instrument.ticker),
    ticker: instrument.ticker,
    source,
    code: instrument.codes[source]!,
    name: instrument.name,
    category: instrument.category,
    precision: instrument.precision,
    note: noteFor(source, instrument),
  })),
);

const BY_ID = new Map(SYMBOLS.map((s) => [s.id, s]));
const BY_CODE = new Map(SYMBOLS.map((s) => [`${s.source}|${s.code}`, s]));
const BY_TICKER = new Map<string, MarketSymbol>();
for (const symbol of SYMBOLS) if (!BY_TICKER.has(symbol.ticker)) BY_TICKER.set(symbol.ticker, symbol);

/** The built-in symbol for a broker's own code, if there is one. */
export const symbolByCode = (source: ProviderId, code: string) => BY_CODE.get(`${source}|${code}`);

// ---------------------------------------------------------------------------
// Markets learnt from the brokers' own lists (beyond the built-in catalogue).

const learnt = new Map<string, MarketSymbol>();
const listeners = new Set<() => void>();
let version = 0;

export function registerMarkets(markets: readonly MarketSymbol[]): void {
  let changed = false;
  for (const market of markets) {
    if (BY_ID.has(market.id) || !isMarketSymbol(market)) continue;
    if (JSON.stringify(learnt.get(market.id)) === JSON.stringify(market)) continue;
    learnt.set(market.id, market);
    changed = true;
  }
  if (!changed) return;
  version += 1;
  listeners.forEach((listener) => listener());
}

export const learntMarkets = (): MarketSymbol[] => [...learnt.values()];
export const marketsVersion = () => version;
export function subscribeMarkets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const KEY = /^[A-Za-z0-9_.\-]{1,30}$/;

export function isMarketSymbol(value: unknown): value is MarketSymbol {
  const m = value as MarketSymbol | null;
  return Boolean(
    m && typeof m.id === 'string' && typeof m.ticker === 'string' && typeof m.code === 'string' && KEY.test(m.code) &&
    typeof m.name === 'string' && m.source in SOURCE_NAMES && m.category in CATEGORY_LABELS &&
    Number.isInteger(m.precision) && m.precision >= 0 && m.precision <= 10,
  );
}

/**
 * Looks up "BROKER:KEY". A plain ticker (as saved by earlier versions) means the
 * preferred broker for it. An unknown Deriv or Capital.com key is assumed to be
 * that broker's code until its details arrive.
 */
export function findSymbol(input: string): MarketSymbol | undefined {
  const text = input.trim();
  const colon = text.indexOf(':');
  if (colon < 0) return BY_TICKER.get(text.toUpperCase());
  const source = text.slice(0, colon).toLowerCase() as ProviderId;
  if (!Object.hasOwn(SOURCE_NAMES, source)) return undefined;
  const key = text.slice(colon + 1);
  const id = symbolId(source, key);
  const known = BY_ID.get(id) ?? learnt.get(id) ?? BY_ID.get(symbolId(source, key.toUpperCase()));
  if (known) return known;
  if (source === 'binance' || source === 'tickstream' || !KEY.test(key)) return undefined;
  return { id, ticker: key, source, code: key, name: key, category: 'commodities', precision: 5, pending: true };
}

/** "XAUUSD" for "CAPITAL:XAUUSD". */
export const tickerOf = (id: string): string => findSymbol(id)?.ticker ?? id.slice(id.indexOf(':') + 1);

/** The same instrument at every broker that has it. */
export function listingsFor(ticker: string): MarketSymbol[] {
  return [...SYMBOLS, ...learnt.values()].filter((s) => s.ticker === ticker);
}

const plain = (text: string) => text.toUpperCase().replace(/[\s/_.-]/g, '');

/** How well a market matches typed text: lower is better, -1 is no match. */
export function matchScore(symbol: MarketSymbol, query: string): number {
  const q = plain(query);
  if (!q) return 3;
  const ticker = plain(symbol.ticker);
  if (ticker === q) return 0;
  if (ticker.startsWith(q)) return 1;
  if (ticker.includes(q)) return 2;
  if (plain(symbol.name).includes(q)) return 3;
  if (plain(symbol.code).includes(q) || plain(symbol.id).replace(':', '').includes(q)) return 4;
  return -1;
}

export function searchSymbols(
  query: string,
  category: Category | 'all' = 'all',
  source: ProviderId | 'all' = 'all',
  pool: readonly MarketSymbol[] = SYMBOLS,
): MarketSymbol[] {
  // "deriv:xau" narrows to a broker, like the ids themselves.
  const typed = /^\s*([a-z.]+):(.*)$/i.exec(query);
  const named = typed && (Object.keys(SOURCE_NAMES) as ProviderId[]).find((id) => id === typed[1].toLowerCase().replace('.com', ''));
  const text = named ? typed![2] : query;
  const wanted = named ?? source;
  return pool
    .filter((s) => (category === 'all' || s.category === category) && (wanted === 'all' || s.source === wanted))
    .map((symbol, order) => ({ symbol, order, score: matchScore(symbol, text) }))
    .filter((m) => m.score >= 0)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((m) => m.symbol);
}
