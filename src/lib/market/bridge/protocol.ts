/**
 * The MetaTrader bridge: an Expert Advisor running inside the user's own MT4 or
 * MT5 terminal sends that broker's market data to this app. MetaTrader can only
 * make outbound web requests, so the app never calls the terminal: it answers
 * each sync with the work it wants done (history to fetch, markets to watch).
 *
 * The wire format is plain text, one record per line, fields split by "|", so the
 * Expert Advisor needs no JSON code. Prices and times are the broker's own.
 *
 *   EA to app (POST /api/bridge/sync)
 *     H|1|<name>|<MT4|MT5>|<company>|<server>|<timezone>|<offsetSeconds or ?>
 *     S|<symbol>|<digits>|<previousDailyClose>|<path>|<description>
 *     Q|<symbol>|<serverTime>|<bid>|<ask>
 *     L|<symbol>|<MT timeframe>|<serverTime>|<open>|<high>|<low>|<close>|<tickVolume>
 *   app to EA (the reply)
 *     T|<id>|<symbol>|<MT timeframe>|<beforeServerTime or 0>|<count>     fetch history
 *     W|<symbol>|<MT timeframe>                                          keep sending the latest bars
 *     N|<milliseconds>                                                   wait before the next sync
 *   EA to app (POST /api/bridge/result?bridge=<name>&id=<task id>)
 *     B|<serverTime>|<open>|<high>|<low>|<close>|<tickVolume>           oldest first
 *     E|<1 done, 0 failed>|<1 older bars may exist>|<message>
 */
import type { Candle, Category } from '../types';

export const BRIDGE_VERSION = 1;
/** Short, dot-free and underscore-free, so it can head a symbol key. */
export const BRIDGE_NAME = /^[A-Za-z0-9-]{1,10}$/;
/** Longest symbol key the catalogue accepts (see isMarketSymbol). */
const KEY_MAX = 30;

/** The timeframes asked of the terminal. Others are built from these, as for other brokers. */
export const BRIDGE_INTERVALS = [
  { code: 'M1', timeframe: '1m' },
  { code: 'M5', timeframe: '5m' },
  { code: 'M15', timeframe: '15m' },
  { code: 'M30', timeframe: '30m' },
  { code: 'H1', timeframe: '1h' },
  { code: 'H4', timeframe: '4h' },
  { code: 'D1', timeframe: '1D' },
] as const;

/** Bars asked of the terminal in one task. */
export const BRIDGE_MAX_BARS = 5000;

export const isBridgeInterval = (code: string) => BRIDGE_INTERVALS.some((i) => i.code === code);

// ---------------------------------------------------------------------------
// Messages

export interface BridgeHello {
  version: number;
  name: string;
  platform: 'MT4' | 'MT5';
  company: string;
  server: string;
  /** "auto", "UTC", "NY+7" or an IANA zone name: how the broker's server clock is read. */
  timezone: string;
  /** Server time minus UTC in seconds, when the terminal could tell. */
  offset: number | null;
}

export interface BridgeSymbolInfo {
  symbol: string;
  digits: number;
  prevClose: number | null;
  path: string;
  description: string;
}

export interface RawQuote {
  symbol: string;
  time: number;
  bid: number;
  ask: number;
}

export interface RawBar {
  symbol: string;
  tf: string;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SyncMessage {
  hello: BridgeHello | null;
  /** Null when the sync carried no symbol list; an empty list is a real (empty) list. */
  symbols: BridgeSymbolInfo[] | null;
  quotes: RawQuote[];
  bars: RawBar[];
  /** Lines that could not be read. */
  rejected: number;
}

const finite = (text: string | undefined): number => {
  if (text === undefined || text.trim() === '') return Number.NaN;
  const value = Number(text);
  return Number.isFinite(value) ? value : Number.NaN;
};
const clean = (text: string | undefined, max: number) => (text ?? '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
/** A symbol as MetaTrader names it: no separators, no spaces at the ends. */
const SYMBOL = /^[^\s|,;]{1,40}$/;

/** Reads the body of a sync request. Malformed lines are counted and skipped, never guessed at. */
export function parseSync(body: string): SyncMessage {
  const message: SyncMessage = { hello: null, symbols: null, quotes: [], bars: [], rejected: 0 };
  for (const line of body.split('\n')) {
    const text = line.replace(/\r$/, '');
    if (!text) continue;
    const f = text.split('|');
    switch (f[0]) {
      case 'H': {
        const platform = f[3] === 'MT4' ? 'MT4' : f[3] === 'MT5' ? 'MT5' : null;
        const offset = finite(f[7]);
        if (!platform || !BRIDGE_NAME.test(f[2] ?? '') || finite(f[1]) !== BRIDGE_VERSION) {
          message.rejected += 1;
          break;
        }
        message.hello = {
          version: BRIDGE_VERSION,
          name: f[2],
          platform,
          company: clean(f[4], 80),
          server: clean(f[5], 80),
          timezone: clean(f[6], 40) || 'auto',
          offset: Number.isFinite(offset) ? offset : null,
        };
        break;
      }
      case 'S': {
        const digits = finite(f[2]);
        const prev = finite(f[3]);
        if (!SYMBOL.test(f[1] ?? '') || !Number.isInteger(digits) || digits < 0 || digits > 10) {
          message.rejected += 1;
          break;
        }
        message.symbols ??= [];
        message.symbols.push({
          symbol: f[1],
          digits,
          prevClose: Number.isFinite(prev) && prev > 0 ? prev : null,
          path: clean(f[4], 120),
          // A description may itself contain the separator.
          description: clean(f.slice(5).join(' '), 120),
        });
        break;
      }
      case 'Q': {
        const time = finite(f[2]);
        const bid = finite(f[3]);
        const ask = finite(f[4]);
        if (!SYMBOL.test(f[1] ?? '') || !(time > 0) || !(bid > 0)) {
          message.rejected += 1;
          break;
        }
        message.quotes.push({ symbol: f[1], time, bid, ask: ask > 0 ? ask : bid });
        break;
      }
      case 'L': {
        const bar = barFields(f.slice(3));
        if (!SYMBOL.test(f[1] ?? '') || !isBridgeInterval(f[2] ?? '') || !bar) {
          message.rejected += 1;
          break;
        }
        message.bars.push({ symbol: f[1], tf: f[2], ...bar });
        break;
      }
      default:
        message.rejected += 1;
    }
  }
  return message;
}

interface BarFields { time: number; open: number; high: number; low: number; close: number; volume: number }

/** time|open|high|low|close|volume, or null when any part is unusable. */
function barFields(f: string[]): BarFields | null {
  const [time, open, high, low, close, volume] = f.map(finite);
  if (!(time > 0) || !(open > 0) || !(high > 0) || !(low > 0) || !(close > 0)) return null;
  return { time, open, high, low, close, volume: Number.isFinite(volume) && volume > 0 ? volume : 0 };
}

export interface TaskResult {
  bars: BarFields[];
  ok: boolean;
  /** True when the terminal returned a full page, so older bars may exist. */
  more: boolean;
  message: string;
  rejected: number;
}

/** Reads the body of a history result. */
export function parseResult(body: string): TaskResult {
  const result: TaskResult = { bars: [], ok: false, more: false, message: '', rejected: 0 };
  let finished = false;
  for (const line of body.split('\n')) {
    const text = line.replace(/\r$/, '');
    if (!text) continue;
    const f = text.split('|');
    if (f[0] === 'B') {
      const bar = barFields(f.slice(1));
      if (bar) result.bars.push(bar);
      else result.rejected += 1;
    } else if (f[0] === 'E') {
      finished = true;
      result.ok = f[1] === '1';
      result.more = f[2] === '1';
      result.message = clean(f.slice(3).join(' '), 200);
    } else result.rejected += 1;
  }
  // A result with no closing line was cut short: it is not trusted as complete.
  if (!finished) {
    result.ok = false;
    result.message = result.message || 'The terminal’s reply was cut short';
  }
  return result;
}

export interface BridgeTask {
  id: string;
  symbol: string;
  tf: string;
  /** Server time the bars must open before, or 0 for the newest bars. */
  before: number;
  count: number;
}

export interface BridgeReply {
  tasks: BridgeTask[];
  watches: Array<{ symbol: string; tf: string }>;
  nextMs: number;
}

export function formatReply({ tasks, watches, nextMs }: BridgeReply): string {
  return [
    ...tasks.map((t) => `T|${t.id}|${t.symbol}|${t.tf}|${t.before}|${t.count}`),
    ...watches.map((w) => `W|${w.symbol}|${w.tf}`),
    `N|${nextMs}`,
    'OK',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Symbol keys

const SAFE = /[A-Za-z0-9.-]/;
const hex = (value: number, width: number) => value.toString(16).padStart(width, '0');

/**
 * "exness.XAUUSDm" for terminal "exness" and symbol "XAUUSDm". Symbols can hold
 * characters a key cannot (such as "#AAPL" or "US30+"), so those are escaped
 * as _xHH or _uHHHH, and "_" itself too: the key always decodes back exactly.
 */
export function symbolKey(bridge: string, symbol: string): string | null {
  let encoded = '';
  for (let i = 0; i < symbol.length; i += 1) {
    const ch = symbol[i];
    const code = symbol.charCodeAt(i);
    encoded += SAFE.test(ch) ? ch : code < 256 ? `_x${hex(code, 2)}` : `_u${hex(code, 4)}`;
  }
  const key = `${bridge}.${encoded}`;
  return BRIDGE_NAME.test(bridge) && encoded && key.length <= KEY_MAX ? key : null;
}

export function decodeKey(key: string): { bridge: string; symbol: string } | null {
  const dot = key.indexOf('.');
  if (dot < 1) return null;
  const bridge = key.slice(0, dot);
  if (!BRIDGE_NAME.test(bridge)) return null;
  const symbol = key.slice(dot + 1).replace(/_x([0-9a-f]{2})|_u([0-9a-f]{4})/g, (_, a: string | undefined, b: string | undefined) =>
    String.fromCharCode(parseInt((a ?? b)!, 16)));
  return symbol ? { bridge, symbol } : null;
}

// ---------------------------------------------------------------------------
// Categories

/** The app's category for a terminal symbol, from its folder path, name and description. */
export function bridgeCategory(path: string, symbol: string, description: string): Category {
  const folder = path.toLowerCase();
  const text = `${folder} ${description.toLowerCase()}`;
  const name = symbol.toUpperCase().replace(/^[#.]+/, '');
  if (/\betf/.test(text)) return 'etfs';
  if (/crypto|bitcoin|ethereum|\bcoin/.test(text) || /^(BTC|ETH|LTC|XRP|SOL|ADA|DOGE|BNB|DOT|LINK|BCH|AVAX)/.test(name)) return 'crypto';
  if (/metal|\bgold|silver|platinum|palladium/.test(text) || /^X(AU|AG|PT|PD)[A-Z]{3}/.test(name)) return 'metals';
  if (/energ|\boil\b|crude|brent|\bwti|natural gas|commodit|agricult|softs|\bcorn|wheat|sugar|coffee|cocoa|copper/.test(text)
    || /^(USOIL|UKOIL|XTI|XBR|XNG|NGAS|BRENT|WTI)/.test(name)) return 'commodities';
  if (/index|indices|\bidx|us30|us500|nas100|ger40|uk100|jp225|dax|nasdaq|dow jones|s&p|ftse|nikkei/.test(text)
    || /^(US30|US500|US100|NAS100|SPX|DJI|GER|DE30|DE40|UK100|FRA|JP225|AUS200|HK50|STOXX)/.test(name)) return 'indices';
  if (/stock|share|equit/.test(text)) return 'stocks';
  if (/forex|\bfx\b|major|minor|exotic|currenc/.test(text) || /^[A-Z]{6}($|[^A-Z])/.test(name)) return 'forex';
  return 'indices';
}

// ---------------------------------------------------------------------------
// The broker's server clock

/**
 * MetaTrader stamps every bar with the broker's server clock, written as if it
 * were UTC. The app keeps true UTC times, so intraday bars are converted. A
 * daily bar is dated by the server's calendar day, which is already how the
 * app dates trading days, so it is left as it is.
 */
export interface ServerClock {
  name: string;
  /** True when the zone was worked out from a fallback rather than stated or measured. */
  guessed: boolean;
  /** Server clock reading to true UTC, both in seconds. */
  toUtc(wall: number): number;
  /** True UTC to the server clock's reading. */
  toWall(utc: number): number;
  /** Seconds the server clock is ahead of UTC at a moment. */
  offsetAt(utc: number): number;
}

const NEW_YORK = 'America/New_York';
const formats = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat {
  let known = formats.get(zone);
  if (!known) {
    known = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formats.set(zone, known);
  }
  return known;
}

/** Seconds a named zone is ahead of UTC at a moment. */
function zoneOffset(zone: string, utc: number): number {
  const parts: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(new Date(utc * 1000))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000;
  return wall - Math.floor(utc);
}

const validZone = (zone: string) => {
  try {
    formatter(zone);
    return true;
  } catch {
    return false;
  }
};

function clockFrom(name: string, guessed: boolean, offsetAt: (utc: number) => number): ServerClock {
  // An offset only changes at a few moments a year, so one hour's reading serves that hour.
  const memo = new Map<number, number>();
  const cached = (utc: number) => {
    const hour = Math.floor(utc / 3600);
    let value = memo.get(hour);
    if (value === undefined) {
      if (memo.size > 50_000) memo.clear();
      value = offsetAt(hour * 3600);
      memo.set(hour, value);
    }
    return value;
  };
  return {
    name,
    guessed,
    offsetAt: cached,
    toWall: (utc) => utc + cached(utc),
    // The reading is close to UTC, so its own offset finds the true moment; a second pass settles clock changes.
    toUtc: (wall) => wall - cached(wall - cached(wall)),
  };
}

const fixed = (name: string, seconds: number, guessed: boolean) => clockFrom(name, guessed, () => seconds);

/**
 * How a terminal's clock is read. "UTC" (Exness and several others use it), "NY+7"
 * (GMT+2 in winter and GMT+3 in summer on the United States' clock change, which
 * most MT4 and MT5 brokers use), any IANA zone name, or "auto": zero offset is
 * UTC, 2 or 3 hours is "NY+7", anything else is taken as a fixed offset. When
 * the terminal could not measure its offset, UTC is assumed and flagged.
 */
export function resolveClock(requested: string, measured: number | null): ServerClock {
  const name = requested.trim();
  if (/^(utc|gmt|etc\/utc)$/i.test(name)) return fixed('UTC', 0, false);
  const newYork = /^NY([+-]\d{1,2})$/i.exec(name);
  if (newYork) {
    const hours = Number(newYork[1]);
    return clockFrom(`NY${newYork[1]}`, false, (utc) => zoneOffset(NEW_YORK, utc) + hours * 3600);
  }
  if (name && name.toLowerCase() !== 'auto' && validZone(name)) return clockFrom(name, false, (utc) => zoneOffset(name, utc));
  if (measured === null) return fixed('UTC', 0, true);
  if (measured === 0) return fixed('UTC', 0, false);
  if (measured === 7200 || measured === 10_800) return clockFrom('NY+7', false, (utc) => zoneOffset(NEW_YORK, utc) + 7 * 3600);
  return fixed(`UTC${measured >= 0 ? '+' : '-'}${Math.abs(measured / 3600)}`, measured, false);
}

export interface BridgeBar extends Candle {}

/** A bar from the terminal as the app keeps it: true UTC, except daily bars, which keep the server's date. */
export function toAppBar(raw: BarFields, tf: string, clock: ServerClock): BridgeBar {
  return {
    time: tf === 'D1' ? raw.time : clock.toUtc(raw.time),
    open: raw.open,
    high: raw.high,
    low: raw.low,
    close: raw.close,
    volume: raw.volume,
  };
}
