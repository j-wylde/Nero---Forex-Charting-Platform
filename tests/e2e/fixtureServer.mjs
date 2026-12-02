/**
 * Local stand-in for the Binance, Deriv and Capital.com APIs and the calendar
 * feed, used only by the browser test. Prices are a deterministic formula, NOT market data.
 * The application contains no code path that generates prices.
 */
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const noise = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/** Holding the clock keeps prices, and so the price scale, still while a test aims the mouse. */
let heldAt = null;
export const holdClock = (held) => (heldAt = held ? Date.now() / 1000 : null);
const clock = () => heldAt ?? Date.now() / 1000;

export function price(time, base) {
  const wave = (period, size) => Math.sin(time / period) * size;
  const wobble = (noise(Math.floor(time / 900)) - 0.5) * 0.002 + (noise(Math.floor(time / 60)) - 0.5) * 0.0008;
  return base * (1 + wave(500_000, 0.03) + wave(90_000, 0.012) + wave(17_000, 0.005) + wave(3_100, 0.0016) + wobble);
}

export function candle(time, step, base) {
  const open = price(time, base);
  const now = clock();
  const close = price(Math.min(time + step, now), base);
  const reach = base * 0.0006 * Math.sqrt(step / 300);
  return {
    time,
    open,
    close,
    high: Math.max(open, close) + noise(time) * reach,
    low: Math.min(open, close) - noise(time + 1) * reach,
    volume: Math.round(50 + noise(time + 2) * 900),
  };
}

const BINANCE = { '1s': 1, '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '8h': 28800, '12h': 43200, '1d': 86400, '1w': 604800, '1M': 2592000 };
const CAPITAL = { MINUTE: 60, MINUTE_5: 300, MINUTE_15: 900, MINUTE_30: 1800, HOUR: 3600, HOUR_4: 14400, DAY: 86400, WEEK: 604800 };
const BASES = { BTCUSDT: 64000, ETHUSDT: 3100, SOLUSDT: 150, EURUSD: 1.085, GBPUSD: 1.27, USDJPY: 151, EURJPY: 163, XAUUSD: 2650, GOLD: 2650, US100: 20500 };
const baseOf = (code) => BASES[code] ?? BASES[code.replace(/^(frx|cry)/, '')] ?? 100;

/** How far back the stand-in brokers' daily history goes. */
export const HISTORY_FROM = Date.UTC(2019, 0, 1) / 1000;

const CAPITAL_EPICS = [
  'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'NZDUSD', 'USDCAD', 'EURGBP', 'EURJPY', 'GBPJPY',
  'GOLD', 'SILVER', 'US30', 'US100', 'US500', 'DE40', 'OIL_CRUDE', 'OIL_BRENT', 'BTCUSD', 'ETHUSD', 'AAPL', 'TSLA',
];
/** Listed, but refused when its prices are asked for. */
const NO_PRICES = new Set(['AAPL']);
const DERIV_CODES = [
  ...['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'NZDUSD', 'USDCAD', 'EURGBP', 'EURJPY', 'GBPJPY', 'XAUUSD', 'XAGUSD'].map((c) => `frx${c}`),
  'OTC_NDX', 'OTC_DJI', 'cryBTCUSD', 'cryETHUSD',
];

function series(step, count, endExclusive) {
  const newest = Math.floor((endExclusive - 1e-3) / step) * step;
  return Array.from({ length: count }, (_, i) => newest - (count - 1 - i) * step);
}

/** Answers one Deriv message; returns a function that stops any stream it started. */
export function derivReply(request, send) {
  const reply = (body) => send(JSON.stringify({ req_id: request.req_id, ...body }));
  if (request.ping) return reply({ msg_type: 'ping' });
  if (request.active_symbols) {
    return reply({ msg_type: 'active_symbols', active_symbols: DERIV_CODES.map((code) => ({
      underlying_symbol: code, underlying_symbol_name: code.replace(/^(frx|cry|OTC_)/, ''),
      market: code.startsWith('cry') ? 'cryptocurrency' : code.startsWith('OTC') ? 'indices' : 'forex', pip_size: 0.00001,
    })) });
  }
  if (request.ticks) {
    const base = baseOf(request.ticks);
    const tick = () => {
      const quote = price(clock(), base);
      reply({ msg_type: 'tick', subscription: { id: `t-${request.ticks}` }, tick: { symbol: request.ticks, epoch: Math.floor(clock()), quote, bid: quote - base * 0.00005, ask: quote + base * 0.00005 } });
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }
  if (!request.ticks_history) return;
  const step = request.granularity;
  const base = baseOf(request.ticks_history);
  const end = request.end === 'latest' ? clock() : Number(request.end);
  const row = (t) => { const c = candle(t, step, base); return { epoch: t, open: c.open, high: c.high, low: c.low, close: c.close }; };
  reply({ msg_type: 'candles', candles: series(step, request.count, end).filter((t) => t >= HISTORY_FROM).map(row), ...(request.subscribe ? { subscription: { id: `c-${request.ticks_history}` } } : {}) });
  if (!request.subscribe) return;
  const timer = setInterval(() => {
    const { epoch, ...bar } = row(Math.floor(clock() / step) * step);
    reply({ msg_type: 'ohlc', subscription: { id: `c-${request.ticks_history}` }, ohlc: { ...Object.fromEntries(Object.entries(bar).map(([k, v]) => [k, String(v)])), open_time: epoch, epoch: Math.floor(clock()), granularity: step } });
  }, 500);
  return () => clearInterval(timer);
}

/** Invented events around the present, in the calendar feed's format. */
function calendar() {
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const event = (hours, country, impact, title) =>
    ({ title, country, impact, date: new Date(hour + hours * 3_600_000).toISOString(), forecast: '0.3%', previous: '0.2%' });
  return [
    event(-26, 'EUR', 'Low', 'Test low-impact release'),
    event(-2, 'USD', 'Medium', 'Test medium-impact release'),
    event(3, 'USD', 'High', 'Test high-impact release'),
    event(5, 'JPY', 'High', 'Test yen release'),
    event(27, 'GBP', 'Holiday', 'Test holiday'),
  ];
}

/** Invented stories in the news providers' formats, dated around the present. */
function newsFixtures(base = '') {
  const minutes = (m) => Date.now() - m * 60_000;
  const rss = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Test feed</title>${items.map(([title, link, m, text]) =>
    `<item><title><![CDATA[${title}]]></title><link>${link}</link><description><![CDATA[<p>${text}</p>]]></description><pubDate>${new Date(minutes(m)).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
  return {
    fed: rss([['Test Fed statement on policy', `${base}/articles/fed`, 30, 'The committee kept rates unchanged &amp; said so.']]),
    ecb: rss([['Test ECB press release', 'https://ecb.example/release', 90, 'Monetary policy decisions.']]),
    finnhub: [
      { id: 101, datetime: Math.floor(minutes(5) / 1000), headline: 'EUR/USD edges higher ahead of the ECB', summary: 'The euro firmed against the dollar as traders waited for the ECB.', url: 'https://news.example/eurusd', source: 'Test Wire', image: '', related: '' },
      { id: 102, datetime: Math.floor(minutes(8) / 1000), headline: 'Oil jumps on supply worries', summary: 'Unrelated to the pair.', url: 'https://news.example/oil', source: 'Test Wire', image: '', related: '' },
      { id: 103, datetime: Math.floor(minutes(240) / 1000), headline: 'Dollar index slips as Fed minutes land', summary: '', url: 'https://news.example/dxy', source: 'Test Desk', image: '', related: 'DXY' },
    ],
  };
}

/** Streams quotes and bars the way Capital.com's price stream does. */
function capitalSocket(socket, log) {
  const timers = new Map();
  const send = (destination, payload) => socket.readyState === 1 && socket.send(JSON.stringify({ status: 'OK', destination, payload }));
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    log.push(`capital ${message.destination} ${JSON.stringify(message.payload ?? {})}`);
    const epic = message.payload?.epics?.[0];
    const key = `${message.destination.split('.')[0]}|${epic}|${message.payload?.resolutions?.[0]}`;
    if (message.destination === 'ping') return send('ping', {});
    if (message.destination.endsWith('.unsubscribe')) {
      clearInterval(timers.get(key));
      return timers.delete(key);
    }
    send(message.destination, {});
    const base = baseOf(epic);
    const tick = message.destination === 'marketData.subscribe'
      ? () => {
          const bid = price(clock(), base);
          send('quote', { epic, bid, ofr: bid + base * 0.0001, timestamp: Math.floor(clock() * 1000) });
        }
      : () => {
          const resolution = message.payload.resolutions[0];
          const step = CAPITAL[resolution];
          const t = Math.floor(clock() / step) * step;
          const c = candle(t, step, base);
          send('ohlc.event', { epic, resolution, priceType: 'bid', t: t * 1000, o: c.open, h: c.high, l: c.low, c: c.close });
        };
    clearInterval(timers.get(key));
    timers.set(key, setInterval(tick, 500));
    tick();
  });
  socket.on('close', () => timers.forEach(clearInterval));
}

export function startFixtureServer(port) {
  const log = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://fixture');
    log.push(url.pathname + url.search);
    const json = (body) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const now = clock();

    if (url.pathname === '/api/v3/klines') {
      const step = BINANCE[url.searchParams.get('interval')];
      const end = url.searchParams.has('endTime') ? (Number(url.searchParams.get('endTime')) + 1) / 1000 : now;
      const base = baseOf(url.searchParams.get('symbol'));
      return json(series(step, Number(url.searchParams.get('limit')), end).map((t) => {
        const c = candle(t, step, base);
        return [t * 1000, String(c.open), String(c.high), String(c.low), String(c.close), String(c.volume)];
      }));
    }
    if (url.pathname === '/api/v3/ticker/24hr') {
      return json(JSON.parse(url.searchParams.get('symbols')).map((symbol) => {
        const last = price(now, baseOf(symbol));
        const before = price(now - 86400, baseOf(symbol));
        return { symbol, lastPrice: String(last), priceChange: String(last - before), priceChangePercent: String(((last - before) / before) * 100), bidPrice: String(last * 0.99999), askPrice: String(last * 1.00001) };
      }));
    }
    if (url.pathname === '/api/v1/session') {
      response.writeHead(200, { 'Content-Type': 'application/json', CST: 'fixture-cst', 'X-SECURITY-TOKEN': 'fixture-token' });
      return response.end('{}');
    }
    if (url.pathname === '/api/v1/markets') {
      const epics = url.searchParams.get('epics')?.split(',');
      const quote = (epic) => {
        const base = baseOf(epic);
        const bid = price(now, base);
        const change = bid - price(now - 86400, base);
        return { bid, offer: bid + base * 0.0001, netChange: change, percentageChange: (change / bid) * 100 };
      };
      const tick = (epic) => (baseOf(epic) > 50 ? 0.01 : 0.00001);
      // As Capital.com does: details by epic, flat rows for the full list.
      if (epics) {
        return json({ marketDetails: epics.filter((epic) => CAPITAL_EPICS.includes(epic)).map((epic) => ({
          instrument: { epic, name: epic, type: 'CURRENCIES' }, dealingRules: {}, snapshot: quote(epic),
        })) });
      }
      return json({ markets: CAPITAL_EPICS.map((epic) => (
        { epic, instrumentName: epic, instrumentType: 'CURRENCIES', tickSize: tick(epic), ...quote(epic) }
      )) });
    }
    const prices = /^\/api\/v1\/prices\/([A-Za-z0-9_.-]+)$/.exec(url.pathname);
    if (prices) {
      const missing = (errorCode) => {
        response.writeHead(404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ errorCode }));
      };
      if (NO_PRICES.has(prices[1])) return missing('error.not-found.epic');
      const step = CAPITAL[url.searchParams.get('resolution')];
      const date = (name) => (url.searchParams.has(name) ? Date.parse(`${url.searchParams.get(name)}Z`) / 1000 : null);
      const to = date('to') ?? now;
      const from = Math.max(date('from') ?? 0, HISTORY_FROM);
      const rows = series(step, Number(url.searchParams.get('max')), to + 1).filter((t) => t >= from).map((t) => {
        const c = candle(t, step, baseOf(prices[1]));
        const both = (v) => ({ bid: v, ask: v + baseOf(prices[1]) * 0.0001 });
        return { snapshotTimeUTC: new Date(t * 1000).toISOString().slice(0, 19), openPrice: both(c.open), highPrice: both(c.high), lowPrice: both(c.low), closePrice: both(c.close), lastTradedVolume: c.volume };
      });
      return rows.length ? json({ prices: rows }) : missing('error.prices.not-found');
    }
    if (url.pathname === '/calendar.json') return json(calendar());
    if (url.pathname === '/fed.xml' || url.pathname === '/ecb.xml') {
      response.writeHead(200, { 'Content-Type': 'application/rss+xml' });
      return response.end(newsFixtures(`http://${request.headers.host}`)[url.pathname.slice(1, 4)]);
    }
    if (url.pathname === '/finnhub/news') return json(newsFixtures().finnhub);
    if (url.pathname === '/articles/fed') {
      const paragraph = (n) => `<p>Paragraph ${n}: the committee decided to keep the target range unchanged and said that it would continue to assess incoming data, the evolving outlook and the balance of risks before any change. Members noted that inflation remained somewhat elevated while labour market conditions stayed solid.</p>`;
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end(`<!doctype html><html><head><title>Test Fed statement on policy</title></head><body><nav><a href="/">Home</a><a href="/x">Other</a></nav><article><h1>Test Fed statement on policy</h1><p class="byline">By Test Desk</p>${[1, 2, 3, 4, 5].map(paragraph).join('')}<h2>Implementation note</h2>${paragraph(6)}<script>alert(1)</script></article><footer>Subscribe to our newsletter</footer></body></html>`);
    }
    response.writeHead(404);
    response.end();
  });
  const deriv = new WebSocketServer({ server }); // also serves Capital.com's stream
  deriv.on('connection', (socket, request) => {
    if (request.url.startsWith('/connect')) return capitalSocket(socket, log);
    const stops = [];
    socket.on('message', (raw) => {
      const request = JSON.parse(String(raw));
      log.push(`deriv ${JSON.stringify(request)}`);
      const stop = derivReply(request, (data) => socket.readyState === 1 && socket.send(data));
      if (typeof stop === 'function') stops.push(stop);
    });
    socket.on('close', () => stops.forEach((stop) => stop()));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, log })));
}
