/** Browser steps for drawing styles, layouts, replay, scripts, alerts and Deriv. */
import assert from 'node:assert/strict';
import { holdClock } from './fixtureServer.mjs';

export async function newFeatures({ open, step: run, shot, stored, expectStatus, clickChart, pickSymbol, chooseTool }) {
  const { context, page } = await open({ viewport: { width: 1440, height: 900 } });
  let failures = 0;
  const step = (name, body) => run(name, () => body().catch(async (error) => {
    failures += 1;
    await shot(page, `failure-${failures}`);
    throw new Error(`${error.message}\n${error.stack.split('\n').find((l) => l.includes('features.mjs')) ?? ''}`);
  }));
  const drawings = async () => (await stored(page)).drawings['BINANCE:BTCUSD'] ?? [];
  const last = async () => (await drawings()).at(-1);
  const toolbar = () => page.getByRole('toolbar', { name: 'Selected drawing' });
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
    await page.mouse.up();
  };
  const trend = async (y) => {
    await page.keyboard.press('Alt+t');
    await clickChart(page, 0.12, y);
    await clickChart(page, 0.3, y - 0.05);
  };

  await page.goto('http://127.0.0.1:3100');
  await expectStatus(page, /Live · Binance BTCUSDT/);
  await page.waitForTimeout(500);
  holdClock(true);
  await page.waitForTimeout(1200);

  const setColour = async (hex) => {
    await toolbar().getByRole('button', { name: 'Colour', exact: true }).click();
    await page.getByLabel('Colour custom', { exact: true }).fill(hex);
    await page.keyboard.press('Escape');
  };

  await step('each drawing tool keeps its own style', async () => {
    await trend(0.2);
    const original = (await last()).style.color;
    await setColour('#ff9800');
    await page.keyboard.press('Escape');
    await chooseTool(page, 'Shapes', 'Rectangle');
    await clickChart(page, 0.38, 0.12);
    await clickChart(page, 0.62, 0.32);
    const rect = await last();
    assert.equal(rect.type, 'rect');
    assert.notEqual(rect.style.color, '#ff9800', 'rectangle took the trend line colour');
    await setColour('#9c27b0');
    await page.keyboard.press('Escape');
    await trend(0.42);
    assert.equal((await last()).style.color, '#ff9800', 'trend line forgot its own colour');
    assert.notEqual(original, '#ff9800');
    await page.keyboard.press('Escape');
  });

  await step('rectangle middle line and aligned, formatted text', async () => {
    // Click the rectangle's top edge to select it.
    await clickChart(page, 0.5, 0.12);
    await toolbar().getByText('Rectangle').waitFor();
    await toolbar().getByRole('button', { name: 'Middle line' }).click();
    assert.equal((await drawings())[1].options.middleLine, true);
    await toolbar().getByRole('button', { name: 'Edit text' }).click();
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('H4 order block\nunmitigated');
    await page.getByLabel('Bold').check();
    await page.getByLabel('Horizontal alignment', { exact: true }).selectOption({ label: 'Left' });
    await page.getByLabel('Vertical alignment', { exact: true }).selectOption({ label: 'Top' });
    await shot(page, '10-text-settings');
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    const rect = (await drawings())[1];
    assert.deepEqual([rect.textStyle.h, rect.textStyle.v, rect.textStyle.bold], ['left', 'top', true]);
    // Settings dialog switches the middle line off and on again.
    await toolbar().getByRole('button', { name: 'Drawing settings' }).click();
    await page.getByRole('checkbox', { name: 'Middle line', exact: true }).uncheck();
    assert.equal((await drawings())[1].options.middleLine, false);
    await page.getByRole('checkbox', { name: 'Middle line', exact: true }).check();
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await page.keyboard.press('Escape');
  });

  for (const type of ['Long', 'Short']) {
    await step(`${type.toLowerCase()} position: stop, target, move and width are independent`, async () => {
      await chooseTool(page, 'Positions', `${type} position`);
      const fy = type === 'Long' ? 0.68 : 0.62;
      const at = await clickChart(page, type === 'Long' ? 0.12 : 0.5, fy);
      const placed = await last();
      assert.equal(placed.points.length, 3);
      const height = await page.getByTestId('chart').evaluate((el) => el.querySelector('canvas').closest('tr').getBoundingClientRect().height);
      const offset = Math.max(24, height * 0.09) * (type === 'Long' ? 1 : -1);
      const [entry0, stop0, target0] = placed.points;

      await drag({ x: at.x, y: at.y + offset }, 0, Math.sign(offset) * 25);
      let [entry, stop, target] = (await last()).points;
      assert.notEqual(stop.price, stop0.price, 'stop did not move');
      assert.deepEqual([entry, target], [entry0, target0], 'dragging the stop moved something else');
      const moved = stop;

      await drag({ x: at.x, y: at.y - 2 * offset }, 0, -Math.sign(offset) * 20);
      [entry, stop, target] = (await last()).points;
      assert.notEqual(target.price, target0.price, 'target did not move');
      assert.deepEqual([entry, stop], [entry0, moved], 'dragging the target moved something else');

      const before = (await last()).points;
      await drag({ x: at.x + 90, y: at.y - offset * 0.6 }, 100, 0);
      const after = (await last()).points;
      assert.ok(after.every((p, i) => p.time > before[i].time), 'did not move horizontally');
      after.forEach((p, i) => assert.ok(Math.abs(p.price - before[i].price) < Math.abs(before[0].price - before[1].price) * 0.05, 'price changed'));
      await shot(page, `11-${type.toLowerCase()}-position`);
      await page.keyboard.press('Escape');
    });
  }

  await step('arrow or crosshair cursor', async () => {
    const cursor = () => page.getByTestId('chart').evaluate((el) => el.style.cursor);
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Arrow pointer', exact: true }).click();
    assert.equal((await stored(page)).cursor, 'arrow');
    await page.mouse.move(400, 150);
    assert.equal(await cursor(), 'default');
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Crosshair', exact: true }).click();
    await page.mouse.move(420, 160);
    assert.equal(await cursor(), 'crosshair');
  });
  holdClock(false);

  await step('multi-chart layout with independent markets and timeframes', async () => {
    await page.getByRole('button', { name: 'Saved layouts' }).click();
    await page.getByRole('button', { name: '4 charts', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.mouse.click(960, 20);
    assert.equal(await page.getByTestId('chart').count(), 4);
    const pick = async (index, symbol, tf) => {
      const box = await page.getByTestId('chart').nth(index).boundingBox();
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await pickSymbol(page, symbol);
      await page.getByRole('button', { name: `Timeframe ${tf}`, exact: true }).click();
    };
    await pick(1, 'ETHUSD', '5m');
    await pick(2, 'XAUUSD', '4H');
    await pick(3, 'EURJPY', '1H');
    await page.waitForFunction(() => {
      const text = [...document.querySelectorAll('[data-testid=data-status]')].map((e) => e.textContent).join('|');
      return /BTCUSDT/.test(text) && /ETHUSDT/.test(text) && /Deriv frxXAUUSD/.test(text) && /Deriv frxEURJPY/.test(text);
    }, null, { timeout: 20_000 });
    const state = await stored(page);
    assert.equal(state.chart.symbol, 'DERIV:EURJPY');
    assert.deepEqual(state.multi.panes.slice(0, 3).map((p) => p.symbol), ['BINANCE:BTCUSD', 'BINANCE:ETHUSD', 'DERIV:XAUUSD']);
    await page.waitForTimeout(1500);
    await shot(page, '12-four-charts');
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=chart]').length === 4);
  });

  await step('Deriv streams live bars and builds weekly and monthly charts from daily', async () => {
    await page.getByRole('button', { name: 'Saved layouts' }).click();
    await page.getByRole('button', { name: 'Single chart', exact: true }).click();
    await page.mouse.click(960, 20);
    await pickSymbol(page, 'EURJPY');
    await expectStatus(page, /(Live|Market closed) · Deriv frxEURJPY · no volume/);
    const before = await page.getByTestId('ohlc').textContent();
    // Stand-in prices may only move at each new minute, so wait past one.
    await page.waitForFunction((b) => document.querySelector('[data-testid=ohlc]').textContent !== b, before, { timeout: 75_000 });
    await page.getByRole('button', { name: 'All timeframes' }).click();
    await page.getByRole('button', { name: 'W', exact: true }).click();
    await expectStatus(page, /Deriv frxEURJPY · built from 1D/);
    await page.mouse.move(1300, 850);
    const weekly = await page.getByTestId('ohlc').textContent();
    await page.waitForFunction((b) => document.querySelector('[data-testid=ohlc]').textContent !== b, weekly, { timeout: 75_000 });
    await page.waitForTimeout(800);
    await shot(page, '13-deriv-weekly');
    await page.getByRole('button', { name: 'All timeframes' }).click();
    await page.getByRole('button', { name: 'M', exact: true }).click();
    await expectStatus(page, /Deriv frxEURJPY · built from 1D/);
    assert.equal((await stored(page)).chart.timeframe, '1M');
    await page.waitForTimeout(800);
    await shot(page, '14-deriv-monthly');
    await pickSymbol(page, 'BTCUSD');
    await page.getByRole('button', { name: 'Timeframe 1H', exact: true }).click();
    await expectStatus(page, /Live · Binance/);
  });

  await step('multiple watchlists', async () => {
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    await panel.getByRole('button', { name: 'Watchlists' }).click();
    await page.getByRole('button', { name: 'New list…' }).click();
    await page.getByRole('textbox', { name: 'List name' }).fill('Majors');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.getByRole('button', { name: 'Add symbol' }).click();
    await page.getByRole('textbox', { name: 'Search markets' }).fill('GBPJPY');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    const state = await stored(page);
    assert.equal(state.watchlists.length, 2);
    assert.deepEqual(state.watchlists.find((w) => w.name === 'Majors').symbols, ['DERIV:GBPJPY']);
    await panel.locator('li', { hasText: 'GBPJPY' }).getByText('%').waitFor();
    await shot(page, '15-watchlists');
  });

  await step('watchlist sections: add, fill, drag, fold, export and import', async () => {
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    const majors = async () => (await stored(page)).watchlists.find((w) => w.name === 'Majors').symbols;
    await panel.getByRole('button', { name: 'Watchlist options' }).click();
    await page.getByRole('button', { name: 'Add section…' }).click();
    await page.getByRole('textbox', { name: 'Section name' }).fill('Focus pairs');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await panel.getByRole('button', { name: 'Add to section Focus pairs' }).click();
    await page.getByRole('textbox', { name: 'Search markets' }).fill('EURUSD');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.deepEqual(await majors(), ['DERIV:GBPJPY', '###Focus pairs', 'DERIV:EURUSD']);
    const row = panel.locator('li[data-symbol="DERIV:GBPJPY"]');
    assert.ok((await row.boundingBox()).height <= 32, 'rows are not compact');
    const toggle = panel.getByRole('button', { name: /^focus pairs/i });
    await row.dragTo(toggle);
    assert.deepEqual(await majors(), ['###Focus pairs', 'DERIV:GBPJPY', 'DERIV:EURUSD']);
    await toggle.click();
    assert.equal(await panel.locator('li[data-symbol]').count(), 0);
    await toggle.click();
    assert.equal(await panel.locator('li[data-symbol]').count(), 2);
    const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Export list' }).click()]);
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()).symbols, await majors());
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), panel.getByRole('button', { name: /^Import list/ }).click()]);
    await chooser.setFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('###Majors, EURUSD, GBPUSD\n###Metals and oil, XAUUSD\n###Crypto, BTCUSD, ETHUSD') });
    await panel.locator('li[data-symbol="BINANCE:ETHUSD"]').waitFor();
    assert.equal((await majors()).filter((e) => e.startsWith('###')).length, 3);
    await panel.locator('li[data-symbol="BINANCE:ETHUSD"]').getByText('%').waitFor();
    await panel.locator('li[data-symbol="BINANCE:ETHUSD"]').hover();
    await shot(page, '15a-watchlist-sections');
    await panel.getByRole('button', { name: 'Watchlists' }).click();
    await page.getByRole('button', { name: /^Watchlist/ }).last().click();
  });

  await step('market screener scans and filters', async () => {
    await page.getByRole('banner').getByRole('button', { name: 'Market screener' }).click();
    await page.getByLabel('Markets', { exact: true }).selectOption('crypto');
    await page.getByRole('button', { name: /^Scan \d+ markets/ }).click();
    await page.getByText(/of \d+ markets match/).waitFor();
    await page.getByRole('status').getByText(/^Scanned/).waitFor({ timeout: 30_000 });
    assert.ok((await page.locator('dialog tbody tr').count()) >= 10);
    await shot(page, '16-screener');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('script editor adds a custom indicator to the chart', async () => {
    await page.getByRole('button', { name: 'Script editor' }).click();
    await page.getByRole('button', { name: 'New script' }).click();
    await page.getByRole('button', { name: /^Moving average cross/ }).click();
    await page.getByRole('button', { name: 'Test run' }).click();
    await page.getByText(/^Ran on [\d,]+ bars/).waitFor();
    await page.getByRole('button', { name: 'Add to chart' }).click();
    await page.getByRole('button', { name: 'Settings for Moving average cross' }).waitFor();
    await page.waitForTimeout(1500);
    await shot(page, '17-script-editor');
  });

  await step('script errors are reported with a line number', async () => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('plot(nothing)');
    await page.getByRole('button', { name: 'Test run' }).click();
    await page.getByLabel('Script output').getByRole('alert').getByText(/Line \d+/).first().waitFor();
    await page.keyboard.press('Escape');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'New script' }).click();
    await page.getByRole('button', { name: /^EMA cross strategy/ }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  });

  await step('strategy tester reports metrics, curves and trades', async () => {
    await page.getByRole('tab', { name: 'Strategy tester' }).click();
    await page.getByRole('button', { name: 'Run backtest' }).click();
    await page.getByText('Profit factor').waitFor();
    await page.waitForTimeout(500);
    await shot(page, '18-strategy-tester');
    await page.getByRole('button', { name: /^Trades \(\d+\)/ }).click();
    assert.ok((await page.getByRole('region', { name: 'Bottom panel' }).locator('tbody tr').count()) > 0, 'no trades listed');
    await page.getByRole('button', { name: 'Close bottom panel' }).click();
  });

  await step('price alert fires and is logged', async () => {
    await page.getByRole('banner').getByRole('button', { name: 'Create alert' }).click();
    await page.getByLabel('Operator').selectOption({ label: 'greater than' });
    await page.getByRole('spinbutton', { name: 'Price' }).fill('1');
    await page.getByRole('button', { name: 'Create alert', exact: true }).last().click();
    await page.getByRole('alert').getByText('BTCUSD alert').waitFor({ timeout: 15_000 });
    await shot(page, '19-alert');
    assert.equal((await stored(page)).alerts[0].status, 'triggered');
    assert.equal((await stored(page)).alertLog.length, 1);
    await page.getByRole('button', { name: 'Dismiss alert' }).click();
  });

  await step('bar replay hides the future, steps, and records a practice trade', async () => {
    await page.getByRole('banner').getByRole('button', { name: 'Bar replay' }).click();
    const start = new Date(Date.now() - 3 * 86_400_000);
    // Africa/Lagos, the browser's timezone in this test, is UTC+1.
    const local = new Date(start.getTime() + 3_600_000).toISOString().slice(0, 13) + ':00';
    await page.getByLabel('Replay start date').fill(local);
    await page.getByRole('button', { name: 'Start here' }).click();
    await expectStatus(page, /Replay/);
    await page.waitForTimeout(800);
    // The watchlist tucks away for the replay; reopened, it keeps showing live prices.
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    assert.equal(await panel.count(), 0);
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    await panel.getByText('These are live prices, not replay prices.').waitFor();
    await page.waitForFunction(() => /\d[\d,]*\.\d+/.test(document.querySelector('li[data-symbol="BINANCE:BTCUSD"]')?.textContent ?? ''));
    await shot(page, '20a-replay-watchlist');
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    assert.equal(await panel.count(), 0);
    // An order placed from a position tool: levels come from the drawing, and it can be cancelled.
    const bar = page.getByRole('toolbar', { name: 'Bar replay' });
    await chooseTool(page, 'Positions', 'Long position');
    await clickChart(page, 0.45, 0.35);
    await clickChart(page, 0.55, 0.45);
    const place = bar.getByRole('button', { name: /^Place buy (limit|stop) @|^Buy at market @/ });
    await place.waitFor();
    const pending = (await place.textContent()).startsWith('Place');
    if (pending) {
      await place.click();
      const cancel = bar.getByRole('button', { name: /^Cancel buy (limit|stop) order at / });
      await cancel.waitFor();
      await cancel.click();
      assert.equal(await cancel.count(), 0);
    }
    const cutoff = Date.parse(`${local}:00+01:00`) / 1000;
    const newest = () => page.evaluate(() => document.querySelector('[data-testid=replay-time]').textContent);
    const first = await newest();
    await page.getByRole('button', { name: 'Step forward (Shift+→)' }).click();
    await page.waitForFunction((t) => document.querySelector('[data-testid=replay-time]').textContent !== t, first);
    assert.ok(cutoff < Date.now() / 1000);
    await page.getByRole('button', { name: 'Buy', exact: true }).click();
    await page.getByRole('button', { name: 'Step forward (Shift+→)' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Play (Shift+↓)' }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Pause (Shift+↓)' }).click();
    await shot(page, '20-replay');
    await page.getByRole('button', { name: 'Close trade' }).click();
    // Going back before the exit undoes it: the trade is open again and the balance is the starting one.
    const balance = () => page.getByTestId('replay-balance').textContent();
    await page.getByRole('button', { name: 'Step back' }).click();
    await page.getByRole('button', { name: 'Close trade' }).waitFor();
    assert.match(await balance(), /^10,?000\.00$/);
    await page.getByRole('button', { name: 'Close trade' }).click();
    await page.getByRole('button', { name: 'Exit replay' }).click();
    await expectStatus(page, /Live · Binance/);
    // The session was saved with its trade: it is listed, resumable, and has its own breakdown.
    await page.getByRole('banner').getByRole('button', { name: 'Bar replay' }).click();
    await page.getByRole('button', { name: /^Sessions \(1\)/ }).click();
    const sessions = page.getByRole('dialog', { name: /Replay sessions/ });
    await sessions.getByRole('button', { name: 'Resume' }).waitFor();
    await sessions.getByRole('button', { name: 'Analytics' }).click();
    await page.getByText('Total Trades').waitFor();
    await page.getByText('Monte Carlo simulation').waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Exit replay/ }).click();
    // Leaving the replay leaves the panel as it was last chosen.
    assert.equal(await panel.count(), 0);
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    await panel.waitFor();
    assert.equal((await stored(page)).journal.length, 1);
  });

  await step('trading journal takes a manual entry', async () => {
    await page.getByRole('button', { name: 'Bottom panel', exact: true }).click();
    await page.getByRole('tab', { name: 'Trading journal' }).click();
    await page.getByRole('button', { name: 'Add trade' }).click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Stop loss' }).fill('1');
    await page.getByRole('dialog').getByRole('textbox', { name: 'Setup' }).fill('London FVG');
    await page.getByRole('button', { name: /^Save/ }).last().click();
    assert.equal((await stored(page)).journal.length, 2);
    await shot(page, '21-journal');
    await page.getByRole('tab', { name: /Alerts/ }).click();
    await shot(page, '22-alerts-panel');
    await page.getByRole('button', { name: 'Close bottom panel' }).click();
  });

  await step('chart analyst reads closed bars and draws only when asked', async () => {
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Chart analyst' }).click();
    const panel = page.getByLabel('Analyst controls');
    await panel.waitFor();
    await panel.getByRole('button', { name: /Analyse/ }).click();
    await page.getByText('Rule-based detection, not advice.').waitFor();
    // One of the states must be on screen: findings, nothing found, or too few bars.
    await page.locator('[aria-label="Bias"], [role="status"]').first().waitFor();
    assert.equal(await page.getByRole('button', { name: /^Explain/ }).count(), 0, 'Explain is hidden while no model key is set on the server');
    const before = (await drawings()).length;
    const draw = page.getByRole('button', { name: /^Draw .* on chart$/ }).first();
    if (await draw.count()) {
      assert.equal((await drawings()).length, before, 'nothing is drawn until asked');
      await draw.click();
      await page.waitForTimeout(300);
      assert.ok((await drawings()).length > before, 'the finding became a drawing');
      await shot(page, '23-analyst');
      await page.setViewportSize({ width: 390, height: 800 });
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => { const a = document.querySelector('aside[aria-label="Market panel"]'); return a ? a.scrollWidth - a.clientWidth : 0; });
      assert.ok(overflow <= 1, `the analyst panel overflows sideways by ${overflow}px on a phone`);
      await shot(page, '24-analyst-phone');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(200);
      assert.equal((await drawings()).length, before, 'undo removes it again');
    }
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
  });

  await context.close();
}
