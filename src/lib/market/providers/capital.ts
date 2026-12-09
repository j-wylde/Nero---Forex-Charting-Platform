import 'server-only';
import {
  CAPITAL_MAX_PRICES, CAPITAL_RESOLUTIONS, capitalDate, parseCapitalPrices, SESSION_SHIFT,
} from '../capital/protocol';
import { capitalConfigured, capitalGet, resetCapitalClient, type CapitalReply } from '../server/capitalClient';
import { capitalStream, resetCapitalStream } from '../server/capitalStream';
import { MarketError, type Candle, type Quote } from '../types';
import type { MarketDataProvider } from './types';

const DAY = 86_400;
/** Markets per request on the market-details endpoint. */
const QUOTE_BATCH = 50;

const errorCode = (reply: CapitalReply) => String(reply.body.errorCode ?? '');

function unwrap(reply: CapitalReply, epic: string, resolution: string): Candle[] | 'empty' {
  const code = errorCode(reply);
  if (reply.status === 404) {
    if (/epic|instrument|market/i.test(code) && !/prices/i.test(code)) {
      throw new MarketError('unsupported', `Capital.com does not offer ${epic}`);
    }
    return 'empty';
  }
  if (reply.status === 400) throw new MarketError('upstream', `Capital.com rejected the request (${code || 'bad request'})`);
  return parseCapitalPrices(reply.body.prices, resolution);
}

const pricesPath = (epic: string, query: Record<string, string>) =>
  `/api/v1/prices/${encodeURIComponent(epic)}?${new URLSearchParams(query)}`;

/**
 * Older bars are read in windows no longer than 1000 bars of calendar time, so
 * a window can never hold more than one request returns and no bar is skipped.
 */
async function older(epic: string, resolution: string, seconds: number, limit: number, before: number) {
  let span = (CAPITAL_MAX_PRICES - 1) * seconds;
  let end = before - 1;
  // Short windows can fall wholly inside a weekend or holiday: step back further.
  let attempts = span >= 60 * DAY ? 2 : 8;
  while (attempts > 0 && end > 0) {
    attempts -= 1;
    const from = Math.max(0, end - span);
    const reply = await capitalGet(pricesPath(epic, {
      resolution, max: String(CAPITAL_MAX_PRICES), from: capitalDate(from), to: capitalDate(end),
    }));
    if (reply.status === 400) {
      // Either the range is wider than allowed, or it predates the history.
      if (/range|max/i.test(errorCode(reply)) && span > seconds * 20) {
        span = Math.floor(span / 2);
        attempts += 1;
        continue;
      }
      break;
    }
    const rows = unwrap(reply, epic, resolution);
    const bars = rows === 'empty' ? [] : rows.filter((c) => c.time < before);
    // Keeps every bar returned: trimming would only mean asking for them again.
    if (bars.length) return { bars: limit < bars.length ? bars.slice(-limit) : bars, hasMore: true };
    end = from - 1;
  }
  return { bars: [], hasMore: false };
}

/** Calendar span one existence probe looks at. */
const PROBE_SPAN = 14 * DAY;
/** No market data older than this is searched for. */
const PROBE_FLOOR = Date.UTC(1980, 0, 1) / 1000;

/**
 * Finds where a resolution's history starts: steps back in doubling jumps until a
 * window holds no bars, then halves the gap. About fifteen small requests, where
 * paging back through empty windows would take hundreds.
 */
async function earliest(epic: string, resolution: string): Promise<number | null> {
  const bars = async (from: number, max: number) => {
    const reply = await capitalGet(pricesPath(epic, {
      resolution, max: String(max), from: capitalDate(from), to: capitalDate(from + PROBE_SPAN),
    }));
    if (reply.status === 400) return [];
    const rows = unwrap(reply, epic, resolution);
    return rows === 'empty' ? [] : rows;
  };
  let yes = Math.floor(Date.now() / 1000) - PROBE_SPAN;
  if (!(await bars(yes, 1)).length) return null;
  let step = PROBE_SPAN * 2;
  let no = yes - step;
  while (no > PROBE_FLOOR && (await bars(no, 1)).length) {
    yes = no;
    step *= 2;
    no = yes - step;
  }
  if (no <= PROBE_FLOOR) no = PROBE_FLOOR;
  while (yes - no > PROBE_SPAN / 2) {
    const mid = Math.floor((yes + no) / 2);
    if ((await bars(mid, 1)).length) yes = mid;
    else no = mid;
  }
  const found = await bars(yes, CAPITAL_MAX_PRICES);
  return found.length ? Math.min(...found.map((c) => c.time)) : yes;
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

type MarketSnapshot = Record<string, unknown>;
const record = (value: unknown): MarketSnapshot =>
  value && typeof value === 'object' ? (value as MarketSnapshot) : {};
const rows = (value: unknown): MarketSnapshot[] => (Array.isArray(value) ? value.map(record) : []);

/**
 * Latest prices for up to 50 markets. Asked for markets by epic, Capital.com
 * answers `marketDetails` (instrument and snapshot); its search and full list
 * answer flat `markets` rows. Both are read.
 */
async function readSnapshots(epics: string[], found: Map<string, MarketSnapshot>): Promise<void> {
  const reply = await capitalGet(`/api/v1/markets?${new URLSearchParams({ epics: epics.join(',') })}`);
  if (reply.status !== 200) {
    // One code the account cannot see must not blank the rest: narrow it down.
    if (epics.length === 1) return;
    const half = Math.ceil(epics.length / 2);
    await readSnapshots(epics.slice(0, half), found);
    await readSnapshots(epics.slice(half), found);
    return;
  }
  for (const detail of rows(reply.body.marketDetails)) {
    found.set(String(record(detail.instrument).epic), record(detail.snapshot));
  }
  for (const market of rows(reply.body.markets)) found.set(String(market.epic), market);
}

export const capital: MarketDataProvider = {
  id: 'capital',
  label: 'Capital.com',
  requiresKey: true,
  isConfigured: capitalConfigured,
  maxBarsPerRequest: CAPITAL_MAX_PRICES,
  // Weekly bars are native; months, quarters and years are built from daily bars.
  intervals: CAPITAL_RESOLUTIONS.map(({ code, timeframe }) => ({ code, timeframe })),
  liveMode: () => ({ kind: 'sse' }),
  sessionShift: SESSION_SHIFT,

  async fetchBars({ symbol, interval, limit, before }) {
    const resolution = CAPITAL_RESOLUTIONS.find((r) => r.code === interval);
    if (!resolution) throw new MarketError('unsupported', `Capital.com has no ${interval} bars`);
    if (before) return older(symbol, interval, resolution.seconds, limit, before);
    const size = Math.max(10, Math.min(limit, CAPITAL_MAX_PRICES));
    const reply = await capitalGet(pricesPath(symbol, { resolution: interval, max: String(size) }));
    const rows = unwrap(reply, symbol, interval);
    if (rows === 'empty') return { bars: [], hasMore: false };
    return { bars: rows.slice(-Math.max(1, limit)), hasMore: rows.length > 0 };
  },

  async earliestBar(symbol, interval) {
    const resolution = CAPITAL_RESOLUTIONS.find((r) => r.code === interval);
    return resolution ? earliest(symbol, interval) : null;
  },

  async fetchQuotes(symbols) {
    const found = new Map<string, MarketSnapshot>();
    for (let i = 0; i < symbols.length; i += QUOTE_BATCH) {
      await readSnapshots(symbols.slice(i, i + QUOTE_BATCH).map((s) => s.code), found);
    }
    return symbols.map(({ id, code }): Quote => {
      const market = found.get(code);
      const base: Quote = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'capital' };
      const price = finite(market?.bid);
      if (!market || price === null) return { ...base, error: market ? 'No price' : 'Not offered by Capital.com' };
      return {
        ...base,
        price,
        bid: price,
        ask: finite(market.offer),
        change: finite(market.netChange),
        changePercent: finite(market.percentageChange),
      };
    });
  },

  stream: (symbol, interval, signal) => capitalStream(symbol, interval, signal),
};

/** Signs out and closes the price stream. Used by tests. */
export function resetCapital() {
  resetCapitalStream();
  resetCapitalClient();
}
