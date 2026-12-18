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
    const at = await plus.boundingBox();
    assert.ok(at.x > box.x + box.width * 0.85 && Math.abs(at.y + at.height / 2 - (box.y + box.height * 0.22)) < 4, JSON.stringify(at));
    await plus.hover();
    await page.waitForTimeout(300);
    // The price stays marked while the pointer rests on the button.
    const lined = () => page.evaluate((top) => {
      for (const canvas of document.querySelectorAll('[data-testid=chart] canvas')) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width < 400 || top < rect.top || top > rect.bottom) continue;
        const ratio = canvas.width / rect.width;
        for (let dy = -2; dy <= 2; dy += 1) {
          const y = Math.round((top - rect.top + dy) * ratio);
          const data = canvas.getContext('2d').getImageData(0, y, canvas.width, 1).data;
          let hits = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] > 150 && Math.abs(data[i] - 0x75) < 14 && Math.abs(data[i + 1] - 0x86) < 14 && Math.abs(data[i + 2] - 0x96) < 14) hits += 1;
          }
          if (hits > canvas.width * 0.2) return true;
        }
      }
      return false;
    }, box.y + box.height * 0.22);
    assert.ok(await lined(), 'no crosshair line under the + button');
    await shot(page, '31a-plus-hover');
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.8);
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Arrow pointer', exact: true }).click();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.22);
    await page.waitForTimeout(300);
    assert.ok(!(await lined()), 'the arrow pointer shows no crosshair over the chart');
    await plus.hover();
    await page.waitForTimeout(300);
    assert.ok(await lined(), 'no guide line under the + button with the arrow pointer');
    await shot(page, '31b-plus-hover-arrow');
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.22);
    await page.waitForTimeout(300);
    assert.ok(!(await lined()), 'the guide line stayed after leaving the button');
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Crosshair', exact: true }).click();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.22);
    await plus.hover();
    await plus.click();
    await shot(page, '32-plus-menu');
    // Live prices rescale the chart, so the price is the one the open menu names.
    const item = page.getByRole('menuitem', { name: /^Add alert on BTCUSD at / });
    const price = Number((await item.innerText()).split(' at ')[1]);
    await item.click();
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

  await step('an alert line drags by its line, label and handle, and deletes from the chart', async () => {
    const box = await chartBox();
    const level = async () => (await stored(page)).alerts[0].condition.value;
    const mark = page.locator('[data-alert]');
    const label = mark.getByRole('button', { name: /^Move or edit alert: BTCUSD Crossing / });
    await label.waitFor();
    /** The screen height of the line, which the label is centred on. */
    const rowOf = async () => {
      const at = await label.boundingBox();
      return at.y + at.height / 2;
    };
    await shot(page, '33a-alert-label');

    let before = await level();
    let y = await rowOf();
    await page.mouse.move(box.x + box.width * 0.3, y + 1);
    assert.equal(await page.getByTestId('chart').evaluate((e) => e.style.cursor), 'ns-resize');
    await drag({ x: box.x + box.width * 0.3, y: y + 1 }, 0, 70);
    const lower = await level();
    assert.ok(lower < before, `dragging down lowers the level: ${before} -> ${lower}`);
    assert.ok(Math.abs((await rowOf()) - (y + 70)) < 3, 'the line stays where it was dropped');

    before = lower;
    const at = await label.boundingBox();
    await drag({ x: at.x + 20, y: at.y + at.height / 2 }, 5, -50);
    const higher = await level();
    assert.ok(higher > before, `dragging the label up raises the level: ${before} -> ${higher}`);
    assert.match(await label.innerText(), new RegExp(String(Math.floor(higher))));

    const handle = await mark.locator('[data-alert-handle]').boundingBox();
    y = await rowOf();
    await drag({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, 0, 30);
    assert.ok((await level()) < higher);

    // Escape abandons a drag.
    before = await level();
    y = await rowOf();
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, y + 60, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await level(), before);
    assert.ok(Math.abs((await rowOf()) - y) < 2);

    await label.dblclick();
    await page.getByRole('dialog').getByRole('heading', { name: /Edit alert on BTCUSD/ }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await level(), before);

    await mark.getByRole('button', { name: /^Delete alert: / }).click();
    assert.equal((await stored(page)).alerts.length, 0);
    assert.equal(await mark.count(), 0);
  });

  await step('a rectangle resizes from all four sides and all four corners', async () => {
    const box = await chartBox();
    const rect = { l: box.x + box.width * 0.3, r: box.x + box.width * 0.55, t: box.y + box.height * 0.3, b: box.y + box.height * 0.55 };
    await chooseTool(page, 'Shapes', 'Rectangle');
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
    const removeDrawings = page.getByRole('button', { name: new RegExp(`^Remove ${d} drawings?$`) });
    await removeDrawings.waitFor();
    await shot(page, '36-trash-menu');
    await removeDrawings.click();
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

  await step('starred tools go on a movable favourites toolbar, and the new line tools draw', async () => {
    const bar = page.getByRole('toolbar', { name: 'Favourite drawing tools' });
    assert.equal(await bar.count(), 0);
    await page.getByRole('button', { name: 'Lines tools' }).click();
    for (const tool of ['Trend line', 'Horizontal ray', 'Parallel channel']) {
      await page.getByRole('button', { name: `Add ${tool} to favourites` }).click();
    }
    await shot(page, '34a-lines-menu');
    await page.keyboard.press('Escape');
    await bar.waitFor();
    assert.deepEqual((await stored(page)).favoriteTools, ['trend', 'hray', 'channel']);
    assert.equal(await bar.getByRole('button', { name: /^Favourite tool: / }).count(), 3);

    // Each starred tool can be dragged to another place on the bar, and the order is kept.
    const order = () => bar.getByRole('button', { name: /^Favourite tool: / }).evaluateAll((list) => list.map((b) => b.dataset.favoriteTool));
    const channel = await bar.getByRole('button', { name: 'Favourite tool: Parallel channel' }).boundingBox();
    const trendLine = await bar.getByRole('button', { name: 'Favourite tool: Trend line' }).boundingBox();
    await page.mouse.move(channel.x + channel.width / 2, channel.y + channel.height / 2);
    await page.mouse.down();
    await page.mouse.move(trendLine.x + 6, trendLine.y + trendLine.height / 2, { steps: 12 });
    await page.mouse.up();
    assert.deepEqual(await order(), ['channel', 'trend', 'hray']);
    assert.deepEqual((await stored(page)).favoriteTools, ['channel', 'trend', 'hray']);
    // Dropping it was not a choice of the tool.
    assert.equal(await page.getByRole('toolbar', { name: 'Parallel channel tool' }).count(), 0);
    assert.equal(await bar.getByRole('button', { name: 'Favourite tool: Parallel channel' }).getAttribute('aria-pressed'), 'false');
    // The keyboard does the same: Alt with an arrow key moves the focused tool.
    await bar.getByRole('button', { name: 'Favourite tool: Parallel channel' }).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowRight');
    assert.deepEqual((await stored(page)).favoriteTools, ['trend', 'hray', 'channel']);
    await page.keyboard.press('Escape');

    const before = (await drawings()).length;
    await bar.getByRole('button', { name: 'Favourite tool: Horizontal ray' }).click();
    await clickChart(page, 0.45, 0.36);
    await bar.getByRole('button', { name: 'Favourite tool: Parallel channel' }).click();
    await clickChart(page, 0.15, 0.7);
    await clickChart(page, 0.4, 0.55);
    await clickChart(page, 0.3, 0.8);
    await page.keyboard.press('Alt+c');
    await clickChart(page, 0.7, 0.62);
    const pick = async (tool, from, to) => {
      await chooseTool(page, 'Lines', tool);
      await clickChart(page, ...from);
      await clickChart(page, ...to);
    };
    await pick('Info line', [0.5, 0.52], [0.62, 0.3]);
    await pick('Trend angle', [0.18, 0.46], [0.32, 0.24]);
    await page.keyboard.press('Alt+j');
    await clickChart(page, 0.8, 0.82);
    const added = (await drawings()).slice(before);
    assert.deepEqual(added.map((d) => [d.type, d.points.length]),
      [['hray', 1], ['channel', 3], ['cross', 1], ['info', 2], ['angle', 2], ['hray', 1]]);

    // A horizontal ray starts at its point: only the right side picks it up.
    await page.keyboard.press('Escape');
    const box = await chartBox();
    const toolbar = page.getByRole('toolbar', { name: 'Selected drawing' });
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.36);
    assert.equal(await toolbar.count(), 0);
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.36);
    await toolbar.getByText('Horizontal ray').waitFor();
    await shot(page, '34b-new-tools');
    await page.keyboard.press('Escape');

    const grip = bar.getByRole('button', { name: /^Move favourites toolbar/ });
    const start = await bar.boundingBox();
    const hold = await grip.boundingBox();
    await drag({ x: hold.x + hold.width / 2, y: hold.y + hold.height / 2 }, -200, 120);
    const moved = await bar.boundingBox();
    assert.ok(Math.abs(moved.x - (start.x - 200)) < 3 && Math.abs(moved.y - (start.y + 120)) < 3, JSON.stringify([start, moved]));
    await page.reload();
    await expectStatus(page, /Live · Binance BTCUSDT/);
    await bar.waitFor();
    const kept = await bar.boundingBox();
    assert.ok(Math.abs(kept.x - moved.x) < 3 && Math.abs(kept.y - moved.y) < 3, JSON.stringify([moved, kept]));

    // Pointers can be starred too.
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    for (const pointer of ['Crosshair', 'Arrow pointer']) {
      await page.getByRole('button', { name: `Add ${pointer} to favourites` }).click();
    }
    await shot(page, '34c-cursor-menu');
    await page.keyboard.press('Escape');
    await bar.getByRole('button', { name: 'Favourite tool: Arrow pointer' }).click();
    assert.equal((await stored(page)).cursor, 'arrow');
    await bar.getByRole('button', { name: 'Favourite tool: Trend line' }).click();
    await bar.getByRole('button', { name: 'Favourite tool: Crosshair' }).click();
    assert.equal((await stored(page)).cursor, 'cross');
    assert.equal(await bar.getByRole('button', { name: 'Favourite tool: Trend line' }).getAttribute('aria-pressed'), 'false');
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    for (const pointer of ['Crosshair', 'Arrow pointer']) {
      await page.getByRole('button', { name: `Remove ${pointer} from favourites` }).click();
    }
    await page.keyboard.press('Escape');

    const switchBar = page.getByRole('button', { name: 'Favourite tools toolbar', exact: true });
    await switchBar.click();
    assert.equal(await bar.count(), 0);
    await switchBar.click();
    await bar.waitFor();
    await page.getByRole('button', { name: 'Lines tools' }).click();
    for (const tool of ['Trend line', 'Horizontal ray', 'Parallel channel']) {
      await page.getByRole('button', { name: `Remove ${tool} from favourites` }).click();
    }
    await page.keyboard.press('Escape');
    assert.equal(await bar.count(), 0);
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

  await step('news: card, list, article view, sources and replay', async () => {
    await pickSymbol(page, 'EURUSD', 'DERIV');
    const card = page.getByRole('region', { name: 'Market news' });
    await card.getByText('EUR/USD edges higher ahead of the ECB').waitFor();
    // Only stories about the market: the oil story is filtered out, central bank releases are kept.
    assert.equal(await card.getByText('Oil jumps').count(), 0);
    await shot(page, '56-news-card');
    await card.getByRole('button', { name: /More news/ }).click();
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    const list = panel.getByRole('list', { name: 'News about EURUSD' });
    await list.waitFor();
    const headlines = await list.locator('li').allInnerTexts();
    assert.ok(headlines.some((h) => h.includes('Test Fed statement on policy')), 'Fed feed shown');
    assert.ok(headlines.some((h) => h.includes('Test ECB press release')), 'ECB feed shown');
    assert.ok(headlines.some((h) => h.includes('Dollar index slips')), 'older Finnhub story shown');
    assert.ok(!headlines.some((h) => h.includes('Oil jumps')), 'unrelated story filtered');
    // Newest first.
    assert.ok(headlines[0].includes('EUR/USD edges higher'), headlines[0]);
    await shot(page, '57-news-list');
    await panel.getByText('Test Fed statement on policy').click();
    await panel.getByRole('heading', { name: 'Test Fed statement on policy' }).waitFor();
    // The whole story is read here: nothing sends the reader away to see it.
    await panel.getByText(/Paragraph 5: the committee decided/).waitFor();
    await panel.getByRole('heading', { name: 'Implementation note' }).waitFor();
    assert.equal(await panel.getByRole('link', { name: /Read the full article/ }).count(), 0);
    assert.equal(await panel.getByText(/alert\(1\)|Subscribe to our newsletter/).count(), 0, 'page furniture and scripts are not shown');
    assert.equal(await panel.getByRole('link').filter({ hasText: /fixture|127\.0\.0\.1|localhost/ }).count(), 0);
    await shot(page, '58-news-article');
    await panel.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: /News/ }).click();
    await list.waitFor();
    // A story whose page cannot be read still shows the service's summary, says why, and offers the original.
    await panel.getByText('EUR/USD edges higher ahead of the ECB').first().click();
    await panel.getByText(/could not be loaded|Above is the summary/).waitFor();
    await panel.getByText('The euro firmed against the dollar as traders waited for the ECB.').waitFor();
    await panel.getByRole('link', { name: /Open at news\.example/ }).waitFor();
    await panel.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: /News/ }).click();
    await list.waitFor();
    // Sources and what is missing, stated plainly.
    await panel.getByText('Sources', { exact: true }).click();
    await panel.getByText(/Marketaux.*MARKETAUX_API_TOKEN/).waitFor();
    // Opening a card headline goes straight to its article.
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    await card.getByRole('button', { name: /Test ECB press release/ }).click();
    await panel.getByRole('heading', { name: 'Test ECB press release' }).waitFor();
    await panel.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: /News/ }).click();
    // A market no service covers says so instead of staying empty.
    await pickSymbol(page, 'BTCUSD', 'BINANCE');
    await panel.getByText('No recent stories for BTCUSD.').waitFor();
    // Bar replay hides news, so today's headlines cannot reveal the future.
    await pickSymbol(page, 'EURUSD', 'DERIV');
    await page.getByRole('banner').getByRole('button', { name: 'Bar replay' }).click();
    await panel.getByText(/News is hidden during bar replay/).waitFor();
    await page.getByRole('toolbar', { name: 'Bar replay' }).getByRole('button', { name: 'Exit replay' }).click();
    await panel.getByRole('list', { name: 'News about EURUSD' }).waitFor();
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    await pickSymbol(page, 'BTCUSD', 'BINANCE');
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
    // Changing the timeframe while scrolled back stays at that date: the screenshots before and after show the same area.
    await page.getByRole('button', { name: 'Go to date' }).click();
    await page.getByLabel('Go to date', { exact: false }).last().fill(new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await page.waitForTimeout(1500);
    await shot(page, '43b-before-timeframe-change');
    await page.getByRole('button', { name: 'Timeframe 1H', exact: true }).click();
    await expectStatus(page, /Deriv frxXAUUSD/);
    // Older bars are loaded page by page until the date is covered, then the view moves there.
    await page.getByText('Loading older bars').waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await shot(page, '43c-after-timeframe-change');
    // Scrolled back, a button on the chart brings the newest bars back, and it goes away once they are shown.
    const latest = page.getByRole('button', { name: 'Jump to the latest bar' });
    await latest.waitFor({ state: 'visible', timeout: 5000 });
    await latest.click();
    await latest.waitFor({ state: 'hidden', timeout: 5000 });
    await shot(page, '43d-jumped-to-latest');
    await page.getByRole('button', { name: 'Latest bars (Alt+A)' }).click();
  });

  await step('the about page carries the chart library notice', async () => {
    await page.goto('http://127.0.0.1:3100/about');
    await page.getByRole('link', { name: /tradingview\.com/i }).first().waitFor();
    await shot(page, '44-about');
  });

  await context.close();
}
