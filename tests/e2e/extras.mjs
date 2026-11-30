/** Browser steps for broker choice, price-axis alerts, the calendar, themes, colours and ranges. */
import assert from 'node:assert/strict';
import { HISTORY_FROM, holdClock } from './fixtureServer.mjs';

export async function chartExtras({ open, step: run, shot, stored, expectStatus, clickChart, pickSymbol, chooseTool }) {
  const { context, page } = await open({ viewport: { width: 1440, height: 900 } });
  let failures = 0;
  const step = (name, body) => run(name, () => body().catch(async (error) => {
    failures += 1;
    await shot(page, `failure-extra-${failures}`);
    await page.keyboard.press('Escape');
    throw new Error(`${error.message}\n${error.stack.split('\n').find((l) => l.includes('extras.mjs')) ?? ''}`);
  }));
  const BTC = 'BINANCE:BTCUSD';
  const drawings = async () => (await stored(page)).drawings[BTC] ?? [];
  const chartBox = () => page.getByTestId('chart').boundingBox();
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
    await page.mouse.up();
  };

  await page.goto('http://127.0.0.1:3100');
  await expectStatus(page, /Live · Binance BTCUSDT/);
  await page.waitForTimeout(500);
  holdClock(true);
  await page.waitForTimeout(1200);

  await step('search lists one broker at a time when asked', async () => {
    await page.getByRole('button', { name: 'Search symbols' }).click();
    await page.getByRole('textbox', { name: 'Search markets' }).fill('XAUUSD');
    const rows = page.locator('dialog button[data-symbol]');
    const listed = () => rows.evaluateAll((all) => all.map((b) => b.dataset.symbol));
    await page.locator('dialog button[data-symbol="CAPITAL:XAUUSD"]').waitFor();
    assert.deepEqual((await listed()).slice(0, 2), ['DERIV:XAUUSD', 'CAPITAL:XAUUSD']);
    await shot(page, '30-search-all');
    await page.getByRole('tab', { name: 'Capital.com' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('dialog button[data-symbol]')].every((b) => b.dataset.symbol.startsWith('CAPITAL:')));
    assert.deepEqual(await listed(), ['CAPITAL:XAUUSD']);
    await shot(page, '31-search-capital');
    await page.getByRole('tab', { name: 'All brokers' }).click();
    await page.keyboard.press('Escape');
  });

  await step('the + beside the price scale sets an alert and draws a line', async () => {
    const box = await chartBox();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.22);
    const plus = page.getByRole('button', { name: /^Add at / });
    await plus.waitFor();
    const price = Number((await plus.getAttribute('aria-label')).replace('Add at ', ''));
    const at = await plus.boundingBox();
    assert.ok(at.x > box.x + box.width * 0.85 && Math.abs(at.y + at.height / 2 - (box.y + box.height * 0.22)) < 4, JSON.stringify(at));
    await plus.hover();
    await plus.click();
    await shot(page, '32-plus-menu');
    await page.getByRole('menuitem', { name: /^Add alert on BTCUSD at / }).click();
    const { alerts } = await stored(page);
    assert.equal(alerts.length, 1);
    assert.deepEqual([alerts[0].symbol, alerts[0].condition.kind, alerts[0].condition.op, alerts[0].status], [BTC, 'price', 'cross', 'active']);
    assert.ok(Math.abs(alerts[0].condition.value - price) < 0.01);
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7);
    await plus.click();
    await page.getByRole('menuitem', { name: /^Draw horizontal line at / }).click();
    assert.deepEqual((await drawings()).map((d) => d.type), ['hline']);
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.waitForTimeout(300);
    await shot(page, '33-alert-line');
  });

  await step('a rectangle resizes from all four sides and all four corners', async () => {
    const box = await chartBox();
    const rect = { l: box.x + box.width * 0.3, r: box.x + box.width * 0.55, t: box.y + box.height * 0.3, b: box.y + box.height * 0.55 };
    await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.click(rect.l, rect.t);
    await page.mouse.click(rect.r, rect.b);
    const edges = async () => {
      const [a, b] = (await drawings()).at(-1).points;
      return { l: Math.min(a.time, b.time), r: Math.max(a.time, b.time), t: Math.max(a.price, b.price), b: Math.min(a.price, b.price) };
    };
    const handles = [['t', null], [null, 'r'], ['b', null], [null, 'l'], ['t', 'l'], ['t', 'r'], ['b', 'r'], ['b', 'l']];
    for (const [v, h] of handles) {
      const before = await edges();
      const from = { x: h ? rect[h] : (rect.l + rect.r) / 2, y: v ? rect[v] : (rect.t + rect.b) / 2 };
      // Pull each handle outwards.
      const dx = h === 'l' ? -30 : h === 'r' ? 30 : 0;
      const dy = v === 't' ? -20 : v === 'b' ? 20 : 0;
      await drag(from, dx, dy);
      const after = await edges();
      const changed = ['l', 'r', 't', 'b'].filter((k) => after[k] !== before[k]).sort();
      assert.deepEqual(changed, [v, h].filter(Boolean).sort(), `handle ${v ?? ''}${h ?? ''}`);
      if (v) rect[v] += dy;
      if (h) rect[h] += dx;
    }
    await shot(page, '34-rectangle-handles');
  });

  await step('the drawing toolbar can be moved and stays there', async () => {
    const toolbar = page.getByRole('toolbar', { name: 'Selected drawing' });
    const before = await toolbar.boundingBox();
    const grip = await page.getByRole('button', { name: /^Move toolbar/ }).boundingBox();
    await drag({ x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }, -250, -400);
    const after = await toolbar.boundingBox();
    assert.ok(after.x < before.x - 100 && after.y < before.y - 300, JSON.stringify({ before, after }));
    await page.keyboard.press('Escape');
    // The top edge sits 60px above where it was drawn, after the handle drags.
    const rect = await chartBox();
    await page.mouse.click(rect.x + rect.width * 0.4, rect.y + rect.height * 0.3 - 60);
    await toolbar.waitFor();
    const again = await toolbar.boundingBox();
    assert.ok(Math.abs(again.x - after.x) < 40 && Math.abs(again.y - after.y) < 4, JSON.stringify({ after, again }));
    await shot(page, '35-toolbar-moved');
    await page.keyboard.press('Escape');
  });
  holdClock(false);

  await step('the trash button offers drawings, indicators or both', async () => {
    await page.getByRole('button', { name: 'Indicators' }).click();
    await page.getByRole('textbox', { name: 'Search indicators' }).fill('Relative Strength Index');
    await page.locator('dialog button', { hasText: 'Relative Strength Index' }).first().click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const counts = async () => {
      const state = await stored(page);
      return [(state.drawings[BTC] ?? []).length, state.chart.indicators.length];
    };
    const [d, i] = await counts();
    await page.getByRole('button', { name: 'Remove objects' }).click();
    await page.getByRole('button', { name: `Remove ${d} drawings`, exact: true }).waitFor();
    await shot(page, '36-trash-menu');
    await page.getByRole('button', { name: `Remove ${d} drawings`, exact: true }).click();
    assert.deepEqual(await counts(), [0, i]);
    await page.keyboard.press('Control+z');
    await page.getByRole('button', { name: 'Remove objects' }).click();
    await page.getByRole('button', { name: new RegExp(`^Remove ${i} indicators?$`) }).click();
    assert.deepEqual(await counts(), [d, 0]);
    await page.keyboard.press('Control+z');
    await page.getByRole('button', { name: 'Remove objects' }).click();
    await page.getByRole('button', { name: new RegExp(`^Remove ${d} drawings & ${i} indicators?$`) }).click();
    assert.deepEqual(await counts(), [0, 0]);
  });

  await step('candle colours, borders and wicks can be changed', async () => {
    /** Pixels of exactly this colour on the price pane. */
    const painted = ([r, g, b]) => page.evaluate(([cr, cg, cb]) => {
      let hits = 0;
      for (const canvas of document.querySelectorAll('[data-testid=chart] canvas')) {
        if (canvas.width < 400 || canvas.height < 100) continue;
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > 200 && Math.abs(data[i] - cr) < 8 && Math.abs(data[i + 1] - cg) < 8 && Math.abs(data[i + 2] - cb) < 8) hits += 1;
        }
      }
      return hits;
    }, [r, g, b]);
    await page.getByRole('button', { name: 'Chart settings' }).click();
    await page.getByRole('tab', { name: 'Symbol' }).click();
    for (const [label, color] of [['Body up colour', '#2962ff'], ['Body down colour', '#ffffff']]) {
      await page.getByRole('button', { name: label, exact: true }).click();
      await page.getByRole('group', { name: `${label} palette` }).getByRole('button', { name: color }).click();
    }
    await page.getByRole('button', { name: 'Wick down colour', exact: true }).click();
    await shot(page, '37-candle-colours-dialog');
    await page.getByRole('button', { name: 'Wick down colour', exact: true }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(600);
    assert.ok((await painted([41, 98, 255])) > 500, 'up candles did not change colour');
    assert.equal((await stored(page)).chart.settings.candles.bodyDown, '#ffffff');
    await shot(page, '38-candle-colours');
    await page.getByRole('button', { name: 'Chart settings' }).click();
    await page.getByRole('button', { name: 'Reset to defaults' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(600);
    assert.ok((await painted([41, 98, 255])) < 100, 'defaults were not restored');
  });

  await step('changing the interface theme asks about the chart theme', async () => {
    await page.getByRole('button', { name: 'Light theme' }).click();
    await page.getByText(/switch the chart template.s theme too/).waitFor();
    await shot(page, '39-theme-prompt');
    await page.getByRole('button', { name: 'No', exact: true }).click();
    let state = await stored(page);
    assert.deepEqual([state.theme, state.chartTheme], ['light', 'dark']);
    await page.waitForTimeout(600);
    await shot(page, '40-light-ui-dark-chart');
    await page.getByRole('button', { name: 'Dark theme' }).click();
    assert.equal(await page.getByText(/switch the chart template.s theme too/).count(), 0, 'asked although the chart already matches');
    state = await stored(page);
    assert.deepEqual([state.theme, state.chartTheme], ['dark', 'dark']);
  });

  await step('economic calendar shows impact colours and filters', async () => {
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Economic calendar' }).click();
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    await panel.getByText('Test high-impact release').waitFor();
    assert.equal(await panel.locator('li[data-impact]').count(), 5);
    await shot(page, '41-calendar');
    await panel.getByRole('button', { name: /Low$/ }).click();
    assert.equal(await panel.getByText('Test low-impact release').count(), 0);
    await panel.getByLabel(/^Only USD for BTCUSD/).check();
    assert.equal(await panel.getByText('Test yen release').count(), 0);
    assert.equal(await panel.locator('li[data-impact]').count(), 2);
    await panel.getByLabel(/^Only USD for BTCUSD/).uncheck();
    await panel.getByRole('button', { name: /Low$/ }).click();
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
  });

  await step('weekly history starts where the daily history starts', async () => {
    for (const symbol of ['DERIV:XAUUSD', 'CAPITAL:XAUUSD']) {
      const { first, count } = await page.evaluate(async (id) => {
        const body = await (await fetch(`/api/market/candles?symbol=${id}&tf=1W&limit=1000`)).json();
        return { first: body.candles[0].time, count: body.candles.length };
      }, symbol);
      assert.ok(first <= HISTORY_FROM + 7 * 86_400 && count > 380, `${symbol}: ${first} (${count} bars)`);
    }
  });

  await step('date ranges, go to date and full history', async () => {
    await pickSymbol(page, 'XAUUSD');
    await expectStatus(page, /Deriv frxXAUUSD/);
    const ranges = page.getByRole('group', { name: 'Date range' });
    await ranges.getByRole('button', { name: 'Show all history' }).click();
    await expectStatus(page, /Deriv frxXAUUSD · built from 1D/);
    assert.equal((await stored(page)).chart.timeframe, '1M');
    await page.waitForTimeout(1200);
    await shot(page, '42-all-history');
    await ranges.getByRole('button', { name: 'Show 1 month' }).click();
    await expectStatus(page, /Deriv frxXAUUSD/);
    assert.equal((await stored(page)).chart.timeframe, '30m');
    await page.waitForTimeout(800);
    await ranges.getByRole('button', { name: 'Show 1 year' }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Go to date' }).click();
    await page.getByLabel('Go to date', { exact: false }).last().fill('2021-03-15');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await page.waitForTimeout(1500);
    await shot(page, '43-go-to-date');
    await page.getByRole('button', { name: 'Latest bars (Alt+A)' }).click();
  });

  await step('the about page carries the chart library notice', async () => {
    await page.goto('http://127.0.0.1:3100/about');
    await page.getByRole('link', { name: /tradingview\.com/i }).first().waitFor();
    await shot(page, '44-about');
  });

  await context.close();
}
