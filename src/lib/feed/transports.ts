import {
  candleRequest, DERIV_WS_URL, parseDerivCandles, parseDerivMessage, parseDerivOhlc, parseDerivTick,
} from '@/lib/market/deriv/protocol';
import { isValidCandle } from '@/lib/market/candles';
import type { Candle, Tick } from '@/lib/market/types';

export interface LiveHandlers {
  onOpen(): void;
  onBar(bar: Candle): void;
  onTick(tick: Tick): void;
  onAlive(): void;
  /** The provider says this market is not trading, so there is nothing to stream. */
  onMarketClosed?(): void;
  /** The connection is gone; the caller decides whether to reconnect. */
  onDrop(): void;
}

export type Connect = (handlers: LiveHandlers) => () => void;

const BINANCE_WS =
  process.env.NEXT_PUBLIC_BINANCE_WS_URL || 'wss://data-stream.binance.vision';

const DERIV_WS = process.env.NEXT_PUBLIC_DERIV_WS_URL || DERIV_WS_URL;
/** Deriv drops connections that send nothing for two minutes. */
const DERIV_PING_MS = 30_000;

export type SocketLike = Pick<WebSocket, 'close'> & Partial<Pick<WebSocket, 'send'>> & {
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
};

/** Parses a combined-stream message into a bar or a best bid/ask update. */
export function parseBinanceMessage(
  raw: string,
): { bar: Candle } | { book: { bid: number; ask: number } } | null {
  try {
    const { data } = JSON.parse(raw) as { data?: Record<string, any> };
    if (!data) return null;
    if (data.e === 'kline') {
      const k = data.k;
      return {
        bar: {
          time: Math.floor(k.t / 1000),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
        },
      };
    }
    if (data.b !== undefined && data.a !== undefined) {
      return { book: { bid: Number(data.b), ask: Number(data.a) } };
    }
    return null;
  } catch {
    return null;
  }
}

export function binanceTransport(
  symbol: string,
  interval: string,
  create: (url: string) => SocketLike = (url) => new WebSocket(url),
): Connect {
  const name = symbol.toLowerCase();
  const url = `${BINANCE_WS}/stream?streams=${name}@kline_${interval}/${name}@bookTicker`;
  return (handlers) => {
    const socket = create(url);
    let done = false;
    let lastBook = 0;
    const drop = () => {
      if (done) return;
      done = true;
      socket.close();
      handlers.onDrop();
    };
    socket.onopen = () => handlers.onOpen();
    socket.onmessage = (event) => {
      const parsed = parseBinanceMessage(String(event.data));
      if (!parsed) return;
      handlers.onAlive();
      if ('bar' in parsed) handlers.onBar(parsed.bar);
      else if (Date.now() - lastBook > 250) {
        // Book updates arrive far faster than a screen can show them.
        lastBook = Date.now();
        const { bid, ask } = parsed.book;
        handlers.onTick({ time: 0, price: Number.NaN, bid, ask });
      }
    };
    socket.onclose = drop;
    socket.onerror = drop;
    return () => {
      done = true;
      socket.close();
    };
  };
}

/**
 * Live candles straight from Deriv, at the provider interval (seconds). The
 * caller rolls them up for larger timeframes. A second subscription supplies
 * best bid and ask where Deriv sends them.
 */
export function derivTransport(
  symbol: string,
  interval: string,
  create: (url: string) => SocketLike = (url) => new WebSocket(url),
): Connect {
  const granularity = Number(interval);
  const CANDLES = 1;
  const TICKS = 2;
  return (handlers) => {
    const socket = create(DERIV_WS);
    let done = false;
    let ping: ReturnType<typeof setInterval> | null = null;
    const close = () => {
      done = true;
      if (ping) clearInterval(ping);
      socket.close();
    };
    const drop = () => {
      if (done) return;
      close();
      handlers.onDrop();
    };
    const send = (payload: object) => socket.send?.(JSON.stringify(payload));
    const bar = (candle: Candle | null | undefined) => {
      if (candle && isValidCandle(candle)) handlers.onBar(candle);
    };

    socket.onopen = () => {
      if (done) return;
      send({ ...candleRequest({ symbol, granularity, count: 1, subscribe: true }), req_id: CANDLES });
      send({ ticks: symbol, subscribe: 1, req_id: TICKS });
      ping = setInterval(() => send({ ping: 1 }), DERIV_PING_MS);
      handlers.onOpen();
    };
    socket.onmessage = (event) => {
      if (done) return;
      const message = parseDerivMessage(String(event.data));
      if (!message) return;
      if (message.error) {
        // Without bid and ask the chart still works, so only candle errors count.
        if (message.req_id !== CANDLES) return;
        if (message.error.code === 'MarketIsClosed' && handlers.onMarketClosed) {
          close();
          handlers.onMarketClosed();
        } else drop();
        return;
      }
      if (message.msg_type === 'candles') {
        handlers.onAlive();
        bar(parseDerivCandles(message.candles).at(-1));
      } else if (message.msg_type === 'ohlc') {
        handlers.onAlive();
        bar(parseDerivOhlc(message.ohlc));
      } else if (message.msg_type === 'tick') {
        const tick = parseDerivTick(message.tick);
        // Prices come from the candle stream; ticks only move the quote lines.
        if (tick) handlers.onTick({ time: tick.time, price: Number.NaN, bid: tick.bid, ask: tick.ask });
      }
    };
    socket.onclose = drop;
    socket.onerror = drop;
    return close;
  };
}

/** A keyed broker's stream, relayed by this app's server. */
export function sseTransport(
  symbol: string,
  interval: string,
  create: (url: string) => EventSource = (url) => new EventSource(url),
): Connect {
  const url = `/api/market/stream?${new URLSearchParams({ symbol, interval })}`;
  return (handlers) => {
    const events = create(url);
    let done = false;
    events.onopen = () => handlers.onOpen();
    events.onmessage = (event) => {
      handlers.onAlive();
      try {
        const data = JSON.parse(event.data) as { bar?: Candle; tick?: Tick };
        if (data.bar && isValidCandle(data.bar)) handlers.onBar(data.bar);
        else if (data.tick) handlers.onTick(data.tick);
      } catch {
        // A malformed event is skipped; the periodic reconcile covers it.
      }
    };
    events.addEventListener('heartbeat', () => handlers.onAlive());
    events.onerror = () => {
      if (done) return;
      done = true;
      events.close();
      handlers.onDrop();
    };
    return () => {
      done = true;
      events.close();
    };
  };
}
