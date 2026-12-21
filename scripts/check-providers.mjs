/**
 * Checks the providers configured in .env.local with real requests and reports
 * what each one actually returns on your account. Keys, passwords and session
 * tokens are never printed. Usage: npm run check:providers
 */
import { existsSync, readFileSync } from 'node:fs';
import WebSocket from 'ws';

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) {
      // Next.js reads \$ as a plain dollar sign, so the check does the same.
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2').replace(/\\\$/g, '$');
    }
  }
}
const env = process.env;
let failures = 0;

async function check(label, run) {
  try {
    console.log(`  ok    ${label}: ${await run()}`);
  } catch (error) {
    failures += 1;
    const reason = error.cause?.code ?? error.cause?.message ?? error.message;
    console.log(`  FAIL  ${label}: ${reason}`);
  }
}

async function get(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

const age = (seconds) => {
  const minutes = Math.round((Date.now() / 1000 - seconds) / 60);
  return minutes < 120 ? `${minutes} min old` : `${Math.round(minutes / 60)} h old (normal if the market is closed)`;
};

console.log('\nBinance (crypto, no key)');
if (env.DISABLE_BINANCE === 'true') console.log('  skip  disabled by DISABLE_BINANCE');
else {
  const base = env.BINANCE_REST_URL || 'https://data-api.binance.vision';
  await check('BTCUSDT 1m candles', async () => {
    const rows = await get(`${base}/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=2`);
    return `close ${rows.at(-1)[4]}, ${age(rows.at(-1)[0] / 1000)}`;
  });
  await check('live websocket', () => new Promise((resolve, reject) => {
    if (typeof WebSocket === 'undefined') return resolve('not tested (needs Node 22+); the browser opens this itself');
    const socket = new WebSocket(`${env.NEXT_PUBLIC_BINANCE_WS_URL || 'wss://data-stream.binance.vision'}/stream?streams=btcusdt@kline_1m`);
    const timer = setTimeout(() => { socket.close(); reject(new Error('no message within 15 s')); }, 15_000);
    socket.onmessage = () => { clearTimeout(timer); socket.close(); resolve('received a price update'); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('connection failed')); };
  }));
}

/** The Deriv codes the app uses, read from the symbol catalogue itself. */
function derivCodes() {
  const source = readFileSync(new URL('../src/lib/market/symbols.ts', import.meta.url), 'utf8');
  const list = (pattern) => [...source.matchAll(pattern)].map((m) => m[1]);
  const pairs = /const FOREX_PAIRS = \[([\s\S]*?)\];/.exec(source)?.[1].match(/[A-Z]{6}/g) ?? [];
  const metals = list(/metal\('([A-Z]{6})'/g);
  const skipped = /const NOT_ON_DERIV = new Set\(\[([\s\S]*?)\]\)/.exec(source)?.[1].match(/[A-Z]{6}/g) ?? [];
  const crypto = /DERIV_CRYPTO = new Set\(\[(.*?)\]\)/.exec(source)?.[1].match(/[A-Z]+/g) ?? [];
  return {
    used: [
      ...[...pairs.filter((id) => !skipped.includes(id)), ...metals].map((id) => `frx${id}`),
      ...list(/'(OTC_[A-Z0-9]+)'/g),
      ...crypto.map((base) => `cry${base}USD`),
    ],
    skipped: skipped.map((id) => `frx${id}`),
  };
}

/** Sends one request and resolves with the first `replies` messages. */
function derivAsk(payload, replies = 1) {
  const url = env.DERIV_WS_URL || 'wss://api.derivws.com/trading/v1/options/ws/public';
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages = [];
    const finish = (error) => {
      clearTimeout(timer);
      socket.removeAllListeners('close');
      socket.close();
      if (error) reject(error);
      else resolve(messages);
    };
    const timer = setTimeout(() => finish(messages.length ? null : new Error('no reply within 20 s')), 20_000);
    socket.on('open', () => socket.send(JSON.stringify(payload)));
    socket.on('error', (error) => finish(error));
    socket.on('close', () => finish(new Error('connection closed')));
    socket.on('message', (data) => {
      const message = JSON.parse(String(data));
      if (message.error) return finish(new Error(`${message.error.code}: ${message.error.message}`));
      messages.push(message);
      if (messages.length >= replies) finish();
    });
  });
}

console.log('\nDeriv (forex, metals, index contracts, BTC and ETH; no key)');
if (env.DISABLE_DERIV === 'true') console.log('  skip  disabled by DISABLE_DERIV');
else {
  const candles = (granularity) => ({
    ticks_history: 'frxEURUSD', style: 'candles', granularity, count: 10, end: 'latest', adjust_start_time: 1,
  });
  for (const [label, seconds] of [['EURUSD 1h candles', 3600], ['EURUSD daily candles (weekly and monthly are built from these)', 86400]]) {
    await check(label, async () => {
      const [reply] = await derivAsk(candles(seconds));
      const last = reply.candles?.at(-1);
      if (!last) throw new Error('no candles returned');
      return `close ${last.close}, opened ${new Date(last.epoch * 1000).toISOString()}`;
    });
  }
  await check('live candle stream', async () => {
    try {
      const replies = await derivAsk({ ...candles(60), count: 1, subscribe: 1 }, 2);
      if (!replies.some((m) => m.msg_type === 'ohlc')) throw new Error('subscribed, but no update within 20 s');
      return 'received a price update';
    } catch (error) {
      if (String(error.message).startsWith('MarketIsClosed')) return 'not tested: the market is closed now; run again on a weekday';
      throw error;
    }
  });
  for (const code of ['frxEURUSD', 'frxXAUUSD']) {
    await check(`${code} how far back daily candles go`, async () => {
      const request = { ticks_history: code, style: 'candles', granularity: 86400, count: 5000 };
      const [reply] = await derivAsk({ ...request, end: 'latest', adjust_start_time: 1 });
      const first = reply.candles?.[0];
      if (!first) throw new Error('no candles returned');
      let oldest = first.epoch;
      let note = 'nothing older was returned';
      // Ask explicitly for anything before the first page.
      try {
        const [older] = await derivAsk({ ...request, start: 1, end: oldest - 1 });
        const earlier = (older.candles ?? []).filter((c) => c.epoch < oldest);
        if (earlier.length) {
          oldest = earlier[0].epoch;
          note = 'older pages are available';
        }
      } catch (error) {
        note = `asking for older bars answered "${error.message}"`;
      }
      return `first page ${reply.candles.length} bars; oldest ${new Date(oldest * 1000).toISOString().slice(0, 10)}; ${note}`;
    });
  }
  await check('symbol codes used by the app', async () => {
    const [reply] = await derivAsk({ active_symbols: 'brief' });
    const offered = new Set((reply.active_symbols ?? []).map((s) => s.underlying_symbol ?? s.symbol));
    if (!offered.size) throw new Error('the symbol list was empty');
    const { used, skipped } = derivCodes();
    const missing = used.filter((code) => !offered.has(code));
    const added = skipped.filter((code) => offered.has(code));
    // Not a failure: the app moves on to the next provider for missing ones.
    return [
      `${used.length - missing.length} of ${used.length} offered`,
      missing.length ? `not offered: ${missing.join(', ')}` : '',
      added.length ? `now also offered but not used by the app: ${added.join(', ')}` : '',
    ].filter(Boolean).join('; ');
  });
}

/** The Capital.com epics the app uses, read from the symbol catalogue itself. */
function capitalCodes() {
  const source = readFileSync(new URL('../src/lib/market/symbols.ts', import.meta.url), 'utf8');
  const list = (pattern) => [...source.matchAll(pattern)].map((m) => m[1]);
  const pairs = /const FOREX_PAIRS = \[([\s\S]*?)\];/.exec(source)?.[1].match(/[A-Z]{6}/g) ?? [];
  return [
    ...pairs,
    ...list(/metal\('[A-Z]{6}', '[^']*', \d+, '([A-Z0-9_]+)'/g),
    ...list(/cfd\('[A-Z0-9]+', '[^']*', '[a-z]+', \d+, '([A-Z0-9_]+)'/g),
    ...list(/crypto\('([A-Z]+)'/g).map((base) => `${base}USD`),
    ...list(/equity\('([A-Z]+)'/g),
  ];
}

console.log('\nCapital.com (forex, metals, indices, commodities, crypto, shares; your own API key)');
const missingKeys = ['CAPITAL_API_KEY', 'CAPITAL_IDENTIFIER', 'CAPITAL_API_PASSWORD'].filter((name) => !env[name]);
if (env.DISABLE_CAPITAL === 'true') console.log('  skip  disabled by DISABLE_CAPITAL');
else if (missingKeys.length) console.log(`  skip  not set: ${missingKeys.join(', ')}`);
else {
  const live = env.CAPITAL_ENV === 'live';
  const base = env.CAPITAL_API_URL || `https://${live ? '' : 'demo-'}api-capital.backend-capital.com`;
  let tokens = null;
  const read = async (path) => {
    // The published limit is 10 requests a second.
    await new Promise((resolve) => setTimeout(resolve, 150));
    return get(`${base}${path}`, { CST: tokens.cst, 'X-SECURITY-TOKEN': tokens.securityToken });
  };
  await check(`sign in (${live ? 'live' : 'demo'} account)`, async () => {
    const response = await fetch(`${base}/api/v1/session`, {
      method: 'POST',
      headers: { 'X-CAP-API-KEY': env.CAPITAL_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: env.CAPITAL_IDENTIFIER, password: env.CAPITAL_API_PASSWORD, encryptedPassword: false }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({}));
    const cst = response.headers.get('cst');
    const securityToken = response.headers.get('x-security-token');
    if (!response.ok || !cst || !securityToken) {
      throw new Error(`HTTP ${response.status} ${body.errorCode ?? ''}. Use the password you gave the API key, and check CAPITAL_ENV`);
    }
    const host = body.streamingHost ? `${body.streamingHost.replace(/\/+$/, '')}/connect` : '';
    tokens = { cst, securityToken, stream: env.CAPITAL_STREAM_URL || host || 'wss://api-streaming-capital.backend-capital.com/connect' };
    return 'session opened';
  });
  if (tokens) {
    const date = (row) => String(row?.snapshotTimeUTC ?? '').slice(0, 10);
    await check('EURUSD 1m prices', async () => {
      const { prices = [] } = await read('/api/v1/prices/EURUSD?resolution=MINUTE&max=2');
      const last = prices.at(-1);
      if (!last) throw new Error('no prices returned');
      return `bid close ${last.closePrice?.bid} at ${last.snapshotTimeUTC} UTC`;
    });
    for (const resolution of ['DAY', 'WEEK']) {
      await check(`EURUSD how far back ${resolution} prices go`, async () => {
        let { prices = [] } = await read(`/api/v1/prices/EURUSD?resolution=${resolution}&max=1000`);
        if (!prices.length) throw new Error('no prices returned');
        let oldest = date(prices[0]);
        // Steps back page by page, as the app does, for at most 30 pages.
        const span = 999 * (resolution === 'DAY' ? 86_400 : 604_800);
        for (let page = 0; page < 30; page += 1) {
          const to = Date.parse(`${oldest}T00:00:00Z`) / 1000 - 1;
          const query = new URLSearchParams({
            resolution, max: '1000',
            from: new Date(Math.max(0, to - span) * 1000).toISOString().slice(0, 19),
            to: new Date(to * 1000).toISOString().slice(0, 19),
          });
          try {
            ({ prices = [] } = await read(`/api/v1/prices/EURUSD?${query}`));
          } catch (error) {
            return `oldest ${oldest} (older pages answered: ${error.message.slice(0, 90)})`;
          }
          if (!prices.length || date(prices[0]) >= oldest) break;
          oldest = date(prices[0]);
        }
        return `oldest ${oldest}`;
      });
    }
    await check('symbol codes used by the app', async () => {
      const { markets = [] } = await read('/api/v1/markets');
      const offered = new Set(markets.map((m) => m.epic));
      if (!offered.size) throw new Error('the market list was empty');
      const used = capitalCodes();
      const missing = used.filter((code) => !offered.has(code));
      return `${markets.length} markets listed; ${used.length - missing.length} of ${used.length} built-in codes offered${missing.length ? `; not offered: ${missing.join(', ')}` : ''}`;
    });
    await check('watchlist quotes', async () => {
      // The same request the watchlist makes.
      const epics = ['EURUSD', 'GOLD', 'OIL_CRUDE'];
      const body = await read(`/api/v1/markets?epics=${epics.join(',')}`);
      const priced = [
        ...(body.marketDetails ?? []).map((m) => ({ epic: m.instrument?.epic, ...m.snapshot })),
        ...(body.markets ?? []),
      ].filter((m) => Number.isFinite(m.bid));
      if (priced.length !== epics.length) {
        throw new Error(`${priced.length} of ${epics.length} markets had a price (reply fields: ${Object.keys(body).join(', ') || 'none'})`);
      }
      return priced.map((m) => `${m.epic} ${m.bid} (${m.percentageChange}%)`).join(', ');
    });
    await check('live price stream', () => new Promise((resolve, reject) => {
      const socket = new WebSocket(tokens.stream);
      const finish = (error, text) => {
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.on('error', () => {});
        socket.close();
        if (error) reject(error);
        else resolve(text);
      };
      const seen = new Set();
      // Gold, a currency and bitcoin, so something is trading at any hour.
      const timer = setTimeout(() => finish(
        seen.size ? null : new Error('subscribed, but no price within 25 s'), `received ${[...seen].join(' and ')}`,
      ), 25_000);
      socket.on('open', () => {
        const auth = { cst: tokens.cst, securityToken: tokens.securityToken };
        const epics = ['EURUSD', 'GOLD', 'BTCUSD'];
        socket.send(JSON.stringify({ destination: 'marketData.subscribe', correlationId: '1', ...auth, payload: { epics } }));
        socket.send(JSON.stringify({ destination: 'OHLCMarketData.subscribe', correlationId: '2', ...auth, payload: { epics, resolutions: ['MINUTE'], type: 'classic' } }));
      });
      socket.on('message', (data) => {
        const message = JSON.parse(String(data));
        if (message.status && message.status !== 'OK') return finish(new Error(`${message.destination}: ${message.payload?.errorCode ?? message.status}`));
        if (message.destination === 'quote') seen.add('quotes');
        if (message.destination === 'ohlc.event') seen.add('candles');
        if (seen.size === 2) finish(null, 'received quotes and candles');
      });
      socket.on('error', (error) => finish(error));
      socket.on('close', () => finish(new Error('connection closed')));
    }));
  }
}

console.log('\nEconomic calendar (Forex Factory weekly export, no key)');
if (env.DISABLE_CALENDAR === '1') console.log('  skip  disabled by DISABLE_CALENDAR');
else {
  await check('this week’s events', async () => {
    const events = await get(env.CALENDAR_FEED_URL || 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', { 'User-Agent': 'ChartingPips calendar' });
    const usable = events.filter((e) => e.title && e.country && Number.isFinite(Date.parse(e.date)));
    if (!usable.length) throw new Error('no readable events');
    const impacts = [...new Set(usable.map((e) => e.impact))].join(', ');
    return `${usable.length} events; impact values: ${impacts}`;
  });
}

console.log('\nNews (Federal Reserve and ECB feeds need no key; Finnhub and Marketaux need one)');
if (env.DISABLE_NEWS === '1') console.log('  skip  disabled by DISABLE_NEWS');
else {
  const text = async (url) => {
    const response = await fetch(url, { headers: { 'User-Agent': 'ChartingPips news' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  };
  for (const [label, url] of [
    ['Federal Reserve press feed', env.FED_RSS_URL || 'https://www.federalreserve.gov/feeds/press_all.xml'],
    ['ECB press feed', env.ECB_RSS_URL || 'https://www.ecb.europa.eu/rss/press.html'],
  ]) {
    await check(label, async () => {
      const xml = await text(url);
      const count = (xml.match(/<(item|entry)[\s>]/gi) ?? []).length;
      if (!count) throw new Error('no <item> or <entry> found; the feed format may have changed');
      return `${count} items`;
    });
  }
  if (!env.FINNHUB_API_KEY) console.log('  skip  Finnhub: FINNHUB_API_KEY not set');
  else {
    await check('Finnhub forex news', async () => {
      const rows = await get(`${env.FINNHUB_API_URL || 'https://finnhub.io/api/v1'}/news?category=forex`, { 'X-Finnhub-Token': env.FINNHUB_API_KEY });
      if (!Array.isArray(rows)) throw new Error('unexpected reply');
      return `${rows.length} stories, newest ${rows[0] ? age(rows[0].datetime) : 'n/a'}`;
    });
  }
  if (!env.MARKETAUX_API_TOKEN) console.log('  skip  Marketaux: MARKETAUX_API_TOKEN not set');
  else {
    await check('Marketaux search', async () => {
      const reply = await get(`${env.MARKETAUX_API_URL || 'https://api.marketaux.com/v1'}/news/all?${new URLSearchParams({ api_token: env.MARKETAUX_API_TOKEN, search: 'euro | dollar', language: 'en', limit: '3' })}`);
      return `${reply.data?.length ?? 0} stories (free plan: 3 per request, 100 requests a day)`;
    });
  }
}

console.log('\nBiQuote (forex, gold, indices, crypto; no key)');
if (env.DISABLE_BIQUOTE === 'true') console.log('  skip  disabled by DISABLE_BIQUOTE');
else {
  const base = (env.BIQUOTE_API_URL || 'https://biquote.io').replace(/\/$/, '');
  await check('EURUSD quote', async () => {
    const q = await get(`${base}/api/EURUSD`);
    return `mid ${q.mid}, state ${q.marketState}, stale ${q.stale}`;
  });
  await check('EURUSD 1h candles', async () => {
    const r = await get(`${base}/api/EURUSD/ohlc?interval=1h&limit=1000`);
    const bars = r.bars ?? [];
    const times = bars.map((b) => Date.parse(b.openTime)).filter(Number.isFinite);
    return `${bars.length} bars, oldest ${new Date(Math.min(...times)).toISOString()} (BiQuote keeps a rolling window)`;
  });
  await check('live markets list', async () => {
    const rows = await get(`${base}/api/symbols?liveOnly=true`);
    const list = Array.isArray(rows) ? rows : Object.values(rows).find(Array.isArray) ?? [];
    return `${list.length} markets quoting, e.g. ${list.slice(0, 5).map((m) => m.name).join(', ')}`;
  });
}

console.log('\nFastForex (forex and metals; key needed)');
if (env.DISABLE_FASTFOREX === 'true') console.log('  skip  disabled by DISABLE_FASTFOREX');
else if (!env.FASTFOREX_API_KEY) console.log('  skip  FASTFOREX_API_KEY not set');
else {
  const base = (env.FASTFOREX_API_URL || 'https://api.fastforex.io').replace(/\/$/, '');
  const headers = { 'X-API-KEY': env.FASTFOREX_API_KEY };
  await check('EURUSD bid/ask (Extra or Premium plan)', async () => {
    const q = (await get(`${base}/fx/quote?pairs=EURUSD`, headers)).quotes?.EURUSD;
    return `bid ${q?.bid} ask ${q?.ask}`;
  });
  await check('EURUSD hourly candles (Premium plan)', async () => {
    const r = await get(`${base}/fx/ohlc/time-series?pair=EURUSD&interval=PT1H&limit=100&end=${Date.now()}&dtmfmt=TSP`, headers);
    return `${r.results?.length ?? 0} bars, newest close ${r.results?.at(-1)?.c}`;
  });
  await check('XAUUSD bid/ask (Premium plan)', async () => {
    const q = (await get(`${base}/metals/quote?instruments=XAUUSD`, headers)).quotes?.XAUUSD;
    return `bid ${q?.bid} ask ${q?.ask}`;
  });
  await check('pair list (Extra or Premium plan)', async () => {
    const r = await get(`${base}/fx/pairs`, headers);
    return `${Object.keys(r.pairs ?? {}).length} pairs`;
  });
  await check('live websocket', () => new Promise((resolve, reject) => {
    const socket = new WebSocket(env.FASTFOREX_WS_URL || 'wss://fastforex.wsdx.io');
    const timer = setTimeout(() => { socket.close(); reject(new Error('no price within 20 s (normal if the market is closed)')); }, 20_000);
    socket.on('open', () => socket.send(JSON.stringify({ op: 'auth', key: env.FASTFOREX_API_KEY })));
    socket.on('message', (data) => {
      const m = JSON.parse(String(data));
      if (m.op === 'auth' && m.status === 200) socket.send(JSON.stringify({ op: 'subscribe', stream: 'fx1s', pairs: ['EURUSD'] }));
      else if (m.op === 'price') { clearTimeout(timer); socket.close(); resolve(`EURUSD bid ${m.bid}`); }
      else if (m.status >= 400) { clearTimeout(timer); socket.close(); reject(new Error(`${m.status} ${m.message ?? ''}`)); }
    });
    socket.on('error', () => { clearTimeout(timer); reject(new Error('connection failed')); });
  }));
}

console.log('\nSupabase (accounts and cloud saving)');
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) console.log('  skip  not configured; the app runs in guest mode');
else {
  await check('database migration', async () => {
    const rows = await get(`${url}/rest/v1/plans?select=id`, { apikey: key });
    if (!rows.length) throw new Error('plans table is empty; run supabase/migrations/0001_foundation.sql');
    return `${rows.length} plans found`;
  });
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll configured checks passed.');
process.exit(failures ? 1 : 0);
