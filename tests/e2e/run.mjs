/**
 * Browser test of the production build. Run `npm run build` first.
 * Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { candle, derivReply, holdClock, startFixtureServer } from './fixtureServer.mjs';
import { chartExtras } from './extras.mjs';
import { drawingTools } from './tools.mjs';
import { newFeatures } from './features.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = 'http://127.0.0.1:3100';
const FIXTURE = 'http://127.0.0.1:3199';
const PASSWORD = 'e2e-password';
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });

const fixture = await startFixtureServer(3199);
const app = spawn('node_modules/.bin/next', ['start', '-p', '3100', '-H', '127.0.0.1'], {
  env: {
    ...process.env, NODE_ENV: 'production', SITE_ACCESS_PASSWORD: PASSWORD, BINANCE_REST_URL: FIXTURE,
    DERIV_WS_URL: FIXTURE.replace('http', 'ws'),
    CAPITAL_API_URL: FIXTURE, CAPITAL_STREAM_URL: `${FIXTURE.replace('http', 'ws')}/connect`,
    CAPITAL_API_KEY: 'fixture-key', CAPITAL_IDENTIFIER: 'fixture@example.com', CAPITAL_API_PASSWORD: 'fixture-password', CAPITAL_ENV: 'demo',
    CALENDAR_FEED_URL: `${FIXTURE}/calendar.json`,
    FINNHUB_API_KEY: 'fixture-finnhub', FINNHUB_API_URL: `${FIXTURE}/finnhub`,
    NEWS_ALLOW_PRIVATE: '1',
    FED_RSS_URL: `${FIXTURE}/fed.xml`, ECB_RSS_URL: `${FIXTURE}/ecb.xml`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
app.stdout.on('data', (d) => (serverLog += d));
app.stderr.on('data', (d) => (serverLog += d));
for (let i = 0; ; i += 1) {
  try { await fetch(APP); break; } catch { if (i > 100) throw new Error(`app did not start\n${serverLog}`); await new Promise((r) => setTimeout(r, 200)); }
}

const browser = await chromium.launch();
const problems = [];
const passed = [];
const step = async (name, run) => {
  try { await run(); passed.push(name); console.log(`  ok  ${name}`); }
  catch (error) {
    console.log(`FAIL  ${name}\n      ${error.message.split('\n').slice(0, 8).join('\n      ')}`);
    problems.push(name);
    const page = browser.contexts().at(-1)?.pages().at(-1);
    if (page) {
      console.log(`      status: ${await page.locator('[data-testid=data-status]').allTextContents().catch(() => '')}`);
      await page.screenshot({ path: `${OUT}/failed-${problems.length}.png` }).catch(() => {});
    }
  }
};

let socketCount = 0;
const sockets = new Set();
async function open(options) {
  const context = await browser.newContext({ httpCredentials: { username: 'me', password: PASSWORD }, timezoneId: 'Africa/Lagos', acceptDownloads: true, ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/status of (404|422|429|502|503)/.test(m.text()) && problems.push(`console: ${m.text()}`));
  await page.routeWebSocket(/data-stream\.binance\.vision/, (ws) => {
    socketCount += 1;
    sockets.add(ws);
    const [, symbol, interval] = /streams=([a-z0-9]+)@kline_([0-9a-zA-Z]+)/.exec(ws.url());
    const size = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[interval.at(-1)] * parseInt(interval, 10);
    const base = symbol === 'ethusdt' ? 3100 : 64000;
    const send = () => {
      const t = Math.floor(Date.now() / 1000 / size) * size;
      const c = candle(t, size, base);
      ws.send(JSON.stringify({ data: { e: 'kline', k: { t: t * 1000, o: String(c.open), h: String(c.high), l: String(c.low), c: String(c.close), v: String(c.volume) } } }));
      ws.send(JSON.stringify({ data: { u: 1, b: String(c.close * 0.99999), a: String(c.close * 1.00001) } }));
    };
    const timer = setInterval(send, 500);
    send();
    ws.onClose(() => { clearInterval(timer); sockets.delete(ws); });
  });
  await page.routeWebSocket(/api\.derivws\.com/, (ws) => {
    const stops = [];
    ws.onMessage((raw) => {
      const stop = derivReply(JSON.parse(raw), (data) => ws.send(data));
      if (typeof stop === 'function') stops.push(stop);
    });
    ws.onClose(() => stops.forEach((stop) => stop()));
  });
  return { context, page };
}

/** Screenshots are labelled so test prices can never be mistaken for a market. */
async function shot(page, name) {
  await page.evaluate(() => {
    const tag = document.createElement('div');
    tag.id = 'fixture-tag';
    tag.textContent = 'TEST DATA — generated prices, not a real market';
    tag.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99;background:#b4232f;color:#fff;font:600 12px sans-serif;padding:3px 10px;border-radius:3px;white-space:nowrap';
    (document.querySelector('dialog[open]') ?? document.body).appendChild(tag);
  });
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await page.evaluate(() => document.getElementById('fixture-tag')?.remove());
}

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('forexcharts.workspace')).state);
const status = (page) => page.getByTestId('data-status');
const expectStatus = (page, pattern) => page.waitForFunction(
  (source) => new RegExp(source).test(document.querySelector('[data-testid=data-status]')?.textContent ?? ''), pattern.source, { timeout: 15_000 });
const clickChart = async (page, fx, fy) => {
  const box = await page.getByTestId('chart').boundingBox();
  const at = { x: box.x + box.width * fx, y: box.y + box.height * fy };
  await page.mouse.click(at.x, at.y);
  return at;
};
const addIndicator = async (page, name) => {
  await page.getByRole('button', { name: 'Indicators' }).click();
  await page.getByRole('textbox', { name: 'Search indicators' }).fill(name);
  await page.locator('dialog button', { hasText: name }).first().click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
};
/** Picks the first match, or the named broker's listing of it. */
const pickSymbol = async (page, query, broker) => {
  await page.getByRole('button', { name: 'Search symbols' }).click();
  await page.getByRole('textbox', { name: 'Search markets' }).fill(query);
  if (broker) await page.locator(`dialog button[data-symbol="${broker}:${query}"]`).click();
  else await page.keyboard.press('Enter');
};
const chooseTool = async (page, group, tool) => {
  await page.getByRole('button', { name: `${group} tools` }).click();
  await page.getByRole('button', { name: tool, exact: true }).click();
};
/** Counts pixels near a colour in the main price pane, proving candles painted. */
const paintedPixels = (page) => page.evaluate(() => {
  let hits = 0;
  for (const canvas of document.querySelectorAll('[data-testid=chart] canvas')) {
    if (canvas.width < 400 || canvas.height < 100) continue;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < data.length; i += 16) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if ((Math.abs(r - 34) < 12 && Math.abs(g - 171) < 12 && Math.abs(b - 148) < 12) || (Math.abs(r - 240) < 12 && Math.abs(g - 82) < 12 && Math.abs(b - 97) < 12)) hits += 1;
    }
  }
  return hits;
});

const { context, page } = await open({ viewport: { width: 1440, height: 860 } });

await step('site password protects the app and the data API', async () => {
  assert.equal((await fetch(APP)).status, 401);
  assert.equal((await fetch(`${APP}/api/market/candles?symbol=EURUSD&tf=1h`)).status, 401);
});

await step('loads history, paints candles and goes live', async () => {
  await page.goto(APP);
  await expectStatus(page, /Live · Binance BTCUSDT/);
  await page.getByTestId('ohlc').waitFor();
  await page.waitForTimeout(500);
  assert.ok((await paintedPixels(page)) > 200, 'no candle pixels');
});

await step('live updates change the last price', async () => {
  const before = await page.getByTestId('ohlc').textContent();
  await page.waitForFunction((b) => document.querySelector('[data-testid=ohlc]').textContent !== b, before, { timeout: 8000 });
});

await step('shows a dropped stream and reconnects by itself', async () => {
  const before = socketCount;
  await page.evaluate(() => {
    window.__statuses = [];
    new MutationObserver(() => window.__statuses.push(document.querySelector('[data-testid=data-status]')?.textContent))
      .observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  for (const ws of [...sockets]) { sockets.delete(ws); await ws.close({ code: 1012 }); }
  await page.waitForFunction(() => window.__statuses.some((s) => /Reconnecting/.test(s ?? '')), null, { timeout: 8000 });
  await expectStatus(page, /Live · Binance/);
  assert.ok(socketCount > before, 'no new socket');
});

await step('watchlist shows quotes and dashes for unconfigured markets', async () => {
  const panel = page.getByRole('complementary', { name: 'Market panel' });
  await panel.locator('li', { hasText: 'ETHUSD' }).getByText('%').waitFor();
  await panel.locator('li', { hasText: 'EURUSD' }).getByText('%').waitFor();
});

await step('adds indicators in overlay and separate panes', async () => {
  for (const name of ['Exponential Moving Average', 'Volume', 'Sessions & Kill Zones', 'Previous Day', 'Relative Strength Index', 'Traders Dynamic Index']) await addIndicator(page, name);
  for (const label of ['EMA 20', 'Vol 20', 'Kill Zones', 'PDH/PDL', 'RSI 14', 'TDI 13 2 7 34 1.6185']) {
    await page.getByRole('button', { name: `Settings for ${label}`, exact: true }).waitFor();
  }
  await page.waitForTimeout(600);
  await shot(page, '01-indicators');
});

await step('changes indicator parameters', async () => {
  await page.getByRole('button', { name: 'Settings for EMA 20' }).click();
  await page.getByRole('spinbutton', { name: 'Length' }).fill('50');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Settings for EMA 50' }).waitFor();
});

await step('every indicator renders without errors', async () => {
  const before = await stored(page);
  const errors = problems.length;
  await page.getByRole('button', { name: 'Indicators' }).click();
  const rows = page.locator('dialog section button');
  const count = await rows.count();
  assert.ok(count >= 30, `only ${count} indicators`);
  for (let i = 0; i < count; i += 1) await rows.nth(i).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.waitForTimeout(1500);
  const after = await stored(page);
  assert.equal(problems.length, errors, problems.slice(errors).join('\n'));
  assert.ok(after.chart.indicators.length >= Math.min(25, before.chart.indicators.length + 1));
  // Back to the previous set.
  for (let i = after.chart.indicators.length - before.chart.indicators.length; i > 0; i -= 1) await page.keyboard.press('Control+z');
  assert.equal((await stored(page)).chart.indicators.length, before.chart.indicators.length);
});

await step('the remaining indicators beyond the plan limit also render', async () => {
  const saved = (await stored(page)).chart.indicators;
  for (const name of ['Money Flow Index', 'Chaikin', 'Fair Value Gaps', 'VWAP (daily)', 'Previous Week', 'Previous Month', 'Ichimoku', 'Supertrend', 'Bollinger', 'Parabolic', 'Alligator']) await addIndicator(page, name);
  await page.waitForTimeout(800);
  for (let i = (await stored(page)).chart.indicators.length - saved.length; i > 0; i -= 1) await page.keyboard.press('Control+z');
});

await step('draws a trend line, Fibonacci retracement and long position', async () => {
  // Six studies fill the top left corner, where these drawings go.
  await page.getByRole('button', { name: 'Collapse indicator list' }).click();
  holdClock(true);
  await page.waitForTimeout(1200);
  await page.keyboard.press('Alt+t');
  await clickChart(page, 0.2, 0.3);
  await clickChart(page, 0.45, 0.2);
  await page.keyboard.press('Alt+f');
  await clickChart(page, 0.5, 0.38);
  await clickChart(page, 0.68, 0.16);
  await chooseTool(page, 'Positions', 'Long position');
  await clickChart(page, 0.74, 0.25);
  await clickChart(page, 0.86, 0.33);
  const drawings = (await stored(page)).drawings['BINANCE:BTCUSD'];
  assert.deepEqual(drawings.map((d) => d.type), ['trend', 'fib', 'long']);
  assert.ok(drawings[2].points[2].price > drawings[2].points[0].price);
});

await step('drags a drawing without panning the chart, then undoes it', async () => {
  await page.keyboard.press('Escape');
  const before = (await stored(page)).drawings['BINANCE:BTCUSD'][0].points;
  const box = await page.getByTestId('chart').boundingBox();
  const mid = { x: box.x + box.width * 0.325, y: box.y + box.height * 0.25 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x + 60, mid.y + 40, { steps: 12 });
  await page.mouse.up();
  const after = (await stored(page)).drawings['BINANCE:BTCUSD'][0].points;
  assert.notDeepEqual(after, before);
  assert.ok(after[0].price < before[0].price && after[0].time > before[0].time, 'moved the wrong way');
  assert.equal(after[1].time - after[0].time, before[1].time - before[0].time, 'shape changed');
  await page.getByRole('toolbar', { name: 'Selected drawing' }).waitFor();
  await page.keyboard.press('Control+z');
  assert.deepEqual((await stored(page)).drawings['BINANCE:BTCUSD'][0].points, before);
});

await step('resizes by a handle, locks, and respects the lock', async () => {
  const box = await page.getByTestId('chart').boundingBox();
  const start = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.3 };
  await page.mouse.click(box.x + box.width * 0.325, box.y + box.height * 0.25);
  const before = (await stored(page)).drawings['BINANCE:BTCUSD'][0].points;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 50, { steps: 8 });
  await page.mouse.up();
  const resized = (await stored(page)).drawings['BINANCE:BTCUSD'][0].points;
  assert.ok(resized[0].price < before[0].price, 'handle did not move');
  assert.deepEqual(resized[1], before[1]);
  await page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Lock' }).click();
  await page.keyboard.press('Delete');
  assert.equal((await stored(page)).drawings['BINANCE:BTCUSD'].length, 3, 'locked drawing was deleted');
});

await step('adds text and deletes a drawing with the keyboard', async () => {
  await chooseTool(page, 'Text', 'Text');
  await clickChart(page, 0.3, 0.12);
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Buy-side liquidity');
  await page.getByRole('button', { name: 'Ok', exact: true }).click();
  assert.equal((await stored(page)).drawings['BINANCE:BTCUSD'].at(-1).text, 'Buy-side liquidity');
  await page.getByRole('button', { name: 'Horizontal line', exact: false }).count();
  await page.keyboard.press('Alt+h');
  await clickChart(page, 0.6, 0.42);
  assert.equal((await stored(page)).drawings['BINANCE:BTCUSD'].length, 5);
  await page.keyboard.press('Delete');
  assert.equal((await stored(page)).drawings['BINANCE:BTCUSD'].length, 4);
  await page.keyboard.press('Escape');
  await page.mouse.move(700, 200);
  await shot(page, '02-drawings');
});

holdClock(false);
await page.getByRole('button', { name: 'Show indicator list' }).click();

await step('switches timeframes, including one built locally, keeping drawings', async () => {
  const before = (await stored(page)).drawings['BINANCE:BTCUSD'];
  for (const label of ['4H', '5m', '15m', 'D']) {
    await page.getByRole('button', { name: `Timeframe ${label}`, exact: true }).click();
    await expectStatus(page, /Live · Binance/);
  }
  await page.getByRole('button', { name: 'All timeframes' }).click();
  await page.getByRole('textbox', { name: 'Custom interval' }).fill('45m');
  await page.keyboard.press('Enter');
  await expectStatus(page, /built from 15m/);
  await page.getByRole('button', { name: 'Timeframe 1H', exact: true }).click();
  await expectStatus(page, /Live · Binance BTCUSDT$/);
  assert.deepEqual((await stored(page)).drawings['BINANCE:BTCUSD'], before);
});

await step('loads older history when scrolling back', async () => {
  const start = fixture.log.filter((l) => l.includes('endTime')).length;
  const box = await page.getByTestId('chart').boundingBox();
  for (let i = 0; i < 8; i += 1) {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(800);
  assert.ok(fixture.log.filter((l) => l.includes('endTime')).length > start, 'no older page requested');
  await page.keyboard.press('Alt+a');
});

await step('renders all twelve chart types', async () => {
  const names = ['Hollow candles', 'Bars', 'Line', 'Area', 'Baseline', 'Heikin Ashi', 'Renko', 'Line break', 'Range', 'Kagi', 'Point & figure', 'Candles'];
  for (const name of names) {
    const errors = problems.length;
    await page.getByRole('button', { name: 'Chart type' }).click();
    await page.getByRole('button', { name, exact: true }).click();
    await page.waitForTimeout(900);
    assert.equal(problems.length, errors, `${name}: ${problems.slice(errors).join(' | ')}`);
    if (['Renko', 'Kagi', 'Point & figure'].includes(name)) {
      await page.keyboard.press('Alt+a');
      await page.waitForTimeout(300);
      await shot(page, `03-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`);
    }
  }
});

await step('time-based studies are withheld from Renko instead of computed on bricks', async () => {
  await page.getByRole('button', { name: 'Chart type' }).click();
  await page.getByRole('button', { name: 'Renko', exact: true }).click();
  await page.getByText('not drawn on this chart type').first().waitFor();
  await page.getByRole('button', { name: 'Chart type' }).click();
  await page.getByRole('button', { name: 'Candles', exact: true }).click();
  assert.equal(await page.getByText('not drawn on this chart type').count(), 0);
});

await step('log and percentage scales, magnet and settings', async () => {
  await page.getByRole('button', { name: 'Logarithmic scale' }).click();
  await page.getByRole('button', { name: 'Percentage scale' }).click();
  assert.equal((await stored(page)).chart.settings.scale, 'percent');
  await page.getByRole('button', { name: 'Percentage scale' }).click();
  await page.getByRole('button', { name: /^Magnet/ }).click();
  await page.getByRole('button', { name: 'Chart settings' }).click();
  await page.getByRole('tab', { name: 'Scales and lines' }).click();
  await page.getByRole('checkbox', { name: 'Trading day separators (intraday)' }).check();
  await page.getByRole('tab', { name: 'Canvas' }).click();
  await page.getByRole('checkbox', { name: 'Symbol watermark' }).check();
  await page.getByRole('button', { name: 'Done' }).click();
});

await step('bottom panel shows data window and object tree', async () => {
  await page.getByRole('button', { name: 'Bottom panel', exact: true }).click();
  await page.getByRole('tab', { name: 'Data window' }).waitFor();
  await page.getByText('Volume', { exact: true }).first().waitFor();
  await page.getByRole('tab', { name: 'Object tree' }).click();
  await page.getByRole('list', { name: 'Chart objects' }).getByText('BTCUSD · Binance').waitFor();
  await shot(page, '04-object-tree');
  await page.getByRole('button', { name: 'Close bottom panel' }).click();
});

await step('exports PNG and CSV', async () => {
  for (const [item, extension] of [['Download PNG', 'png'], ['Download CSV', 'csv']]) {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: new RegExp(item) }).click()]);
    const path = `${OUT}/export.${extension}`;
    await download.saveAs(path);
    const data = readFileSync(path);
    if (extension === 'png') assert.equal(data.subarray(1, 4).toString(), 'PNG');
    else {
      const lines = data.toString().split('\r\n');
      assert.match(lines[0], /^time_utc,open,high,low,close,volume,EMA/);
      assert.ok(lines.length > 500);
    }
  }
});

await step('saves a layout and restores everything after reload', async () => {
  await page.getByRole('button', { name: 'Saved layouts' }).click();
  await page.getByRole('textbox', { name: 'Layout name' }).fill('London session');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Timeframe 5m', exact: true }).click();
  await page.reload();
  await expectStatus(page, /Live · Binance/);
  await page.getByRole('button', { name: 'Settings for EMA 50' }).waitFor();
  const state = await stored(page);
  assert.equal(state.chart.timeframe, '5m');
  assert.equal(state.drawings['BINANCE:BTCUSD'].length, 4);
  await page.getByRole('button', { name: 'Saved layouts' }).click();
  await page.getByRole('button', { name: /London session BTCUSD/ }).click();
  assert.equal((await stored(page)).chart.timeframe, '1h');
});

await step('streams a forex-style market through the server with bid and ask', async () => {
  await pickSymbol(page, 'XAUUSD');
  await expectStatus(page, /(Live|Market closed) · Deriv frxXAUUSD/);
  await page.getByTitle('Spread (ask minus bid)').waitFor();
  await page.mouse.move(1300, 850);
  const before = await page.getByTestId('ohlc').textContent();
  await page.waitForFunction((b) => document.querySelector('[data-testid=ohlc]').textContent !== b, before, { timeout: 8000 });
  await page.getByRole('button', { name: 'Timeframe 4H', exact: true }).click();
  await expectStatus(page, /Deriv frxXAUUSD/);
  await page.waitForTimeout(1200);
  await shot(page, '05-gold');
});

await step('streams Capital.com through the server with bid and ask', async () => {
  await pickSymbol(page, 'XAUUSD', 'CAPITAL');
  await expectStatus(page, /(Live|Market closed) · Capital\.com GOLD/);
  await page.getByTitle('Spread (ask minus bid)').waitFor();
  await page.mouse.move(1300, 850);
  const before = await page.getByTestId('ohlc').textContent();
  await page.waitForFunction((b) => document.querySelector('[data-testid=ohlc]').textContent !== b, before, { timeout: 8000 });
  await page.getByRole('button', { name: 'Timeframe 4H', exact: true }).click();
  await expectStatus(page, /Capital\.com GOLD/);
  await page.waitForTimeout(1200);
  await shot(page, '05-gold-capital');
});

await step('says clearly when a broker has no data for a market', async () => {
  await pickSymbol(page, 'AAPL');
  await page.getByRole('alert').getByText('No data for AAPL on Capital.com').waitFor();
  assert.match(await status(page).textContent(), /Unavailable/);
  await shot(page, '06-unavailable');
  await page.getByRole('button', { name: /Open BTCUSD/ }).click();
  await expectStatus(page, /Live · Binance/);
});

await step('light theme', async () => {
  await page.getByRole('button', { name: 'Light theme' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByRole('button', { name: 'Timeframe 15m', exact: true }).click();
  await expectStatus(page, /Live/);
  await page.waitForTimeout(900);
  await shot(page, '07-light');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
});

await step('account page explains setup when Supabase is absent', async () => {
  await page.goto(`${APP}/login`);
  await page.getByText('Accounts are not set up on this installation yet').waitFor();
});
await context.close();

await newFeatures({ open, step, shot, stored, expectStatus, clickChart, pickSymbol, chooseTool, fixture });
holdClock(false);
await chartExtras({ open, step, shot, stored, expectStatus, clickChart, pickSymbol, chooseTool });
holdClock(false);
await drawingTools({ open, step, shot, stored, expectStatus, clickChart, chooseTool });

for (const [name, viewport] of [['phone', { width: 390, height: 780 }], ['tablet', { width: 820, height: 1100 }]]) {
  const mobile = await open({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await step(`${name}: chart fills the screen, panels open as overlays`, async () => {
    await mobile.page.goto(APP);
    await expectStatus(mobile.page, /Live/);
    const size = await mobile.page.getByTestId('chart').boundingBox();
    assert.ok(size.width > viewport.width * 0.85 && size.height > viewport.height * 0.7, JSON.stringify(size));
    assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
    await addIndicator(mobile.page, 'Relative Strength Index');
    await mobile.page.waitForTimeout(700);
    await shot(mobile.page, `08-${name}`);
    const toggle = mobile.page.getByRole('button', { name: 'Side panel' });
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
    const markets = mobile.page.getByRole('complementary', { name: 'Market panel' });
    await markets.locator('li[data-symbol="BINANCE:ETHUSD"]').getByText('%').waitFor();
    await shot(mobile.page, `09-${name}-watchlist`);
    await markets.locator('button', { hasText: 'ETHUSD' }).first().click();
    await expectStatus(mobile.page, /ETHUSDT/);
  });
  await step(`${name}: draws by touch`, async () => {
    await mobile.page.getByRole('button', { name: 'Lines tools' }).click();
    await mobile.page.getByRole('button', { name: 'Trend line', exact: true }).click();
    const box = await mobile.page.getByTestId('chart').boundingBox();
    await mobile.page.touchscreen.tap(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await mobile.page.touchscreen.tap(box.x + box.width * 0.6, box.y + box.height * 0.35);
    assert.equal((await stored(mobile.page)).drawings['BINANCE:ETHUSD']?.length, 1);
  });
  await step(`${name}: touching and holding the chart opens no menu`, async () => {
    const box = await mobile.page.getByTestId('chart').boundingBox();
    const at = { x: Math.round(box.x + box.width * 0.5), y: Math.round(box.y + box.height * 0.6) };
    const cdp = await mobile.context.newCDPSession(mobile.page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await mobile.page.waitForTimeout(1200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mobile.page.waitForTimeout(300);
    assert.equal(await mobile.page.getByRole('menu').count(), 0);
  });
  await mobile.context.close();
}

await browser.close();
app.kill();
fixture.server.closeAllConnections();
fixture.server.close();
writeFileSync(`${OUT}/server.log`, serverLog);
console.log(`\n${passed.length} steps passed, ${problems.length} problem(s), ${socketCount} websocket connections`);
if (problems.length) console.log([...new Set(problems)].slice(0, 30).join('\n'));
if (serverLog.includes('Error')) console.log('server log:\n', serverLog.slice(-2000));
process.exit(problems.length ? 1 : 0);
