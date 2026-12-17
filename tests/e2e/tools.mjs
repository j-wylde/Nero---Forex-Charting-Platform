/** Browser steps for text alignment, position fills, the new tools, the right-click menu and keyboard input. */
import assert from 'node:assert/strict';
import { holdClock } from './fixtureServer.mjs';

export async function drawingTools({ open, step: run, shot, stored, expectStatus, clickChart, chooseTool }) {
  const { context, page } = await open({ viewport: { width: 1440, height: 900 } });
  // Records where text is painted, as a fraction of its canvas, so it can be checked.
  await context.addInitScript(() => {
    window.painted = new Map();
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      const m = this.getTransform();
      window.painted.set(String(text), { x: (m.a * x + m.c * y + m.e) / this.canvas.width, width: this.canvas.width, at: performance.now() });
      return original.call(this, text, x, y, ...rest);
    };
  });
  let failures = 0;
  const step = (name, body) => run(name, () => body().catch(async (error) => {
    failures += 1;
    await shot(page, `failure-tools-${failures}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    throw new Error(`${error.message}\n${error.stack.split('\n').find((l) => l.includes('tools.mjs')) ?? ''}`);
  }));
  const BTC = 'BINANCE:BTCUSD';
  const drawings = async () => (await stored(page)).drawings[BTC] ?? [];
  const last = async () => (await drawings()).at(-1);
  const chartBox = () => page.getByTestId('chart').boundingBox();
  const painted = (pattern) => page.waitForFunction((source) => {
    const found = [...window.painted].find(([text]) => new RegExp(source).test(text));
    return found ? { text: found[0], ...found[1] } : null;
  }, pattern.source, { timeout: 5000 }).then((h) => h.jsonValue());
  /** Screen columns showing the default drawing blue, near the top of the price pane. */
  const columns = () => page.evaluate(() => {
    const out = [];
    for (const canvas of document.querySelectorAll('[data-testid=chart] canvas')) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 400 || rect.height < 100) continue;
      const y = Math.round(canvas.height * 0.12);
      const data = canvas.getContext('2d').getImageData(0, y, canvas.width, 1).data;
      for (let x = 0; x < canvas.width; x += 1) if (Math.abs(data[x * 4] - 76) < 8 && Math.abs(data[x * 4 + 1] - 141) < 8 && data[x * 4 + 2] > 245) out.push(Math.round(rect.x + x * rect.width / canvas.width));
    }
    return out;
  });
  const clear = async () => {
    await page.keyboard.press('Escape');
    if (!(await drawings()).length) return;
    await page.getByRole('button', { name: 'Remove objects' }).click();
    await page.getByRole('button', { name: /^Remove \d+ drawings?$/ }).click();
  };

  /** Pixels of the default drawing blue anywhere on the price pane. */
  const blue = () => page.evaluate(() => {
    let hits = 0;
    for (const canvas of document.querySelectorAll('[data-testid=chart] canvas')) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 400 || rect.height < 100) continue;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 76) < 8 && Math.abs(data[i + 1] - 141) < 8 && data[i + 2] > 245) hits += 1;
    }
    return hits;
  });

  await page.goto('http://127.0.0.1:3100');
  await expectStatus(page, /Live · Binance BTCUSDT/);
  await page.waitForTimeout(500);
  holdClock(true);
  await page.waitForTimeout(1200);

  await step('text on a ray aligned right reaches the price scale', async () => {
    await chooseTool(page, 'Lines', 'Ray');
    await clickChart(page, 0.25, 0.3);
    await clickChart(page, 0.4, 0.3);
    await page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Edit text' }).click();
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('WEEKLY LOW');
    await page.getByLabel('Horizontal alignment').selectOption({ label: 'Right' });
    await page.getByLabel('Vertical alignment').selectOption({ label: 'Middle' });
    await shot(page, '40a-text-settings');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.evaluate(() => window.painted.clear());
    await clickChart(page, 0.6, 0.6);
    await page.mouse.move(700, 500);
    const text = await painted(/^WEEKLY LOW$/);
    assert.ok(text.x > 0.85, JSON.stringify(text));
    await shot(page, '40b-ray-text-right');
    await clear();
  });

  await step('a position stays pending until price reaches its entry', async () => {
    await page.evaluate(() => window.painted.clear());
    // The entry is put under the lowest prices on screen.
    await chooseTool(page, 'Positions', 'Long position');
    await clickChart(page, 0.8, 0.93);
    assert.equal((await last()).type, 'long');
    await painted(/· Pending/);
    assert.equal(await page.evaluate(() => [...window.painted.keys()].some((t) => /\bOpen\b|Closed/.test(t))), false);
    await shot(page, '41-position-pending');
    await clear();
  });

  await step('multi-point patterns, brush, path, shapes and stickers are placed', async () => {
    await chooseTool(page, 'Patterns', 'XABCD pattern');
    for (const [x, y] of [[0.08, 0.5], [0.14, 0.2], [0.2, 0.4], [0.26, 0.25], [0.32, 0.55]]) await clickChart(page, x, y);
    assert.deepEqual([(await last()).type, (await last()).points.length], ['xabcd', 5]);

    await chooseTool(page, 'Fibonacci', 'Trend-based Fib extension');
    for (const [x, y] of [[0.4, 0.7], [0.46, 0.5], [0.52, 0.6]]) await clickChart(page, x, y);
    assert.deepEqual([(await last()).type, (await last()).points.length], ['fibext', 3]);

    await chooseTool(page, 'Shapes', 'Brush');
    const box = await chartBox();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) await page.mouse.move(box.x + box.width * (0.6 + i * 0.015), box.y + box.height * (0.2 + (i % 2) * 0.08), { steps: 3 });
    await page.mouse.up();
    assert.equal((await last()).type, 'brush');
    assert.ok((await last()).points.length > 5);

    // Enter ends a path, even though the tool was picked from a menu.
    await chooseTool(page, 'Shapes', 'Path');
    for (const [x, y] of [[0.6, 0.65], [0.66, 0.5], [0.72, 0.7]]) await clickChart(page, x, y);
    await page.keyboard.press('Enter');
    assert.deepEqual([(await last()).type, (await last()).points.length], ['path', 3]);

    await chooseTool(page, 'Shapes', 'Ellipse');
    await clickChart(page, 0.76, 0.2);
    await clickChart(page, 0.86, 0.35);
    assert.equal((await last()).type, 'ellipse');

    await page.getByRole('button', { name: 'Icons and stickers' }).click();
    await page.getByRole('button', { name: /^Sticker / }).nth(2).click();
    await clickChart(page, 0.5, 0.85);
    assert.equal((await last()).type, 'sticker');
    await page.keyboard.press('Escape');
    await page.mouse.move(700, 300);
    await shot(page, '42-new-tools');
    await clear();
  });

  await step('the right-click menu acts on a drawing and on the chart', async () => {
    await chooseTool(page, 'Lines', 'Horizontal line');
    await clickChart(page, 0.4, 0.4);
    await page.keyboard.press('Escape');
    const box = await chartBox();
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Horizontal line actions' });
    await menu.waitFor();
    await shot(page, '43a-drawing-menu');
    await menu.getByRole('menuitem', { name: 'Clone' }).click();
    assert.equal((await drawings()).length, 2);
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.7, { button: 'right' });
    const chart = page.getByRole('menu', { name: 'Chart actions' });
    await chart.waitFor();
    await shot(page, '43b-chart-menu');
    await chart.getByRole('menuitem', { name: /^Draw horizontal line at / }).click();
    assert.equal((await drawings()).length, 3);
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.7, { button: 'right' });
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('menu').count(), 0);
    await clear();
  });

  await step('search and indicator dialogs are ready for typing', async () => {
    await page.getByRole('button', { name: 'Search symbols' }).click();
    await page.getByRole('textbox', { name: 'Search markets' }).waitFor();
    await page.keyboard.type('eth');
    assert.equal(await page.getByRole('textbox', { name: 'Search markets' }).inputValue(), 'eth');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Indicators' }).click();
    await page.getByRole('textbox', { name: 'Search indicators' }).waitFor();
    await page.keyboard.type('rsi');
    assert.equal(await page.getByRole('textbox', { name: 'Search indicators' }).inputValue(), 'rsi');
    await page.keyboard.press('Escape');
  });

  await step('typing a number changes the interval; shortcuts have a help dialog', async () => {
    await clickChart(page, 0.5, 0.5);
    await page.keyboard.press('1');
    const input = page.getByRole('textbox', { name: 'Interval' });
    await input.waitFor();
    await page.keyboard.type('5');
    assert.equal(await input.inputValue(), '15');
    await shot(page, '44-interval');
    await page.keyboard.press('Enter');
    await expectStatus(page, /Live/);
    assert.equal((await stored(page)).chart.timeframe, '15m');
    await page.keyboard.press('?');
    await page.getByRole('dialog').getByText('Keyboard shortcuts').waitFor();
    await shot(page, '45-shortcuts');
    await page.keyboard.press('Escape');
  });

  await step('arrow keys move the selected drawing, as one undo step', async () => {
    await clear();
    await chooseTool(page, 'Lines', 'Trend line');
    await clickChart(page, 0.3, 0.6);
    await clickChart(page, 0.5, 0.4);
    const start = (await last()).points;
    const step = 900;
    // Focus is still wherever the tool was picked; the keys must work from there.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    let now = (await last()).points;
    assert.deepEqual(now.map((p, i) => p.time - start[i].time), [step * 2, step * 2]);
    assert.ok(now.every((p, i) => p.price > start[i].price), JSON.stringify([start, now]));
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowDown');
    now = (await last()).points;
    assert.deepEqual(now.map((p, i) => p.time - start[i].time), [-8 * step, -8 * step]);
    assert.ok(now.every((p, i) => p.price < start[i].price));
    await page.keyboard.press('Control+z');
    assert.deepEqual((await last()).points, start);
    await page.getByRole('button', { name: 'Lock all drawings' }).click();
    await page.keyboard.press('ArrowRight');
    assert.deepEqual((await last()).points, start);
    await page.getByRole('button', { name: 'Unlock all drawings' }).click();
    await clear();
  });

  await step('the Visibility tab hides a drawing on chosen intervals; Cancel undoes', async () => {
    await chooseTool(page, 'Lines', 'Horizontal line');
    await clickChart(page, 0.4, 0.4);
    const settings = () => page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Drawing settings' }).click();
    const minutes = page.getByRole('group', { name: 'Minutes' });
    // The test data's price range changes with the clock, so a line at 40% height can fall outside the
    // 5 minute range. Put it at the current price, which every interval shows.
    const row = await page.locator('li[data-symbol="BINANCE:BTCUSD"]').innerText();
    const current = Number(row.match(/\d[\d,]*\.\d+/)?.[0].replace(/,/g, ''));
    assert.ok(current > 1000, `no price in the watchlist row: ${row}`);
    await settings();
    await page.getByRole('tab', { name: 'Coordinates' }).click();
    await page.getByRole('spinbutton', { name: 'Point 1 price' }).fill(String(current));
    await page.getByRole('spinbutton', { name: 'Point 1 price' }).press('Enter');
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await settings();
    await page.getByRole('tab', { name: 'Visibility' }).click();
    await minutes.getByRole('checkbox').uncheck();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal((await last()).visibility, undefined);
    await settings();
    await page.getByRole('tab', { name: 'Visibility' }).click();
    await page.getByRole('spinbutton', { name: 'Minutes maximum' }).fill('5');
    await page.getByRole('spinbutton', { name: 'Minutes maximum' }).press('Enter');
    await page.getByRole('slider', { name: 'Hours from' }).press('ArrowRight');
    await shot(page, '48-visibility');
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    const saved = (await last()).visibility;
    assert.deepEqual([saved.minutes, saved.hours.min], [{ on: true, min: 1, max: 5 }, 2]);
    await page.keyboard.press('Escape');
    // This chart is on 15 minutes, outside 1 to 5; its price label goes with it.
    await page.waitForTimeout(400);
    assert.ok((await blue()) < 50, 'still drawn on 15m');
    await page.getByRole('button', { name: 'Timeframe 5m', exact: true }).click();
    await expectStatus(page, /Live/);
    await page.waitForTimeout(700);
    assert.ok((await blue()) > 300, 'missing on 5m');
    await page.getByRole('button', { name: 'Timeframe 15m', exact: true }).click();
    await expectStatus(page, /Live/);
    await page.getByRole('button', { name: 'Remove objects' }).click();
    await page.getByRole('button', { name: /^Remove \d+ drawings?$/ }).click();
  });

  await step('drawing while all drawings are hidden keeps the earlier ones', async () => {
    await chooseTool(page, 'Lines', 'Horizontal line');
    await clickChart(page, 0.4, 0.3);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Hide all drawings' }).click();
    await chooseTool(page, 'Lines', 'Horizontal line');
    await clickChart(page, 0.4, 0.6);
    assert.equal((await drawings()).length, 2);
    await clear();
  });

  await step('stay in drawing mode, lock all, eraser and animations off', async () => {
    await page.getByRole('button', { name: 'Stay in drawing mode' }).click();
    await chooseTool(page, 'Lines', 'Vertical line');
    await clickChart(page, 0.3, 0.5);
    await clickChart(page, 0.5, 0.5);
    assert.equal((await drawings()).length, 2);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Stay in drawing mode' }).click();

    // Changing the pointer must not move the chart under the drawings.
    const lines = await columns();
    assert.ok(lines.length >= 2, JSON.stringify(lines));
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Eraser', exact: true }).click();
    const box0 = await chartBox();
    await page.mouse.move(box0.x + box0.width * 0.15, box0.y + box0.height * 0.5);
    await page.waitForTimeout(300);
    assert.deepEqual((await columns()).map((x) => Math.round(x / 3)), lines.map((x) => Math.round(x / 3)));
    await clickChart(page, 0.5, 0.5);
    assert.equal((await drawings()).length, 1);
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.getByRole('button', { name: 'Crosshair', exact: true }).click();

    await page.getByRole('button', { name: 'Lock all drawings' }).click();
    const before = await last();
    const box = await chartBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual((await last()).points, before.points);
    await page.getByRole('button', { name: 'Unlock all drawings' }).click();

    await page.getByRole('button', { name: 'Chart settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Canvas' }).click();
    await page.getByLabel('Animations and momentum scrolling').uncheck();
    await shot(page, '46-settings-canvas');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await page.locator('[data-motion=off]').count() > 0, true);
    await clear();
  });

  await step('object tree: select, hide, lock, clone, reorder, remove; data window', async () => {
    await clear();
    await page.keyboard.press('Alt+h');
    await clickChart(page, 0.5, 0.3);
    await page.keyboard.press('Alt+v');
    await clickChart(page, 0.6, 0.4);
    await page.getByRole('button', { name: 'Indicators' }).click();
    await page.getByRole('textbox', { name: 'Search indicators' }).fill('Relative Strength Index');
    await page.locator('dialog button', { hasText: 'Relative Strength Index' }).first().click();
    await page.keyboard.press('Escape');
    const panel = page.getByRole('complementary', { name: 'Market panel' });
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Object tree and data window' }).click();
    const tree = panel.getByRole('list', { name: 'Chart objects' });
    await tree.getByText('BTCUSD · Binance, 15m').waitFor();
    await panel.getByRole('list', { name: 'Indicators in their own panes' }).getByRole('button', { name: /^RSI/ }).first().waitFor();
    assert.match((await tree.locator('li[data-object]').allInnerTexts()).join('|'), /Horizontal line[\s\S]*Vertical line/);

    await tree.getByRole('button', { name: /^Horizontal line/ }).first().click();
    await page.getByRole('toolbar', { name: 'Selected drawing' }).waitFor();
    await panel.getByRole('button', { name: 'Hide Horizontal line' }).click();
    assert.equal((await drawings())[0].hidden, true);
    await panel.getByRole('button', { name: 'Show Horizontal line' }).click();
    await panel.getByRole('button', { name: 'Lock Horizontal line' }).click();
    assert.equal((await drawings())[0].locked, true);
    await panel.getByRole('button', { name: 'Unlock Horizontal line' }).click();

    await tree.getByRole('button', { name: /^Horizontal line/ }).first().click();
    await panel.getByRole('button', { name: 'Bring drawing to front' }).click();
    assert.deepEqual((await drawings()).map((d) => d.type), ['vline', 'hline']);
    await panel.getByRole('button', { name: 'Send drawing to back' }).click();
    assert.deepEqual((await drawings()).map((d) => d.type), ['hline', 'vline']);
    await panel.getByRole('button', { name: 'Clone the selected object' }).click();
    assert.equal((await drawings()).length, 3);
    await panel.getByRole('button', { name: /^RSI/ }).first().click();
    await panel.getByRole('button', { name: 'Clone the selected object' }).click();
    assert.equal((await stored(page)).chart.indicators.filter((i) => i.type === 'rsi').length, 2);
    await tree.getByRole('button', { name: /^Vertical line/ }).first().dblclick();
    await page.getByRole('heading', { name: 'Vertical line settings' }).waitFor();
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await shot(page, '49-object-tree-panel');

    await panel.getByRole('tab', { name: 'Data window' }).click();
    await panel.getByText('Volume', { exact: true }).first().waitFor();
    await panel.getByText('Change', { exact: true }).waitFor();
    await shot(page, '50-data-window');
    await panel.getByRole('tab', { name: 'Object tree' }).click();

    await panel.getByRole('button', { name: 'Remove Vertical line' }).click();
    assert.equal((await drawings()).length, 2);
    await panel.getByRole('button', { name: 'Remove objects from this chart' }).click();
    await page.getByRole('button', { name: 'Remove everything' }).click();
    assert.equal((await drawings()).length, 0);
    assert.equal((await stored(page)).chart.indicators.some((i) => i.type === 'rsi'), false);
    await panel.getByText('Nothing added yet.', { exact: false }).waitFor();
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
  });

  await step('each thing shows the cursor that matches what it does; dialogs and the replay bar can be dragged', async () => {
    await clear();
    const box = await chartBox();
    /** The cursor actually shown at a screen position. */
    const cursorAt = (x, y) => page.evaluate(([px, py]) => getComputedStyle(document.elementFromPoint(px, py)).cursor, [x, y]);
    const centre = async (locator) => {
      const b = await locator.boundingBox();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    await page.keyboard.press('Alt+h');
    await clickChart(page, 0.5, 0.3);
    await page.keyboard.press('Escape');
    const on = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.3 };
    const off = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.6 };
    await page.mouse.move(off.x, off.y);
    assert.equal(await cursorAt(off.x, off.y), 'crosshair');
    await page.mouse.move(on.x, on.y);
    assert.equal(await cursorAt(on.x, on.y), 'move');
    await page.mouse.down();
    assert.equal(await cursorAt(on.x, on.y), 'move');
    await page.mouse.move(on.x, on.y + 40, { steps: 5 });
    assert.equal(await cursorAt(on.x, on.y + 40), 'move');
    await page.mouse.up();
    assert.equal(await cursorAt(on.x, on.y + 40), 'move');
    // Dragging the chart itself shows the closed hand, and only then.
    await page.mouse.move(off.x, off.y);
    await page.mouse.down();
    await page.mouse.move(off.x + 60, off.y, { steps: 5 });
    assert.equal(await cursorAt(off.x + 60, off.y), 'grabbing');
    await page.mouse.up();
    await page.mouse.move(off.x + 61, off.y);
    assert.equal(await cursorAt(off.x + 61, off.y), 'crosshair');

    // The divider above an indicator's own pane is draggable too.
    await page.getByRole('button', { name: 'Indicators' }).click();
    await page.getByRole('textbox', { name: 'Search indicators' }).fill('Relative Strength Index');
    await page.locator('dialog button', { hasText: 'Relative Strength Index' }).first().click();
    await page.keyboard.press('Escape');
    const divider = page.locator('[data-price-surface] [style*="cursor: row-resize"]').last();
    await divider.waitFor({ state: 'attached' });
    assert.equal(await divider.evaluate((e) => getComputedStyle(e).cursor), 'row-resize');
    await page.getByRole('button', { name: 'Undo' }).click();

    const edge = await centre(page.getByRole('separator', { name: 'Resize panel' }).first());
    assert.match(await cursorAt(edge.x, edge.y), /^(col|row)-resize$/);
    const row = await centre(page.locator('li[data-symbol="BINANCE:ETHUSD"]').getByRole('button').first());
    assert.equal(await cursorAt(row.x, row.y), 'pointer');

    // The settings dialog is dragged by its header and stays on screen.
    await page.getByRole('button', { name: 'Chart settings', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const heading = dialog.getByRole('heading', { name: 'Chart settings' });
    const start = await dialog.boundingBox();
    let at = await centre(heading);
    assert.equal(await cursorAt(at.x, at.y), 'move');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 300, at.y - 50, { steps: 6 });
    await page.mouse.up();
    const moved = await dialog.boundingBox();
    assert.ok(Math.abs(moved.x - (start.x - 300)) < 3 && Math.abs(moved.y - (start.y - 50)) < 3, JSON.stringify({ start, moved }));
    assert.ok(Math.abs(moved.width - start.width) < 2, 'the dialog keeps its width');
    await dialog.getByRole('tab', { name: 'Canvas' }).click();
    await shot(page, '51-dialog-dragged');
    at = await centre(heading);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(-400, 2000, { steps: 6 });
    await page.mouse.up();
    const cornered = await dialog.boundingBox();
    const view = page.viewportSize();
    assert.ok(cornered.x >= 0 && cornered.y + cornered.height <= view.height + 1, JSON.stringify(cornered));
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    // The replay bar can be pulled out over the chart and docked again.
    await page.getByRole('banner').getByRole('button', { name: 'Bar replay' }).click();
    const bar = page.getByRole('toolbar', { name: 'Bar replay' });
    const docked = await bar.boundingBox();
    const grip = await centre(bar.getByRole('button', { name: /^Move replay bar/ }));
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x + 80, grip.y - 300, { steps: 6 });
    await page.mouse.up();
    const floating = await bar.boundingBox();
    assert.ok(floating.y < docked.y - 200, JSON.stringify({ docked, floating }));
    await shot(page, '52-replay-floating');
    await bar.getByRole('button', { name: 'Dock replay bar' }).click();
    assert.ok(Math.abs((await bar.boundingBox()).y - docked.y) < 3);
    await bar.getByRole('button', { name: 'Exit replay' }).click();
    await expectStatus(page, /Live/);
    await clear();
  });

  await step('resizing a rectangle shows resize arrows, not a hand', async () => {
    await clear();
    const box = await chartBox();
    const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
    const cursorAt = (x, y) => page.evaluate(([px, py]) => getComputedStyle(document.elementFromPoint(px, py)).cursor, [x, y]);
    await chooseTool(page, 'Shapes', 'Rectangle');
    await clickChart(page, 0.3, 0.3);
    await clickChart(page, 0.5, 0.55);
    assert.equal((await last()).type, 'rect');
    const a = at(0.3, 0.3);
    const b = at(0.5, 0.55);
    const hover = async (x, y) => { await page.mouse.move(x - 30, y - 30); await page.mouse.move(x, y, { steps: 3 }); return cursorAt(x, y); };
    assert.equal(await hover(a.x, a.y), 'nwse-resize', 'top-left corner');
    assert.equal(await hover(b.x, b.y), 'nwse-resize', 'bottom-right corner');
    assert.equal(await hover(b.x, a.y), 'nesw-resize', 'top-right corner');
    assert.equal(await hover(a.x, b.y), 'nesw-resize', 'bottom-left corner');
    assert.equal(await hover((a.x + b.x) / 2, a.y), 'ns-resize', 'top side');
    assert.equal(await hover(a.x, (a.y + b.y) / 2), 'ew-resize', 'left side');
    assert.equal(await hover(b.x, (a.y + b.y) / 2), 'ew-resize', 'right side');
    assert.equal(await hover((a.x + b.x) / 2, b.y), 'ns-resize', 'bottom side');
    // The arrow stays while the side is dragged, and the shape really widens.
    const before = await last();
    await page.mouse.move(b.x, (a.y + b.y) / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, (a.y + b.y) / 2, { steps: 5 });
    assert.equal(await cursorAt(b.x + 60, (a.y + b.y) / 2), 'ew-resize');
    await page.mouse.up();
    const after = await last();
    assert.ok(Math.max(...after.points.map((p) => p.time)) > Math.max(...before.points.map((p) => p.time)), 'right edge moved');
    assert.equal(Math.min(...after.points.map((p) => p.time)), Math.min(...before.points.map((p) => p.time)), 'left edge stayed');
    // Inside the shape it is a move cursor; empty chart keeps the crosshair; locking turns it into a pointer.
    await page.mouse.move(a.x + 5, a.y + 5);
    await page.mouse.move((a.x + b.x) / 2 + 20, a.y + 6);
    await page.mouse.move(b.x + 120, b.y + 120);
    assert.equal(await cursorAt(b.x + 120, b.y + 120), 'crosshair');
    await shot(page, '54-rect-resize');
    await clear();
  });

  await step('a template keeps the text written on the drawing', async () => {
    await clear();
    await chooseTool(page, 'Lines', 'Trend line');
    await clickChart(page, 0.2, 0.3);
    await clickChart(page, 0.4, 0.35);
    await page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Edit text' }).click();
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Supply zone');
    await page.getByRole('button', { name: 'Save as template' }).click();
    await page.getByRole('textbox', { name: 'Template name' }).fill('Labelled line');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await stored(page)).drawingTemplates[0].text, 'Supply zone');
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    // A new line of the same kind has no text until the template is applied.
    await chooseTool(page, 'Lines', 'Trend line');
    await clickChart(page, 0.5, 0.6);
    await clickChart(page, 0.7, 0.65);
    assert.equal((await last()).text ?? '', '');
    await page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Drawing settings' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Templates' }).click();
    await dialog.getByRole('button', { name: 'Apply template Labelled line' }).click();
    assert.equal((await last()).text, 'Supply zone');
    await dialog.getByRole('tab', { name: 'Text' }).click();
    assert.equal(await dialog.getByRole('textbox', { name: 'Text', exact: true }).inputValue(), 'Supply zone');
    await shot(page, '55-template-text');
    // What is stored (and so restored after a reload) holds the text.
    await dialog.getByRole('button', { name: 'Ok', exact: true }).click();
    assert.equal((await stored(page)).drawingTemplates[0].text, 'Supply zone');
    assert.equal((await last()).text, 'Supply zone');
    // Tidy up through the screen: delete the template, then the drawings.
    await page.getByRole('toolbar', { name: 'Selected drawing' }).getByRole('button', { name: 'Drawing settings' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Templates' }).click();
    await page.getByRole('button', { name: 'Delete template Labelled line' }).click();
    assert.deepEqual((await stored(page)).drawingTemplates, []);
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await clear();
  });

  await step('saved templates can be applied and deleted', async () => {
    await clear();
    await page.keyboard.press('Alt+h');
    await clickChart(page, 0.5, 0.3);
    const toolbar = page.getByRole('toolbar', { name: 'Selected drawing' });
    await toolbar.getByRole('button', { name: 'Drawing settings' }).click();
    const dialog = page.getByRole('dialog');
    const save = async (name) => {
      await dialog.getByRole('button', { name: 'Save as template' }).click();
      await dialog.getByRole('textbox', { name: 'Template name' }).fill(name);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    };
    await save('Weekly level');
    await save('Daily level');
    const names = async () => (await stored(page)).drawingTemplates.map((t) => t.name);
    assert.deepEqual(await names(), ['Weekly level', 'Daily level']);
    await dialog.getByRole('button', { name: 'Templates' }).click();
    await dialog.getByRole('button', { name: 'Apply template Weekly level' }).waitFor();
    await shot(page, '53-templates');
    await dialog.getByRole('button', { name: 'Delete template Weekly level' }).click();
    assert.deepEqual(await names(), ['Daily level']);
    await dialog.getByRole('button', { name: 'Apply template Daily level' }).click();
    await dialog.getByRole('button', { name: 'Templates' }).click();
    await dialog.getByRole('button', { name: 'Delete template Daily level' }).click();
    assert.deepEqual(await names(), []);
    assert.equal(await dialog.getByRole('button', { name: 'Templates' }).count(), 0);
    // The dialog is still open and the drawing untouched.
    await dialog.getByRole('button', { name: 'Ok', exact: true }).click();
    assert.equal((await drawings()).length, 1);
    await clear();
  });

  await step('drawing colours have an opacity slider and percentage field', async () => {
    await clear();
    await chooseTool(page, 'Shapes', 'Rectangle');
    await clickChart(page, 0.3, 0.3);
    await clickChart(page, 0.5, 0.5);
    const toolbar = page.getByRole('toolbar', { name: 'Selected drawing' });
    await toolbar.getByRole('button', { name: 'Colour', exact: true }).click();
    const group = page.getByRole('group', { name: 'Colour palette' });
    await group.getByRole('button', { name: '#2962ff' }).click();
    assert.equal((await last()).style.color, '#2962ff');
    await group.getByRole('spinbutton', { name: 'Colour opacity percent' }).fill('50');
    assert.equal((await last()).style.color, '#2962ff80', 'line opacity is kept in the colour');
    await group.getByRole('slider', { name: 'Colour opacity' }).fill('25');
    assert.equal((await last()).style.color, '#2962ff40');
    await shot(page, '56-colour-opacity');
    // Picking another colour keeps the opacity chosen.
    await group.getByRole('button', { name: '#f23645' }).click();
    assert.equal((await last()).style.color, '#f2364540');
    await page.keyboard.press('Escape');
    assert.equal(await group.count(), 0);
    await toolbar.getByRole('button', { name: 'Background colour', exact: true }).click();
    await page.getByRole('group', { name: 'Background colour palette' }).getByRole('spinbutton', { name: 'Background colour opacity percent' }).fill('40');
    assert.equal((await last()).options.fillOpacity, 0.4);
    await page.keyboard.press('Escape');
    // The same controls are in the settings dialog.
    await toolbar.getByRole('button', { name: 'Drawing settings' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Line colour', exact: true }).click();
    await dialog.getByRole('spinbutton', { name: 'Line colour opacity percent' }).fill('80');
    assert.equal((await last()).style.color, '#f23645cc');
    await dialog.getByRole('button', { name: 'Ok', exact: true }).click();
    await clear();
  });

  await step('the selected tool offers its saved templates, and applies them to the next drawing', async () => {
    await clear();
    await chooseTool(page, 'Lines', 'Trend line');
    await clickChart(page, 0.2, 0.3);
    await clickChart(page, 0.4, 0.35);
    const toolbar = page.getByRole('toolbar', { name: 'Selected drawing' });
    await toolbar.getByRole('button', { name: 'Colour', exact: true }).click();
    await page.getByRole('group', { name: 'Colour palette' }).getByRole('button', { name: '#089981' }).click();
    await page.keyboard.press('Escape');
    await toolbar.getByRole('button', { name: 'Templates' }).click();
    await page.getByRole('button', { name: 'Save drawing template as…' }).click();
    // A phone keyboard shrinks the window's height; the name field must stay, and keys typed one by one stay in order.
    const size = page.viewportSize();
    await page.setViewportSize({ width: size.width, height: size.height - 300 });
    await page.waitForTimeout(300);
    const field = page.getByRole('textbox', { name: 'Template name' });
    assert.equal(await field.isVisible(), true, 'the name field closed when the window got shorter');
    await field.pressSequentially('Green line');
    assert.equal(await field.inputValue(), 'Green line');
    await page.setViewportSize(size);
    await page.keyboard.press('Enter');
    assert.deepEqual((await stored(page)).drawingTemplates.map((t) => [t.name, t.type, t.style.color]), [['Green line', 'trend', '#089981']]);
    // A different look for the next line, then the template is chosen while the tool is held.
    await toolbar.getByRole('button', { name: 'Templates' }).click();
    await page.getByRole('button', { name: 'Apply default drawing template' }).click();
    assert.notEqual((await last()).style.color, '#089981', 'the default look was not restored');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Alt+t');
    const holding = page.getByRole('toolbar', { name: 'Trend line tool' });
    await holding.getByRole('button', { name: 'Templates' }).click();
    await shot(page, '57-tool-templates');
    await page.getByRole('button', { name: 'Apply template Green line' }).click();
    await clickChart(page, 0.5, 0.6);
    await clickChart(page, 0.7, 0.65);
    assert.equal((await last()).style.color, '#089981');
    // Only this tool's templates are listed.
    await page.keyboard.press('Escape');
    await chooseTool(page, 'Shapes', 'Rectangle');
    await page.getByRole('toolbar', { name: 'Rectangle tool' }).getByRole('button', { name: 'Templates' }).click();
    assert.equal(await page.getByRole('button', { name: 'Apply template Green line' }).count(), 0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // Tidy up through the screen.
    await page.keyboard.press('Alt+t');
    await page.getByRole('toolbar', { name: 'Trend line tool' }).getByRole('button', { name: 'Templates' }).click();
    await page.getByRole('button', { name: 'Delete template Green line' }).click();
    assert.deepEqual((await stored(page)).drawingTemplates, []);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await clear();
  });

  await step('double-tapping the chart hides every indicator, and again shows them', async () => {
    await clear();
    await page.getByRole('button', { name: 'Indicators' }).click();
    await page.getByRole('textbox', { name: 'Search indicators' }).fill('RSI');
    await page.locator('dialog button', { hasText: 'RSI' }).first().click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const tallest = () => page.getByTestId('chart').locator('canvas').evaluateAll((list) => Math.max(...list.map((c) => c.getBoundingClientRect().height)));
    const before = await tallest();
    const box = await chartBox();
    await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.2);
    const chip = page.getByRole('button', { name: 'Indicators hidden' });
    await chip.waitFor();
    await page.waitForTimeout(400);
    assert.ok((await tallest()) > before + 40, `the price pane did not grow: ${before} → ${await tallest()}`);
    await shot(page, '58-main-chart-only');
    // Nothing saved changed: the indicator is still on the chart, only set aside.
    assert.ok((await stored(page)).chart.indicators.every((i) => !i.hidden));
    await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.2);
    await chip.waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
    assert.ok(Math.abs((await tallest()) - before) < 4, 'the indicator pane did not come back');
    await page.getByRole('button', { name: 'Indicators hidden' }).count();
    await page.getByRole('button', { name: /^Remove (?!objects)/ }).first().click();
  });

  await step('holding Shift while drawing a trend line makes it exactly horizontal, and 45 degrees', async () => {
    await clear();
    const box = await chartBox();
    const x1 = box.x + box.width * 0.4, y1 = box.y + box.height * 0.45;
    await chooseTool(page, 'Lines', 'Trend line');
    await page.mouse.click(x1, y1);
    await page.keyboard.down('Shift');
    await page.mouse.move(x1 + 220, y1 + 6, { steps: 5 });
    await page.mouse.click(x1 + 220, y1 + 6);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    let line = await last();
    assert.equal(line.points[0].price, line.points[1].price, 'the line is not horizontal');
    assert.notEqual(line.points[0].time, line.points[1].time);
    await clear();
    await chooseTool(page, 'Lines', 'Trend line');
    await page.mouse.click(x1, y1);
    await page.keyboard.down('Shift');
    await page.mouse.move(x1 + 150, y1 + 140, { steps: 5 });
    await page.mouse.click(x1 + 150, y1 + 140);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    line = await last();
    assert.ok(line.points[1].price < line.points[0].price, 'the diagonal does not go down');
    await clear();
  });

  await step('Shift makes a square, Shift+drag moves along one axis, Ctrl+drag clones', async () => {
    await clear();
    const box = await chartBox();
    const view = async () => {
      const [from, to, top, bottom] = (await page.locator('[data-view]').first().getAttribute('data-view')).split('|').map(Number);
      return { top, bottom };
    };
    const x1 = box.x + box.width * 0.35, y1 = box.y + box.height * 0.3;
    await chooseTool(page, 'Shapes', 'Rectangle');
    await page.mouse.click(x1, y1);
    await page.keyboard.down('Shift');
    await page.mouse.move(x1 + 200, y1 + 40, { steps: 5 });
    await page.mouse.click(x1 + 200, y1 + 40);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    const { top, bottom } = await view();
    const perPixel = (top - bottom) / box.height;
    let rect = await last();
    const tall = Math.abs(rect.points[0].price - rect.points[1].price) / perPixel;
    assert.ok(tall > 150, `the rectangle is not a square: ${Math.round(tall)} px tall for a 200 px drag`);
    // Shift+drag along the dominant axis keeps the prices.
    const before = rect.points.map((p) => p.price);
    const firstTime = rect.points[0].time;
    await page.mouse.move(x1 + 60, y1);
    await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(x1 + 220, y1 + 25, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    rect = await last();
    assert.deepEqual(rect.points.map((p) => p.price), before, 'Shift+drag changed the prices');
    assert.ok(rect.points[0].time !== firstTime, 'Shift+drag did not move the rectangle');
    // Ctrl+drag leaves the rectangle and drags a copy.
    const moved = rect.points.map((p) => p.time);
    await page.mouse.move(x1 + 210, y1);
    await page.keyboard.down('Control');
    await page.mouse.down();
    await page.mouse.move(x1 + 210, y1 + 120, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Control');
    await page.waitForTimeout(300);
    assert.equal((await drawings()).length, 2, 'Ctrl+drag did not make a copy');
    assert.deepEqual((await drawings())[0].points.map((p) => p.time), moved, 'the original moved');
    await clear();
  });

  await step('Ctrl+click gathers drawings; they move together and Delete removes them all', async () => {
    await clear();
    const box = await chartBox();
    const x1 = box.x + box.width * 0.2, y1 = box.y + box.height * 0.3;
    for (const dx of [0, 250]) {
      await chooseTool(page, 'Shapes', 'Rectangle');
      await page.mouse.click(x1 + dx, y1);
      await page.mouse.move(x1 + dx + 100, y1 + 100, { steps: 4 });
      await page.mouse.click(x1 + dx + 100, y1 + 100);
      await page.waitForTimeout(200);
    }
    assert.equal((await drawings()).length, 2);
    const first = (await drawings()).map((d) => d.points.map((p) => p.price));
    await page.mouse.click(x1 + 25, y1);
    await page.keyboard.down('Control');
    await page.mouse.click(x1 + 275, y1);
    await page.keyboard.up('Control');
    assert.equal((await drawings()).length, 2, 'Ctrl+click made a copy');
    // Dragging one of the chosen two carries both.
    await page.mouse.move(x1 + 25, y1);
    await page.mouse.down();
    await page.mouse.move(x1 + 25, y1 + 60, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const moved = (await drawings()).map((d) => d.points.map((p) => p.price));
    assert.notDeepEqual(moved[0], first[0], 'the first did not move');
    assert.notDeepEqual(moved[1], first[1], 'the second did not move with it');
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    assert.equal((await drawings()).length, 0, 'Delete did not remove both');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    assert.equal((await drawings()).length, 2, 'one undo did not bring both back');
    await clear();
  });

  await step('zoom survives choosing a tool, and the axes still zoom while a tool is held', async () => {
    await clear();
    const box = await chartBox();
    const view = () => page.locator('[data-view]').first().getAttribute('data-view');
    const cx = box.x + box.width * 0.5, cy = box.y + box.height * 0.4;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, -300); await page.waitForTimeout(100); }
    await page.mouse.move(box.x + box.width - 25, cy); await page.mouse.down();
    await page.mouse.move(box.x + box.width - 25, cy - 80, { steps: 8 }); await page.mouse.up();
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.waitForTimeout(600);
    const zoomed = await view();
    assert.ok(zoomed, 'the chart does not report its view');
    // Choosing a tool leaves the view exactly as it was.
    await chooseTool(page, 'Lines', 'Trend line');
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.waitForTimeout(700);
    assert.equal(await view(), zoomed, 'choosing a tool changed the zoom');
    // With the tool held, the price axis, the time axis and the wheel still zoom.
    const dragAxis = async (x, y, dx, dy) => {
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
      await page.waitForTimeout(400);
    };
    let last = await view();
    await dragAxis(box.x + box.width - 25, cy, 0, -90);
    assert.notEqual(await view(), last, 'the price axis does not zoom with a tool held');
    last = await view();
    await dragAxis(box.x + box.width * 0.5, box.y + box.height - 12, 140, 0);
    assert.notEqual(await view(), last, 'the time axis does not zoom with a tool held');
    last = await view();
    await page.mouse.move(cx, cy); await page.mouse.wheel(0, -300); await page.waitForTimeout(400);
    assert.notEqual(await view(), last, 'the wheel does not zoom with a tool held');
    // Dragging inside the chart still draws and does not pan.
    last = await view();
    await page.mouse.move(cx - 120, cy + 40); await page.mouse.down();
    await page.mouse.move(cx + 120, cy - 40, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(300);
    assert.equal(await view(), last, 'drawing panned the chart');
    assert.equal((await drawings()).length, 1, 'the trend line was not drawn');
    await page.keyboard.press('Escape');
    await clear();
  });

  await step('the market panel drags taller and shows performance and seasonals', async () => {
    const panel = page.getByRole('region', { name: 'Selected market' });
    const start = await panel.boundingBox();
    const grip = await page.getByRole('separator', { name: 'Resize market details' }).boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y - 330, { steps: 8 });
    await page.mouse.up();
    const tall = await panel.boundingBox();
    assert.ok(tall.height > start.height + 250, JSON.stringify({ start, tall }));
    assert.ok(Math.abs((await stored(page)).panels.detailsHeight - tall.height) < 3);
    const performance = panel.getByRole('region', { name: 'Performance' });
    await performance.getByText('YTD').waitFor();
    assert.equal((await performance.locator('dd').allInnerTexts()).filter((t) => /^[+−]\d+\.\d\d%$/.test(t)).length, 6);
    const chart = panel.getByRole('img', { name: /^Seasonal change by year: 2026/ });
    await chart.scrollIntoViewIfNeeded();
    const at = await chart.boundingBox();
    await page.mouse.move(at.x + at.width * 0.3, at.y + at.height / 2);
    await panel.getByText(/^\d{1,2} [A-Z][a-z]+$|^[A-Z][a-z]+ \d{1,2}$/).waitFor();
    await shot(page, '54-market-panel');
    await panel.getByRole('button', { name: 'More seasonals' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('table').waitFor();
    assert.equal(await dialog.locator('tbody tr').count(), 5);
    await shot(page, '55-seasonals');
    await page.keyboard.press('Escape');
    // Today's figures stay hidden while replaying the past.
    await page.getByRole('banner').getByRole('button', { name: 'Bar replay' }).click();
    const start3 = new Date(Date.now() - 3 * 86_400_000 + 3_600_000).toISOString().slice(0, 13) + ':00';
    await page.getByLabel('Replay start date').fill(start3);
    await page.getByRole('button', { name: 'Start here' }).click();
    await expectStatus(page, /Replay/);
    await page.getByRole('navigation', { name: 'Side panels' }).getByRole('button', { name: 'Watchlist' }).click();
    await panel.getByText(/hidden during bar replay/).waitFor();
    assert.equal(await panel.getByRole('region', { name: 'Performance' }).count(), 0);
    await page.getByRole('toolbar', { name: 'Bar replay' }).getByRole('button', { name: 'Exit replay' }).click();
    await expectStatus(page, /Live/);
    await panel.getByRole('region', { name: 'Performance' }).waitFor();
  });

  await step('right-clicking another chart in a layout opens its menu', async () => {
    await page.getByRole('button', { name: 'Saved layouts' }).click();
    await page.getByRole('button', { name: /^2 charts/ }).first().click();
    await page.keyboard.press('Escape');
    const panes = page.getByTestId('chart');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=chart]').length === 2);
    await page.waitForTimeout(900);
    const other = await panes.nth(1).boundingBox();
    await page.mouse.click(other.x + other.width * 0.5, other.y + other.height * 0.5, { button: 'right' });
    await page.getByRole('menu', { name: 'Chart actions' }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.getByRole('menu', { name: 'Chart actions' }).count(), 1);
    await shot(page, '47-two-charts-menu');
  });

  holdClock(false);
  await context.close();
}
