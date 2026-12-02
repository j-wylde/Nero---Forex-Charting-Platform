import { beforeEach, describe, expect, it } from 'vitest';
import { drawShape, handlePoints, hitFill, hitShape, type Projection } from '@/chart/drawShapes';
import { statusText } from '@/chart/shapes/position';
import { levelRows } from '@/chart/shapes/fib';
import { chartColors } from '@/chart/appearance';
import { lineValueAt } from '@/lib/alerts/engine';
import { clipSegment, extendSides } from '@/lib/drawings/geometry';
import {
  appearance, createDrawing, DRAWING_META, DRAWING_TYPES, factoryDefaults, factoryLevels, isDrawing, isFavoriteTool, MAX_FREE_POINTS,
  moveHandle, positionOutcome, supportsText, toolDefaults, type Anchor, type Drawing, type DrawingType,
} from '@/lib/drawings/model';
import { patternRatios } from '@/lib/drawings/patterns';
import type { TextBox } from '@/lib/drawings/text';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { splitShortcut } from '@/components/ui/Tooltips';
import { defaultPersisted, sanitizePersisted, useWorkspace } from '@/store/workspace';

const bar = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close, volume: 10 });

describe('position tools wait for price to reach the entry', () => {
  /** Entry 100, stop 95, target 110 for a long; mirrored for a short. */
  const position = (type: 'long' | 'short') =>
    createDrawing(type, [{ time: 100, price: 100 }, { time: 900, price: type === 'long' ? 95 : 105 }]);
  const long = position('long');
  const short = position('short');

  it('stays pending while price never trades at the entry', () => {
    const above = [bar(100, 103, 104, 101, 102), bar(200, 102, 106, 101.5, 105), bar(300, 105, 112, 104, 111)];
    // Even a move through the target does not open a trade that was never entered.
    expect(positionOutcome(long, above)).toMatchObject({ state: 'pending', filled: null, move: 0, ended: false });
    expect(positionOutcome(short, [bar(100, 97, 99, 95, 96)])).toMatchObject({ state: 'pending', filled: null });
    expect(statusText(positionOutcome(long, above), 2)).toBe('Pending · entry not reached');
  });

  it('opens on the bar that first touches the entry', () => {
    const outcome = positionOutcome(long, [bar(100, 103, 104, 101, 102), bar(200, 102, 103, 99.5, 101), bar(300, 101, 103, 100.5, 102.5)]);
    expect(outcome).toMatchObject({ state: 'open', filled: 200, price: 102.5, move: 2.5 });
    expect(statusText(outcome, 2)).toBe('Open +2.50');
  });

  it('treats a gap across the entry as a fill', () => {
    const outcome = positionOutcome(long, [bar(100, 103, 104, 102, 103), bar(200, 98, 99, 97, 98.5)]);
    expect(outcome).toMatchObject({ state: 'open', filled: 200 });
  });

  it('ignores stop and target touches that came before the fill', () => {
    // Bars far below the stop, but not trading at the entry, change nothing.
    expect(positionOutcome(long, [bar(100, 90, 92, 80, 91)])).toMatchObject({ state: 'pending' });
  });

  it('counts the target on the entry bar only when it came after the entry', () => {
    // Opens above the entry: the high may have been made before price dipped to it.
    expect(positionOutcome(long, [bar(100, 109, 111, 99, 101)])).toMatchObject({ state: 'open' });
    // Closing beyond the target shows it was reached after the fill.
    expect(positionOutcome(long, [bar(100, 101, 112, 99, 111)])).toMatchObject({ state: 'target', price: 110 });
    // Opening below the entry: price had to cross it before reaching the target.
    expect(positionOutcome(long, [bar(100, 99, 111, 98, 105)])).toMatchObject({ state: 'target' });
    expect(positionOutcome(short, [bar(100, 101, 102, 89, 95)])).toMatchObject({ state: 'target', price: 90, move: 10 });
  });

  it('reports a window that ran out', () => {
    const filled = positionOutcome(long, [bar(100, 100, 102, 99, 101), bar(1000, 101, 120, 80, 100)]);
    expect(filled).toMatchObject({ state: 'open', ended: true });
    expect(statusText(filled, 2)).toBe('Closed +1.00');
    const missed = positionOutcome(long, [bar(100, 103, 104, 101, 102), bar(1000, 102, 103, 99, 101)]);
    expect(statusText(missed, 2)).toBe('Not filled');
  });
});

/** Candles one minute apart, rising gently. */
const candles = Array.from({ length: 60 }, (_, i) => bar(i * 60, 100 + i * 0.1, 101 + i * 0.1, 99 + i * 0.1, 100.5 + i * 0.1));

/** 800 × 400 pane: 10px per minute, 4px per price unit with 150 at the top. */
const view: Projection = {
  width: 800,
  height: 400,
  precision: 2,
  pip: 0,
  candles,
  toPoint: (a) => ({ x: a.time / 6, y: (150 - a.price) * 4 }),
  toY: (price) => (150 - price) * 4,
  bars: (from, to) => Math.round((to - from) / 60),
};

/** A canvas context that records text and ignores everything else. */
function recorder() {
  const texts: Array<{ text: string; x: number; y: number }> = [];
  const state: Record<string, unknown> = { tx: 0, ty: 0 };
  const stack: Array<[number, number]> = [];
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (key === 'translate') return (x: number, y: number) => { target.tx = x; target.ty = y; };
      if (key === 'save') return () => stack.push([target.tx as number, target.ty as number]);
      if (key === 'restore') return () => { [target.tx, target.ty] = stack.pop() ?? [0, 0]; };
      if (key === 'fillText') {
        return (text: string, x: number, y: number) => texts.push({ text, x: x + (target.tx as number), y: y + (target.ty as number) });
      }
      return key in target ? target[key] : () => {};
    },
    set(target, key: string, value) { target[key] = value; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}
const colors = chartColors('dark');

const textBoxOf = (drawing: Drawing): TextBox => drawShape(recorder().ctx, drawing, view, colors, false)!;

describe('text on lines reaches the price scale', () => {
  const written = (type: DrawingType, clicks: Anchor[], h: 'left' | 'center' | 'right', patch: Partial<Drawing> = {}) => {
    const base = createDrawing(type, clicks);
    return { ...base, text: 'previous week low', textStyle: { ...base.textStyle!, h, v: 'middle' as const }, ...patch };
  };
  const rightEdge = (box: TextBox) => box.cx + box.width / 2;
  const flat: Anchor[] = [{ time: 600, price: 100 }, { time: 900, price: 100 }];

  it('puts right aligned text on a ray at the far right, not at its second point', () => {
    const box = textBoxOf(written('ray', flat, 'right'));
    expect(rightEdge(box)).toBeGreaterThan(785);
    expect(rightEdge(box)).toBeLessThanOrEqual(800);
    expect(box.cy).toBeCloseTo(200);
  });
  it('centres it over the visible part and starts it at the ray’s origin on the left', () => {
    expect(textBoxOf(written('ray', flat, 'center')).cx).toBeCloseTo((100 + 800) / 2, 0);
    const left = textBoxOf(written('ray', flat, 'left'));
    expect(left.cx - left.width / 2).toBeCloseTo(106, 0);
  });
  it('does the same on horizontal lines and horizontal rays', () => {
    for (const type of ['hline', 'hray'] as const) {
      const right = rightEdge(textBoxOf(written(type, [flat[0]], 'right')));
      expect(right).toBeGreaterThan(785);
      expect(right).toBeLessThanOrEqual(800);
    }
  });
  it('reaches both sides on an extended line', () => {
    const left = textBoxOf(written('extended', flat, 'left'));
    expect(left.cx - left.width / 2).toBeLessThan(10);
    expect(rightEdge(textBoxOf(written('extended', flat, 'right')))).toBeGreaterThan(785);
  });
  it('follows a trend line, rectangle or channel that is extended to the right', () => {
    const plain = written('trend', flat, 'right');
    expect(rightEdge(textBoxOf(plain))).toBeLessThanOrEqual(150);
    const extended = { ...plain, options: { ...plain.options, extendRight: true } };
    expect(rightEdge(textBoxOf(extended))).toBeGreaterThan(785);
    const rect = written('rect', [flat[0], { time: 900, price: 90 }], 'right');
    expect(rightEdge(textBoxOf({ ...rect, options: { ...rect.options, extendRight: true } }))).toBeGreaterThan(785);
  });
  it('keeps text on a sloping ray inside the pane', () => {
    for (const price of [60, 140]) {
      const box = textBoxOf(written('ray', [{ time: 600, price: 100 }, { time: 900, price }], 'right', {
        textStyle: { color: '', size: 12, bold: false, italic: false, h: 'right', v: 'top' },
      }));
      const reachX = Math.abs((box.width / 2) * Math.cos(box.angle)) + Math.abs((box.height / 2) * Math.sin(box.angle));
      const reachY = Math.abs((box.width / 2) * Math.sin(box.angle)) + Math.abs((box.height / 2) * Math.cos(box.angle));
      expect(box.cx + reachX).toBeLessThanOrEqual(800);
      expect(box.cy - reachY).toBeGreaterThanOrEqual(0);
      expect(box.cy + reachY).toBeLessThanOrEqual(400);
    }
  });
});

/** Points for placing any tool inside the test pane. */
const CLICKS: Anchor[] = [
  { time: 600, price: 100 }, { time: 1200, price: 125 }, { time: 1800, price: 90 }, { time: 2400, price: 130 },
  { time: 3000, price: 105 }, { time: 3600, price: 120 }, { time: 4200, price: 95 },
];

describe('every drawing tool', () => {
  const make = (type: DrawingType) => createDrawing(type, CLICKS.slice(0, Math.max(DRAWING_META[type].clicks, 1)), toolDefaults(type));

  it.each(DRAWING_TYPES)('%s can be saved, painted, picked up and moved', (type) => {
    const drawing = make(type);
    expect(isDrawing(drawing)).toBe(true);
    expect(JSON.parse(JSON.stringify(drawing))).toEqual(drawing);
    const { ctx } = recorder();
    const box = drawShape(ctx, drawing, view, colors, true, true);
    // Its first handle, or a line through it, must be somewhere it can be clicked.
    const handles = handlePoints(drawing, view);
    expect(handles.length).toBeGreaterThan(0);
    const points = drawing.points.map((p) => view.toPoint(p));
    const midpoints = points.slice(1).map((p, i) => ({ x: (p.x + points[i].x) / 2, y: (p.y + points[i].y) / 2 }));
    expect([...handles, ...points, ...midpoints].some((at) => hitShape(drawing, view, at, box) || hitFill(drawing, view, at))).toBe(true);
    expect(hitShape(drawing, view, { x: 795, y: 3 }, box) && type !== 'gannfan' && type !== 'fibtime').toBe(false);
    expect(moveHandle(drawing, 0, { time: 660, price: 101 }).points).toHaveLength(drawing.points.length);
  });

  it.each(DRAWING_TYPES.filter(supportsText))('%s paints its text', (type) => {
    const { ctx, texts } = recorder();
    drawShape(ctx, { ...make(type), text: 'note' }, view, colors, false);
    expect(texts.some((t) => t.text.includes('note'))).toBe(true);
  });

  it('paints half placed tools without failing', () => {
    for (const type of DRAWING_TYPES) {
      for (let n = 1; n < DRAWING_META[type].clicks; n += 1) {
        const partial = createDrawing(type, CLICKS.slice(0, n));
        expect(() => drawShape(recorder().ctx, partial, view, colors, false)).not.toThrow();
      }
    }
  });

  it('keeps only as many points as the tool takes', () => {
    expect(createDrawing('xabcd', CLICKS).points).toHaveLength(5);
    expect(createDrawing('path', CLICKS).points).toHaveLength(7);
    const long = Array.from({ length: 900 }, (_, i) => ({ time: i, price: i }));
    expect(createDrawing('brush', long).points).toHaveLength(MAX_FREE_POINTS);
  });
});

describe('fibonacci and gann levels', () => {
  const rows = (drawing: Drawing) => levelRows(drawing, appearance(drawing), drawing.points.map((p) => view.toPoint(p)), view);
  it('projects an extension from the end of the pullback', () => {
    const ext = createDrawing('fibext', [{ time: 600, price: 100 }, { time: 1200, price: 120 }, { time: 1800, price: 110 }]);
    const prices = new Map(rows(ext).map((r) => [r.level.value, r.price]));
    expect(prices.get(0)).toBe(110);
    expect(prices.get(1)).toBe(130);
    expect(prices.get(1.618)).toBeCloseTo(142.36);
  });
  it('keeps the retracement’s first click at level 1 and extends on request', () => {
    const fib = createDrawing('fib', CLICKS.slice(0, 2));
    expect(rows(fib).find((r) => r.level.value === 1)?.price).toBe(100);
    expect(rows(fib).find((r) => r.level.value === 0)?.price).toBe(125);
    const wide = { ...fib, options: { ...fib.options, extendRight: true } };
    expect(rows(wide)[0].to.x).toBe(800);
  });
  it('uses edited levels, and falls back when saved ones are malformed', () => {
    const fib = createDrawing('fib', CLICKS.slice(0, 2));
    const own = { ...fib, options: { levels: [{ value: 0.7, color: '#fff', on: true }] } };
    expect(rows(own).map((r) => r.level.value)).toEqual([0.7]);
    const broken = { ...fib, options: { levels: [{ value: 'x' }] as never } };
    expect(appearance(broken).options.levels).toEqual(factoryLevels('fib'));
  });
});

describe('geometry', () => {
  it('extends one side or both, keeping point order', () => {
    const [a, b] = extendSides({ x: 100, y: 50 }, { x: 200, y: 50 }, 800, 400, false, true);
    expect(a).toEqual({ x: 100, y: 50 });
    expect(b.x).toBeGreaterThan(800);
    const [c, d] = extendSides({ x: 200, y: 50 }, { x: 100, y: 50 }, 800, 400, true, false);
    expect(c).toEqual({ x: 200, y: 50 });
    expect(d.x).toBeLessThan(0);
  });
  it('clips to the pane', () => {
    expect(clipSegment({ x: -100, y: 100 }, { x: 900, y: 100 }, 800, 400)).toEqual([{ x: 0, y: 100 }, { x: 800, y: 100 }]);
    expect(clipSegment({ x: -100, y: -5 }, { x: 900, y: -5 }, 800, 400)).toBeNull();
  });
  it('measures harmonic ratios for the points placed so far', () => {
    const points = [{ time: 0, price: 100 }, { time: 1, price: 200 }, { time: 2, price: 138.2 }, { time: 3, price: 180 }];
    const ratios = patternRatios('xabcd', points);
    expect(ratios.find((r) => r.from === 0 && r.to === 2)?.value).toBeCloseTo(0.618);
    expect(ratios.some((r) => r.to === 4)).toBe(false);
  });
});

describe('alerts on extended lines', () => {
  const tf = requireTimeframe('1m');
  const base = createDrawing('trend', [{ time: 600, price: 100 }, { time: 1200, price: 110 }]);
  it('stops at the points unless extended', () => {
    expect(lineValueAt(base, candles, tf, 30)).toBeNaN();
    const right = { ...base, options: { extendRight: true } };
    expect(lineValueAt(right, candles, tf, 30)).toBeCloseTo(120);
    expect(lineValueAt(right, candles, tf, 5)).toBeNaN();
    expect(lineValueAt({ ...base, options: { extendLeft: true } }, candles, tf, 5)).toBeCloseTo(95);
  });
});

describe('workspace drawing functions', () => {
  const state = () => useWorkspace.getState();
  const list = () => state().drawings[state().chart.symbol] ?? [];
  beforeEach(() => useWorkspace.setState({ ...defaultPersisted(), past: [], future: [], clipboard: null, selectedDrawing: null }));

  it('clones and reorders drawings without disturbing the clipboard', () => {
    const a = createDrawing('hline', [CLICKS[0]]);
    const b = createDrawing('vline', [CLICKS[1]]);
    state().commitDrawings([a, b]);
    state().cloneDrawing(a.id);
    expect(list()).toHaveLength(3);
    expect(list()[2].type).toBe('hline');
    expect(state().clipboard).toBeNull();
    state().reorderDrawing(b.id, 'front');
    expect(list().at(-1)?.id).toBe(b.id);
    state().reorderDrawing(b.id, 'back');
    expect(list()[0].id).toBe(b.id);
  });

  it('saves templates by tool and applies them', () => {
    const a = createDrawing('rect', CLICKS.slice(0, 2));
    const b = createDrawing('rect', CLICKS.slice(2, 4));
    state().commitDrawings([a, b]);
    state().updateDrawing(a.id, { style: { color: '#ff0000', width: 3, dash: 'dashed' } });
    expect(state().saveTemplate(a.id, ' Supply ')).toBe(true);
    state().saveTemplate(a.id, 'Supply');
    expect(state().drawingTemplates).toHaveLength(1);
    state().applyTemplate(b.id, state().drawingTemplates[0].id);
    expect(list()[1].style.color).toBe('#ff0000');
    state().deleteTemplate(state().drawingTemplates[0].id);
    expect(state().drawingTemplates).toEqual([]);
  });

  it('keeps the words written on a drawing in its template', () => {
    const a = { ...createDrawing('trend', CLICKS.slice(0, 2)), text: 'Supply zone' };
    const b = createDrawing('trend', CLICKS.slice(2, 4));
    const c = { ...createDrawing('trend', CLICKS.slice(0, 2)), text: 'Keep me' };
    state().commitDrawings([a, b, c]);
    expect(state().saveTemplate(a.id, 'Labelled')).toBe(true);
    const [saved] = state().drawingTemplates;
    expect(saved.text).toBe('Supply zone');
    state().applyTemplate(b.id, saved.id);
    expect(list()[1].text).toBe('Supply zone');
    // Survives a reload through the sanitiser, and old saves without text still load.
    const restored = sanitizePersisted({ drawingTemplates: [saved, { ...saved, id: 'old', text: undefined }] });
    expect(restored.drawingTemplates.map((t) => t.text)).toEqual(['Supply zone', undefined]);
    expect(sanitizePersisted({ drawingTemplates: [{ ...saved, text: 5 as never }] }).drawingTemplates).toEqual([]);
    // A template made from a drawing with no words leaves the target's own words alone.
    state().deleteTemplate(saved.id);
    const plain = createDrawing('trend', CLICKS.slice(2, 4));
    state().commitDrawings([plain, c]);
    state().saveTemplate(plain.id, 'Plain');
    state().applyTemplate(c.id, state().drawingTemplates[0].id);
    expect(list().find((d) => d.id === c.id)?.text).toBe('Keep me');
  });

  it('paints lines and fills with the opacity chosen in the colour', () => {
    const line = { ...createDrawing('trend', CLICKS.slice(0, 2)), style: { color: '#2962ff80', width: 2 as const, dash: 'solid' as const } };
    const strokes: string[] = [];
    const { ctx } = recorder();
    const spy = new Proxy(ctx, {
      set(target, key, value) { if (key === 'strokeStyle') strokes.push(String(value)); (target as unknown as Record<string, unknown>)[key as string] = value; return true; },
    });
    drawShape(spy, line, view, colors, false);
    expect(strokes).toContain('#2962ff80');
    const fills: string[] = [];
    const box = { ...createDrawing('rect', CLICKS.slice(0, 2)), options: { fill: true, fillColor: '#ff000080', fillOpacity: 0.5 } };
    drawShape(new Proxy(recorder().ctx, {
      set(target, key, value) { if (key === 'fillStyle') fills.push(String(value)); (target as unknown as Record<string, unknown>)[key as string] = value; return true; },
    }), box, view, colors, false);
    expect(fills).toContain('rgba(255,0,0,0.251)');
  });

  it('puts a favourited tool in another place on the toolbar', () => {
    useWorkspace.setState({ favoriteTools: ['rect', 'brush', 'fib'] });
    state().moveFavoriteTool('fib', 0);
    expect(state().favoriteTools).toEqual(['fib', 'rect', 'brush']);
    state().moveFavoriteTool('fib', 99);
    expect(state().favoriteTools).toEqual(['rect', 'brush', 'fib']);
    state().moveFavoriteTool('brush', -4);
    expect(state().favoriteTools).toEqual(['brush', 'rect', 'fib']);
    state().moveFavoriteTool('trend', 0);
    expect(state().favoriteTools).toEqual(['brush', 'rect', 'fib']);
    // The order is what is saved and restored.
    expect(sanitizePersisted({ favoriteTools: state().favoriteTools }).favoriteTools).toEqual(['brush', 'rect', 'fib']);
  });

  it('applies saved templates to the next drawing of a tool and to a selected drawing', () => {
    useWorkspace.setState({ toolStyles: {}, drawingTemplates: [] });
    state().applyTemplateToTool('rect', 'missing');
    expect(state().toolStyles.rect).toBeUndefined();
    useWorkspace.setState({ toolStyles: { rect: { ...toolDefaults('rect'), style: { color: '#123456', width: 2, dash: 'dotted' } } } });
    expect(state().saveToolTemplate('rect', ' Zone ')).toBe(true);
    expect(state().saveToolTemplate('rect', '   ')).toBe(false);
    const [saved] = state().drawingTemplates;
    expect(saved).toMatchObject({ name: 'Zone', type: 'rect', style: { color: '#123456', width: 2, dash: 'dotted' } });
    state().resetToolDefaults('rect');
    expect(state().toolStyles.rect).toBeUndefined();
    state().applyTemplateToTool('rect', saved.id);
    expect(state().toolStyles.rect?.style.color).toBe('#123456');
    // A template of another tool is not applied.
    state().applyTemplateToTool('trend', saved.id);
    expect(state().toolStyles.trend).toBeUndefined();
    // The factory look comes back for a drawing.
    const a = createDrawing('rect', CLICKS.slice(0, 2));
    state().commitDrawings([a]);
    state().updateDrawing(a.id, { style: { color: '#ff0000', width: 4, dash: 'dashed' } });
    state().applyDefaultTemplate(a.id);
    expect(list()[0].style).toEqual(factoryDefaults('rect').style);
  });

  it('restores the new settings and rejects bad ones', () => {
    const saved = sanitizePersisted({
      cursor: 'eraser', stayInDrawing: true, lockDrawings: true, animations: false,
      drawingTemplates: [{ nonsense: true } as never], favoriteTools: ['cursor:eraser', 'brush', 'nope' as never],
    });
    expect(saved).toMatchObject({ cursor: 'eraser', stayInDrawing: true, lockDrawings: true, animations: false, drawingTemplates: [] });
    expect(saved.favoriteTools).toEqual(['cursor:eraser', 'brush']);
    expect(sanitizePersisted({}).animations).toBe(true);
    expect(isFavoriteTool('cursor:dot')).toBe(false);
  });
});

describe('tooltips', () => {
  it('shows keyboard shortcuts apart from the name', () => {
    expect(splitShortcut('Undo (Ctrl+Z)')).toEqual({ text: 'Undo', keys: 'Ctrl+Z' });
    expect(splitShortcut('Deriv (synthetic)')).toEqual({ text: 'Deriv (synthetic)', keys: null });
  });
});
