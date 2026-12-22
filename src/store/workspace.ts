'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { isAlert, MAX_ALERT_LOG, type Alert, type AlertEvent } from '@/lib/alerts/model';
import type { ChartType } from '@/lib/charttypes/transforms';
import {
  appearance, CURSOR_MODES, factoryDefaults, DRAWING_TYPES, isDrawing, isTemplate, MAX_TEMPLATES, toolDefaults,
  type CursorMode, type Drawing, type DrawingTemplate, type DrawingType, type ToolStyles, isFavoriteTool, type FavoriteTool,
} from '@/lib/drawings/model';
import { allows, DEFAULT_LIMITS, type LimitKey, type Limits } from '@/lib/entitlements';
import { createInstance, getIndicator } from '@/lib/indicators/registry';
import type { IndicatorInstance } from '@/lib/indicators/types';
import { isJournalEntry, type JournalEntry } from '@/lib/journal';
import { sanitizeReplaySave } from '@/lib/replay/save';
import { cleanTitle, MAX_SESSIONS, sanitizeSessions, type ReplaySession } from '@/lib/replay/sessions';
import { DEFAULT_SYNC, getGrid, type GridId, type SyncOptions } from '@/lib/layouts';
import { findSymbol } from '@/lib/market/symbols';
import { parseTimeframe } from '@/lib/market/timeframes';
import { safeStorage } from './storage';
import {
  collapseKey, countSections, insertIntoSection, isSection, MAX_SECTIONS, moveEntry, moveSection,
  onlySymbols, sectionEntry, sectionName,
} from '@/lib/watchlist';
import {
  isScript, isScriptInstance, MAX_SOURCE, MAX_VERSIONS,
  type Script, type ScriptInstance,
} from '@/lib/script/model';
import { uid } from '@/lib/uid';
import { DEFAULT_SETTINGS as DEFAULT_ANALYST, type Settings as AnalystSettings } from '@/lib/analysis/types';
import { sanitizeCandles, sanitizeCanvas, type CandleStyle, type CanvasStyle } from '@/chart/appearance';

export interface ChartSettings {
  scale: 'normal' | 'log' | 'percent';
  grid: boolean;
  watermark: boolean;
  sessionBreaks: boolean;
  countdown: boolean;
  bidAsk: boolean;
  /** The bid and ask price boxes in the chart header. */
  bidAskBox: boolean;
  timezone: string;
  /** Renko, range, Kagi and P&F box size; 0 picks one from volatility. */
  boxSize: number;
  /** The user's candle and canvas colours; absent means the chart theme's. */
  candles?: CandleStyle;
  canvas?: CanvasStyle;
}

/** One chart: what it shows and how. */
export interface ChartDocument {
  symbol: string;
  timeframe: string;
  chartType: ChartType;
  indicators: IndicatorInstance[];
  scripts: ScriptInstance[];
  settings: ChartSettings;
}

export interface MultiState {
  grid: GridId;
  /**
   * Charts by position. The entry at `active` is out of date: the selected
   * chart lives in `chart`. Charts hidden by a smaller grid are kept.
   */
  panes: ChartDocument[];
  active: number;
  sync: SyncOptions;
}

/** Everything a saved layout restores. */
export type LayoutDocument = ChartDocument & { multi?: MultiState };

export interface Layout {
  id: string;
  name: string;
  document: LayoutDocument;
  updatedAt: number;
}

export type RightTab = 'watchlist' | 'alerts' | 'objects' | 'calendar' | 'news' | 'details' | 'analyst';
const RIGHT_TABS: RightTab[] = ['watchlist', 'alerts', 'objects', 'calendar', 'news', 'details', 'analyst'];
export type BottomTab = 'data' | 'objects' | 'alerts' | 'journal' | 'editor' | 'tester';
const BOTTOM_TABS: BottomTab[] = ['data', 'objects', 'alerts', 'journal', 'editor', 'tester'];

export interface PanelState {
  rightOpen: boolean;
  rightTab: RightTab;
  rightWidth: number;
  bottomOpen: boolean;
  bottomTab: BottomTab;
  bottomHeight: number;
  /** Height of the market details under the watchlist. */
  detailsHeight: number;
}

export const DETAILS_HEIGHT = { min: 120, initial: 250, max: 1200 } as const;

export interface Watchlist {
  /** Unique, and the identity used in cloud storage. */
  name: string;
  /** Market ids and "###Name" section headings, in order. */
  symbols: string[];
}

export type WatchColumn = 'price' | 'change' | 'changePercent' | 'bid' | 'ask';
export const WATCH_COLUMNS: Record<WatchColumn, string> = {
  price: 'Last', change: 'Chg', changePercent: 'Chg%', bid: 'Bid', ask: 'Ask',
};

export interface PracticeAccount {
  capital: number;
  epoch: number;
}

export const DEFAULT_CAPITAL = 10_000;
const MAX_CAPITAL = 1_000_000_000;

export interface Preferences {
  chart: ChartDocument;
  multi: MultiState;
  /** Interface theme. */
  theme: 'dark' | 'light';
  /** Theme of the charts, which can differ from the interface. */
  chartTheme: 'dark' | 'light';
  /** Whether "remove drawings" also takes the locked ones. */
  removeLocked: boolean;
  favorites: string[];
  magnet: boolean;
  /** Starred drawing tools and pointers, in the order they were starred. */
  favoriteTools: FavoriteTool[];
  /** Whether the floating toolbar of starred tools is shown. */
  favoriteBar: boolean;
  /** Chart Analyst: which model families run, swing strength, auto-run. */
  analyst: AnalystSettings;
  /** Where the starred tools sit: floating over the charts, or docked in the header. */
  favoriteDock: 'float' | 'header';
  /** Saved replay sessions, most recently used first. Their closed trades are in `journal`. */
  replaySessions: ReplaySession[];
  /** Pointer shown over the chart: crosshair lines, a plain arrow, or the eraser. */
  cursor: CursorMode;
  /** Keeps a tool selected after it places a drawing. */
  stayInDrawing: boolean;
  /** Stops every drawing from being dragged or erased. */
  lockDrawings: boolean;
  /** Interface transitions and smooth chart movement. */
  animations: boolean;
  /** Saved looks that can be applied to a drawing of the same tool. */
  drawingTemplates: DrawingTemplate[];
  /** Remembered look of each drawing tool. */
  toolStyles: ToolStyles;
  activeLayoutId: string | null;
  activeWatchlist: string;
  watchColumns: WatchColumn[];
  /** Folded watchlist sections, as `list\nheading` keys. */
  collapsedSections: string[];
  panels: PanelState;
  /** Practice account used while replaying: starting capital, and a counter that a reset advances. */
  practice: PracticeAccount;
}

export interface PersistedState extends Preferences {
  drawings: Record<string, Drawing[]>;
  watchlists: Watchlist[];
  layouts: Layout[];
  alerts: Alert[];
  alertLog: AlertEvent[];
  journal: JournalEntry[];
  scripts: Script[];
  /** Account this local data belongs to; null for guest data. */
  ownerId: string | null;
}

interface Snapshot {
  drawings: Record<string, Drawing[]>;
  indicators: IndicatorInstance[][];
  scripts: ScriptInstance[][];
}

export interface WorkspaceState extends PersistedState {
  tool: DrawingType | null;
  selectedDrawing: string | null;
  /** Drawings chosen with Ctrl + click besides the main one. Meaningful only while `selectedDrawing` is set. */
  alsoSelected: string[];
  clipboard: Drawing | null;
  past: Snapshot[];
  future: Snapshot[];
  limits: Limits;
  notice: string | null;

  setSymbol(symbol: string): void;
  setTimeframe(timeframe: string): void;
  setChartType(type: ChartType): void;
  setSettings(patch: Partial<ChartSettings>): void;
  setTheme(theme: 'dark' | 'light'): void;
  /** Applies a theme to every chart, dropping custom canvas colours. */
  setChartTheme(theme: 'dark' | 'light'): void;
  /** Copies the selected chart's settings to the other charts of the grid. */
  applySettingsToAll(): void;
  /** Removes drawings of the selected market, indicators of the selected chart, or both. */
  removeObjects(what: 'drawings' | 'indicators' | 'both'): void;
  toggleFavorite(timeframe: string): void;
  setPanels(patch: Partial<PanelState>): void;

  setGrid(grid: GridId): void;
  setActivePane(index: number): void;
  setSync(patch: Partial<SyncOptions>): void;

  addIndicator(type: string): void;
  updateIndicator(uid: string, patch: Partial<Omit<IndicatorInstance, 'uid' | 'type'>>): void;
  removeIndicator(uid: string): void;
  /** Adds another copy of an indicator with the same settings, below the original. */
  cloneIndicator(uid: string): void;

  setTool(tool: DrawingType | null): void;
  select(id: string | null): void;
  toggleMagnet(): void;
  toggleFavoriteTool(tool: FavoriteTool): void;
  /** Puts a starred tool at another place on the favourites toolbar. */
  moveFavoriteTool(tool: FavoriteTool, toIndex: number): void;
  setFavoriteBar(shown: boolean): void;
  setAnalyst(patch: Partial<AnalystSettings>): void;
  setFavoriteDock(dock: 'float' | 'header'): void;
  /** Adds or replaces a replay session; the list stays newest-used first and capped. */
  saveReplaySession(session: ReplaySession): void;
  renameReplaySession(id: string, title: string): void;
  /** Deletes a session together with the trades it recorded in the journal. */
  deleteReplaySession(id: string): void;
  setCursor(cursor: CursorMode): void;
  /** Saves a drawing's look under a name, replacing one of the same name. */
  saveTemplate(drawingId: string, name: string): boolean;
  applyTemplate(drawingId: string, templateId: string): void;
  deleteTemplate(templateId: string): void;
  /** Saves the look the tool will draw with next, for when no drawing of it is selected. */
  saveToolTemplate(type: DrawingType, name: string): boolean;
  /** The next drawing of this tool is made with the template's look. */
  applyTemplateToTool(type: DrawingType, templateId: string): void;
  /** Puts the drawing back to the tool's factory look. */
  applyDefaultTemplate(drawingId: string): void;
  /** The next drawing of this tool is made with the factory look. */
  resetToolDefaults(type: DrawingType): void;
  /** Adds a copy of a drawing beside the original and selects it. */
  cloneDrawing(id: string): void;
  /** Draws it above or below the other drawings. */
  reorderDrawing(id: string, to: 'front' | 'back'): void;
  commitDrawings(list: Drawing[], symbol?: string): void;
  updateDrawing(id: string, patch: Partial<Drawing>): void;
  removeDrawing(id: string): void;
  /** Several drawings at once, as one undo step. Locked ones stay. */
  removeDrawings(ids: string[]): void;
  /** Chooses several drawings; the last is the main one. */
  selectMany(ids: string[]): void;
  copySelected(): void;
  paste(): void;
  undo(): void;
  redo(): void;

  createWatchlist(name: string): boolean;
  renameWatchlist(name: string, next: string): boolean;
  deleteWatchlist(name: string): void;
  setActiveWatchlist(name: string): void;
  /** `section` places the market in that section (null: above the first). */
  addToWatchlist(symbol: string, list?: string, section?: string | null): void;
  removeFromWatchlist(symbol: string): void;
  /** Moves a market to a position among the active list's entries. */
  moveInWatchlist(entry: string, toIndex: number): void;
  replaceWatchlist(entries: string[]): void;
  /** Adds a section heading to the active list, above `before` or at the end. */
  addSection(name: string, before?: string): boolean;
  renameSection(section: string, name: string): boolean;
  /** Removes a heading; its markets stay in the list. */
  removeSection(section: string): void;
  /** Moves a heading and its markets above another heading, or to the end. */
  moveWatchSection(section: string, before: string | null): void;
  moveToSection(symbol: string, section: string | null): void;
  toggleSection(section: string): void;
  setWatchColumns(columns: WatchColumn[]): void;

  saveLayout(name: string): void;
  updateLayout(id: string): void;
  loadLayout(id: string): void;
  renameLayout(id: string, name: string): void;
  duplicateLayout(id: string): void;
  deleteLayout(id: string): void;

  saveAlert(alert: Alert): boolean;
  patchAlert(id: string, patch: Partial<Alert>): void;
  /** Moves a price alert to another level, from which it starts watching afresh. */
  moveAlert(id: string, price: number): void;
  removeAlert(id: string): void;
  logAlert(event: AlertEvent): void;
  clearAlertLog(): void;

  /** Starts a fresh practice account with this capital; earlier practice trades stay in the journal. */
  resetPractice(capital: number): void;
  saveJournal(entry: JournalEntry): void;
  removeJournal(id: string): void;

  saveScript(id: string | null, name: string, source: string): string | null;
  deleteScript(id: string): void;
  applyScript(scriptId: string): void;
  updateScriptInstance(uid: string, patch: Partial<Omit<ScriptInstance, 'uid' | 'scriptId'>>): void;
  removeScriptInstance(uid: string): void;

  notify(message: string | null): void;
}

export const DEFAULT_SETTINGS: ChartSettings = {
  scale: 'normal', grid: true, watermark: false, sessionBreaks: false,
  countdown: true, bidAsk: true, bidAskBox: true, timezone: 'local', boxSize: 0,
};

export const MAIN_LIST = 'Main';
const MAX_JOURNAL = 2000;

const defaultChart = (): ChartDocument => ({
  symbol: 'BINANCE:BTCUSD', timeframe: '1h', chartType: 'candles', indicators: [], scripts: [], settings: { ...DEFAULT_SETTINGS },
});

export function sanitizePractice(value: unknown): PracticeAccount {
  const v = (value ?? {}) as Partial<PracticeAccount>;
  const capital = typeof v.capital === 'number' && Number.isFinite(v.capital) && v.capital > 0
    ? Math.min(MAX_CAPITAL, Math.round(v.capital * 100) / 100)
    : DEFAULT_CAPITAL;
  const epoch = typeof v.epoch === 'number' && Number.isInteger(v.epoch) && v.epoch >= 0 ? v.epoch : 0;
  return { capital, epoch };
}

export function defaultPersisted(): PersistedState {
  const chart = defaultChart();
  return {
    chart,
    multi: { grid: '1', panes: [chart], active: 0, sync: { ...DEFAULT_SYNC } },
    theme: 'dark',
    chartTheme: 'dark',
    removeLocked: false,
    favorites: ['1m', '5m', '15m', '1h', '4h', '1D'],
    magnet: false,
    favoriteTools: [],
    favoriteBar: true,
    analyst: { ...DEFAULT_ANALYST, models: { ...DEFAULT_ANALYST.models } },
    favoriteDock: 'float',
    replaySessions: [],
    cursor: 'cross',
    stayInDrawing: false,
    lockDrawings: false,
    animations: true,
    drawingTemplates: [],
    toolStyles: {},
    activeLayoutId: null,
    activeWatchlist: MAIN_LIST,
    watchColumns: ['price', 'change', 'changePercent'],
    collapsedSections: [],
    practice: { capital: DEFAULT_CAPITAL, epoch: 0 },
    panels: { rightOpen: true, rightTab: 'watchlist', rightWidth: 320, bottomOpen: false, bottomTab: 'data', bottomHeight: 200, detailsHeight: DETAILS_HEIGHT.initial },
    drawings: {},
    watchlists: [{ name: MAIN_LIST, symbols: [
      '###Forex', 'DERIV:EURUSD', 'DERIV:GBPUSD', 'DERIV:USDJPY',
      '###Metals and indices', 'DERIV:XAUUSD', 'DERIV:NAS100',
      '###Crypto', 'BINANCE:BTCUSD', 'BINANCE:ETHUSD',
    ] }],
    layouts: [],
    alerts: [],
    alertLog: [],
    journal: [],
    scripts: [],
    ownerId: null,
  };
}

/** The chart at a grid position. */
export const paneDocument = (s: Pick<Preferences, 'chart' | 'multi'>, index: number): ChartDocument =>
  index === s.multi.active ? s.chart : (s.multi.panes[index] ?? s.chart);

/** Every stored chart, with the selected one brought up to date. */
export const allDocuments = (s: Pick<Preferences, 'chart' | 'multi'>): ChartDocument[] =>
  s.multi.panes.map((_, i) => paneDocument(s, i));

const NO_ENTRIES: string[] = [];

/** The active watchlist's markets and section headings. */
export const activeEntries = (s: Pick<PersistedState, 'watchlists' | 'activeWatchlist'>): string[] =>
  (s.watchlists.find((w) => w.name === s.activeWatchlist) ?? s.watchlists[0])?.symbols ?? NO_ENTRIES;

export const activeSymbols = (s: Pick<PersistedState, 'watchlists' | 'activeWatchlist'>): string[] =>
  onlySymbols(activeEntries(s));

const CHART_TYPE_IDS = new Set(['candles', 'hollow', 'bars', 'line', 'area', 'baseline', 'heikin', 'renko', 'linebreak', 'range', 'kagi', 'pnf']);

const list = <T>(input: unknown): T[] => (Array.isArray(input) ? (input as T[]) : []);

function sanitizeSettings(input: unknown): ChartSettings {
  const saved = (typeof input === 'object' && input ? input : {}) as Partial<ChartSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    candles: saved.candles ? sanitizeCandles(saved.candles) : undefined,
    canvas: saved.canvas ? sanitizeCanvas(saved.canvas) : undefined,
  };
}

/** Repairs a chart document from storage or the database. */
export function sanitizeDocument(input: unknown): ChartDocument {
  const base = defaultChart();
  const doc = (input ?? {}) as Partial<ChartDocument>;
  return {
    symbol: findSymbol(String(doc.symbol ?? ''))?.id ?? base.symbol,
    timeframe: parseTimeframe(String(doc.timeframe ?? ''))?.id ?? base.timeframe,
    chartType: CHART_TYPE_IDS.has(doc.chartType as string) ? (doc.chartType as ChartType) : base.chartType,
    indicators: list<IndicatorInstance>(doc.indicators).filter(
      (i) => i && typeof i.uid === 'string' && getIndicator(i.type) && typeof i.params === 'object' && typeof i.styles === 'object',
    ),
    scripts: list<unknown>(doc.scripts).filter(isScriptInstance),
    settings: sanitizeSettings(doc.settings),
  };
}

/** Normalises the grid so that `panes[active]` mirrors `chart`. */
export function sanitizeMulti(input: unknown, chart: ChartDocument): MultiState {
  const multi = (input ?? {}) as Partial<MultiState>;
  const grid = getGrid(multi.grid);
  const panes = list<unknown>(multi.panes).slice(0, 8).map(sanitizeDocument);
  while (panes.length < grid.count) panes.push({ ...chart, indicators: [], scripts: [] });
  const active = Number.isInteger(multi.active) && multi.active! >= 0 && multi.active! < grid.count ? multi.active! : 0;
  panes[active] = chart;
  return { grid: grid.id, panes, active, sync: { ...DEFAULT_SYNC, ...multi.sync } };
}

function sanitizeToolStyles(input: unknown): ToolStyles {
  const saved = (input && typeof input === 'object' ? input : {}) as ToolStyles;
  return Object.fromEntries(
    DRAWING_TYPES.filter((type) => typeof saved[type]?.style?.color === 'string').map((type) => [type, toolDefaults(type, saved)]),
  );
}

/** The stored form of a symbol, e.g. "XAUUSD" from an earlier version becomes "DERIV:XAUUSD". */
const symbolOf = (input: unknown): string | undefined => (typeof input === 'string' ? findSymbol(input)?.id : undefined);

const knownSymbols = (input: unknown): string[] =>
  [...new Set(list<unknown>(input).map(symbolOf).filter((id): id is string => Boolean(id)))];

/** Watchlist entries: known symbols and tidy section headings, each once. */
function knownEntries(input: unknown): string[] {
  let sections = 0;
  const entries = list<unknown>(input).flatMap((raw) => {
    if (typeof raw !== 'string') return [];
    if (!isSection(raw)) return symbolOf(raw) ?? [];
    const heading = sectionEntry(raw);
    return heading && (sections += 1) <= MAX_SECTIONS ? heading : [];
  });
  return [...new Set(entries)];
}

/** Brings the symbol of each saved record up to the stored form. */
const withSymbol = <T extends { symbol: string }>(records: T[]): T[] =>
  records.map((r) => ({ ...r, symbol: symbolOf(r.symbol) ?? r.symbol }));

function sanitizeDrawings(input: unknown): Record<string, Drawing[]> {
  const result: Record<string, Drawing[]> = {};
  for (const [key, saved] of Object.entries((input && typeof input === 'object' ? input : {}) as Record<string, unknown>)) {
    const symbol = symbolOf(key);
    if (!symbol || !Array.isArray(saved)) continue;
    // An old plain key and its new form may both exist: keep every drawing once.
    const merged = [...(result[symbol] ?? [])];
    for (const drawing of saved.filter(isDrawing)) {
      if (!merged.some((d) => d.id === drawing.id)) merged.push(drawing);
    }
    result[symbol] = merged;
  }
  return result;
}

type LegacyState = Partial<PersistedState> & { watchlist?: string[]; replaySave?: unknown };

/** Chart Analyst settings from storage: unknown models dropped, strength clamped to 1..10, flags coerced. */
export function sanitizeAnalyst(value: unknown): AnalystSettings {
  const v = (value && typeof value === 'object' ? value : {}) as { models?: unknown; swingStrength?: unknown; autoRun?: unknown };
  const given = (v.models && typeof v.models === 'object' ? v.models : {}) as Record<string, unknown>;
  const models = { ...DEFAULT_ANALYST.models };
  for (const key of Object.keys(models) as Array<keyof typeof models>) {
    if (key in given) models[key] = Boolean(given[key]);
  }
  const n = typeof v.swingStrength === 'number' && Number.isFinite(v.swingStrength) ? Math.round(v.swingStrength) : DEFAULT_ANALYST.swingStrength;
  return {
    models,
    swingStrength: Math.min(10, Math.max(1, n)),
    autoRun: v.autoRun === undefined ? DEFAULT_ANALYST.autoRun : Boolean(v.autoRun),
  };
}

function sanitizeWatchlists(s: LegacyState, fallback: Watchlist[]): Watchlist[] {
  if (!Array.isArray(s.watchlists)) {
    // Saves from the first version held a single list.
    return Array.isArray(s.watchlist) ? [{ name: MAIN_LIST, symbols: knownSymbols(s.watchlist) }] : fallback;
  }
  const seen = new Set<string>();
  const lists = s.watchlists.flatMap((w) => {
    const name = typeof w?.name === 'string' ? w.name.trim().slice(0, 60) : '';
    if (!name || seen.has(name)) return [];
    seen.add(name);
    return [{ name, symbols: knownEntries(w.symbols) }];
  });
  return lists.length ? lists : fallback;
}

export function sanitizePersisted(input: LegacyState | undefined): PersistedState {
  const base = defaultPersisted();
  const s = input ?? {};
  const chart = sanitizeDocument(s.chart);
  const watchlists = sanitizeWatchlists(s, base.watchlists);
  const columns = list<WatchColumn>(s.watchColumns).filter((c) => c in WATCH_COLUMNS);
  const panels = { ...base.panels, ...(s.panels ?? {}) };
  if (!BOTTOM_TABS.includes(panels.bottomTab)) panels.bottomTab = 'data';
  if (!RIGHT_TABS.includes(panels.rightTab)) panels.rightTab = 'watchlist';
  if (!(panels.detailsHeight >= DETAILS_HEIGHT.min && panels.detailsHeight <= DETAILS_HEIGHT.max)) panels.detailsHeight = DETAILS_HEIGHT.initial;
  return {
    chart,
    multi: sanitizeMulti(s.multi, chart),
    theme: s.theme === 'light' ? 'light' : 'dark',
    // Saves from before the chart had its own theme keep matching the interface.
    chartTheme: (s.chartTheme ?? s.theme) === 'light' ? 'light' : 'dark',
    removeLocked: Boolean(s.removeLocked),
    favorites: Array.isArray(s.favorites) ? s.favorites.filter((f) => parseTimeframe(f)) : base.favorites,
    magnet: Boolean(s.magnet),
    favoriteTools: [...new Set(list<FavoriteTool>(s.favoriteTools).filter(isFavoriteTool))],
    favoriteBar: s.favoriteBar !== false,
    analyst: sanitizeAnalyst(s.analyst),
    favoriteDock: s.favoriteDock === 'header' ? 'header' : 'float',
    // The single saved replay of earlier versions (`replaySave`) becomes a session.
    replaySessions: sanitizeSessions(s.replaySessions, sanitizeReplaySave(s.replaySave), sanitizePractice(s.practice).capital),
    cursor: CURSOR_MODES.includes(s.cursor as CursorMode) ? (s.cursor as CursorMode) : 'cross',
    stayInDrawing: Boolean(s.stayInDrawing),
    lockDrawings: Boolean(s.lockDrawings),
    animations: s.animations !== false,
    drawingTemplates: list<unknown>(s.drawingTemplates).filter(isTemplate).slice(0, MAX_TEMPLATES),
    toolStyles: sanitizeToolStyles(s.toolStyles),
    activeLayoutId: typeof s.activeLayoutId === 'string' ? s.activeLayoutId : null,
    activeWatchlist: watchlists.find((w) => w.name === s.activeWatchlist)?.name ?? watchlists[0].name,
    watchColumns: columns.length ? columns : base.watchColumns,
    collapsedSections: [...new Set(list<unknown>(s.collapsedSections))].filter((key): key is string =>
      watchlists.some((w) => w.symbols.some((e) => isSection(e) && collapseKey(w.name, e) === key))),
    panels,
    practice: sanitizePractice(s.practice),
    drawings: sanitizeDrawings(s.drawings),
    watchlists,
    layouts: list<Layout>(s.layouts)
      .filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string')
      .map((l) => {
        const document: LayoutDocument = sanitizeDocument(l.document);
        if (l.document?.multi) document.multi = sanitizeMulti(l.document.multi, sanitizeDocument(l.document));
        return { ...l, document };
      }),
    alerts: withSymbol(list<unknown>(s.alerts).filter(isAlert)),
    alertLog: list<AlertEvent>(s.alertLog).filter((e) => e && typeof e.id === 'string' && typeof e.message === 'string'),
    journal: withSymbol(list<unknown>(s.journal).filter(isJournalEntry)),
    scripts: list<unknown>(s.scripts).filter(isScript),
    ownerId: typeof s.ownerId === 'string' ? s.ownerId : null,
  };
}

const HISTORY = 100;

export const PERSISTED_KEYS = [
  'chart', 'multi', 'theme', 'chartTheme', 'removeLocked', 'favorites', 'magnet', 'favoriteTools', 'favoriteBar', 'favoriteDock', 'replaySessions', 'cursor', 'analyst',
  'stayInDrawing', 'lockDrawings', 'animations', 'drawingTemplates', 'toolStyles', 'activeLayoutId', 'activeWatchlist', 'watchColumns', 'collapsedSections', 'panels', 'practice', 'drawings', 'watchlists', 'layouts', 'alerts', 'alertLog', 'journal', 'scripts', 'ownerId',
] as const satisfies ReadonlyArray<keyof PersistedState>;

export function pickPersisted(s: PersistedState): PersistedState {
  return Object.fromEntries(PERSISTED_KEYS.map((key) => [key, s[key]])) as unknown as PersistedState;
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => {
      const patchChart = (patch: Partial<ChartDocument>) => set((s) => ({ chart: { ...s.chart, ...patch } }));
      /** Applies a change to the selected chart, or to all of them when synced. */
      const patchCharts = (synced: boolean, change: (doc: ChartDocument) => ChartDocument) =>
        set((s) => ({
          chart: change(s.chart),
          ...(synced ? { multi: { ...s.multi, panes: s.multi.panes.map(change) } } : {}),
        }));

      let lastRecord = { key: '', at: 0 };
      const snapshot = (s: WorkspaceState): Snapshot => {
        const documents = allDocuments(s);
        return { drawings: s.drawings, indicators: documents.map((d) => d.indicators), scripts: documents.map((d) => d.scripts) };
      };
      /**
       * Records the current drawings and indicators for undo. Rapid changes with
       * the same key (dragging a colour picker, typing) become one undo step.
       */
      const record = (key = '') => {
        const now = Date.now();
        const merge = key !== '' && key === lastRecord.key && now - lastRecord.at < 800;
        lastRecord = { key, at: now };
        if (merge) return;
        set((s) => ({ past: [...s.past.slice(-HISTORY), snapshot(s)], future: [] }));
      };
      const symbolDrawings = (symbol = get().chart.symbol) => get().drawings[symbol] ?? [];
      const writeDrawings = (drawings: Drawing[], symbol = get().chart.symbol) =>
        set((s) => ({ drawings: { ...s.drawings, [symbol]: drawings } }));
      const restore = (from: 'past' | 'future', to: 'past' | 'future') => {
        lastRecord = { key: '', at: 0 };
        const state = get();
        const saved = state[from][state[from].length - 1];
        if (!saved) return;
        const library = new Set(state.scripts.map((s) => s.id));
        const objects = (doc: ChartDocument, i: number) => ({
          ...doc,
          indicators: saved.indicators[i] ?? doc.indicators,
          // A script deleted from the library cannot come back onto a chart.
          scripts: saved.scripts[i]?.filter((x) => library.has(x.scriptId)) ?? doc.scripts,
        });
        set({
          [from]: state[from].slice(0, -1),
          [to]: [...state[to], snapshot(state)],
          drawings: saved.drawings,
          chart: objects(state.chart, state.multi.active),
          multi: { ...state.multi, panes: state.multi.panes.map(objects) },
          selectedDrawing: null,
        } as Partial<WorkspaceState>);
      };
      const full = (key: LimitKey, count: number, what: string) => {
        const { limits } = get();
        if (allows(limits, key, count)) return false;
        set({ notice: `Your plan allows ${limits[key]} ${what}.` });
        return true;
      };
      const editList = (change: (symbols: string[]) => string[], name = get().activeWatchlist) =>
        set((s) => ({ watchlists: s.watchlists.map((w) => (w.name === name ? { ...w, symbols: change(w.symbols) } : w)) }));
      const layoutDocument = (): LayoutDocument => {
        const s = get();
        if (s.multi.grid === '1') return s.chart;
        return { ...s.chart, multi: { ...s.multi, panes: allDocuments(s) } };
      };

      return {
        ...defaultPersisted(),
        tool: null,
        selectedDrawing: null,
        alsoSelected: [],
        clipboard: null,
        past: [],
        future: [],
        limits: DEFAULT_LIMITS,
        notice: null,

        setSymbol: (symbol) => {
          const found = findSymbol(symbol);
          if (!found) return;
          patchCharts(get().multi.sync.symbol, (doc) => ({ ...doc, symbol: found.id, settings: { ...doc.settings, boxSize: 0 } }));
          set({ selectedDrawing: null, tool: null });
        },
        setTimeframe: (input) => {
          const tf = parseTimeframe(input);
          if (tf) patchCharts(get().multi.sync.timeframe, (doc) => ({ ...doc, timeframe: tf.id }));
        },
        setChartType: (chartType) => patchChart({ chartType }),
        setSettings: (patch) => set((s) => ({ chart: { ...s.chart, settings: { ...s.chart.settings, ...patch } } })),
        setTheme: (theme) => set({ theme }),
        setChartTheme: (chartTheme) => {
          set({ chartTheme });
          patchCharts(true, (doc) =>
            doc.settings.canvas ? { ...doc, settings: { ...doc.settings, canvas: undefined } } : doc);
        },
        applySettingsToAll: () => {
          const { settings } = get().chart;
          // Box sizes belong to a market's price, so each chart keeps its own.
          patchCharts(true, (doc) => ({ ...doc, settings: { ...settings, boxSize: doc.settings.boxSize } }));
          set({ notice: 'Settings applied to all charts' });
        },
        removeObjects: (what) => {
          const { chart, removeLocked } = get();
          const drawings = what === 'indicators' ? [] : symbolDrawings().filter((d) => removeLocked || !d.locked);
          const studies = what === 'drawings' ? 0 : chart.indicators.length + chart.scripts.length;
          if (!drawings.length && !studies) return;
          record();
          if (drawings.length) {
            const gone = new Set(drawings.map((d) => d.id));
            writeDrawings(symbolDrawings().filter((d) => !gone.has(d.id)));
          }
          if (studies) patchChart({ indicators: [], scripts: [] });
          set({ selectedDrawing: null, notice: 'Removed. Undo restores them.' });
        },
        toggleFavorite: (tf) =>
          set((s) => ({ favorites: s.favorites.includes(tf) ? s.favorites.filter((f) => f !== tf) : [...s.favorites, tf] })),
        setPanels: (patch) => set((s) => ({ panels: { ...s.panels, ...patch } })),

        setGrid: (id) => {
          const grid = getGrid(id);
          const s = get();
          if (full('charts_per_layout', grid.count - 1, 'charts per layout')) return;
          const panes = allDocuments(s);
          const watching = activeSymbols(s);
          while (panes.length < grid.count) {
            // A new chart shows the next watched market that is not on screen yet.
            const unused = watching.find((w) => !panes.some((p) => p.symbol === w));
            panes.push({
              ...s.chart,
              symbol: s.multi.sync.symbol ? s.chart.symbol : (unused ?? s.chart.symbol),
              indicators: [], scripts: [],
              settings: { ...s.chart.settings, boxSize: 0 },
            });
          }
          let active = s.multi.active;
          if (active >= grid.count) {
            [panes[0], panes[active]] = [panes[active], panes[0]];
            active = 0;
          }
          set({ multi: { ...s.multi, grid: grid.id, panes, active }, chart: panes[active], past: [], future: [] });
        },
        setActivePane: (index) => {
          const s = get();
          if (index === s.multi.active || index < 0 || index >= getGrid(s.multi.grid).count) return;
          const panes = allDocuments(s);
          set({
            multi: { ...s.multi, panes, active: index },
            chart: panes[index],
            selectedDrawing: null,
          });
        },
        setSync: (patch) => {
          set((s) => ({ multi: { ...s.multi, sync: { ...s.multi.sync, ...patch } } }));
          // Turning a link on brings the other charts into line straight away.
          if (patch.symbol) get().setSymbol(get().chart.symbol);
          if (patch.timeframe) get().setTimeframe(get().chart.timeframe);
        },

        addIndicator: (type) => {
          const { chart } = get();
          if (full('indicators_per_chart', chart.indicators.length, 'indicators per chart')) return;
          record();
          patchChart({ indicators: [...get().chart.indicators, createInstance(type)] });
        },
        updateIndicator: (id, patch) => {
          record(`${id}:${Object.keys(patch).join()}`);
          patchChart({ indicators: get().chart.indicators.map((i) => (i.uid === id ? { ...i, ...patch } : i)) });
        },
        removeIndicator: (id) => {
          record();
          patchChart({ indicators: get().chart.indicators.filter((i) => i.uid !== id) });
        },
        cloneIndicator: (id) => {
          const { indicators, scripts } = get().chart;
          const found = indicators.find((i) => i.uid === id);
          if (!found || full('indicators_per_chart', indicators.length + scripts.length, 'indicators per chart')) return;
          record();
          const copy = { ...structuredClone(found), uid: uid() };
          patchChart({ indicators: indicators.flatMap((i) => (i.uid === id ? [i, copy] : [i])) });
        },

        setTool: (tool) => set({ tool, selectedDrawing: null }),
        select: (selectedDrawing) => set({ selectedDrawing, alsoSelected: [] }),
        selectMany: (ids) => set({ selectedDrawing: ids.at(-1) ?? null, alsoSelected: ids.slice(0, -1) }),
        toggleMagnet: () => set((s) => ({ magnet: !s.magnet })),
        toggleFavoriteTool: (tool) =>
          set((s) => {
            const had = s.favoriteTools.includes(tool);
            return {
              favoriteTools: had ? s.favoriteTools.filter((t) => t !== tool) : [...s.favoriteTools, tool],
              // Starring a tool brings the toolbar back if it was put away.
              favoriteBar: had ? s.favoriteBar : true,
            };
          }),
        moveFavoriteTool: (tool, toIndex) =>
          set((s) => {
            const from = s.favoriteTools.indexOf(tool);
            if (from < 0) return {};
            const to = Math.min(Math.max(toIndex, 0), s.favoriteTools.length - 1);
            if (to === from) return {};
            const next = [...s.favoriteTools];
            next.splice(from, 1);
            next.splice(to, 0, tool);
            return { favoriteTools: next };
          }),
        setFavoriteBar: (favoriteBar) => set({ favoriteBar }),
        setAnalyst: (patch) => set((s) => ({ analyst: sanitizeAnalyst({ ...s.analyst, ...patch, models: { ...s.analyst.models, ...(patch.models ?? {}) } }) })),
        setFavoriteDock: (favoriteDock) => set({ favoriteDock }),
        saveReplaySession: (session) =>
          set((s) => ({
            replaySessions: [session, ...s.replaySessions.filter((x) => x.id !== session.id)].slice(0, MAX_SESSIONS),
          })),
        renameReplaySession: (id, title) =>
          set((s) => ({
            replaySessions: s.replaySessions.map((x) => (x.id === id ? { ...x, title: cleanTitle(title, x.title) } : x)),
          })),
        deleteReplaySession: (id) =>
          set((s) => ({
            replaySessions: s.replaySessions.filter((x) => x.id !== id),
            journal: s.journal.filter((e) => e.session !== id),
          })),
        setCursor: (cursor) => set({ cursor, tool: null }),
        saveTemplate: (drawingId, input) => {
          const drawing = symbolDrawings().find((d) => d.id === drawingId);
          const name = input.trim().slice(0, 40);
          if (!drawing || !name) return false;
          const others = get().drawingTemplates.filter((t) => !(t.type === drawing.type && t.name === name));
          if (others.length >= MAX_TEMPLATES) {
            set({ notice: `Up to ${MAX_TEMPLATES} templates can be saved.` });
            return false;
          }
          const look = structuredClone(appearance(drawing));
          set({
            drawingTemplates: [
              ...others,
              { ...look, id: uid(), name, type: drawing.type, ...(drawing.text ? { text: drawing.text } : {}) },
            ],
            notice: `Template “${name}” saved`,
          });
          return true;
        },
        applyTemplate: (drawingId, templateId) => {
          const template = get().drawingTemplates.find((t) => t.id === templateId);
          const drawing = symbolDrawings().find((d) => d.id === drawingId);
          if (!template || drawing?.type !== template.type) return;
          const { style, textStyle, options, text } = structuredClone(template);
          // A template saved with words brings them along; one saved without leaves the drawing's own.
          get().updateDrawing(drawingId, { style, textStyle, options, ...(text !== undefined ? { text } : {}) });
        },
        saveToolTemplate: (type, input) => {
          const name = input.trim().slice(0, 40);
          if (!name) return false;
          const others = get().drawingTemplates.filter((t) => !(t.type === type && t.name === name));
          if (others.length >= MAX_TEMPLATES) {
            set({ notice: `Up to ${MAX_TEMPLATES} templates can be saved.` });
            return false;
          }
          const look = structuredClone(toolDefaults(type, get().toolStyles));
          set({ drawingTemplates: [...others, { ...look, id: uid(), name, type }], notice: `Template “${name}” saved` });
          return true;
        },
        applyTemplateToTool: (type, templateId) => {
          const template = get().drawingTemplates.find((t) => t.id === templateId);
          if (!template || template.type !== type) return;
          const { style, textStyle, options } = structuredClone(template);
          set((s) => ({ toolStyles: { ...s.toolStyles, [type]: { style, textStyle, options } }, notice: `Template “${template.name}” will be used for the next drawing` }));
        },
        applyDefaultTemplate: (drawingId) => {
          const drawing = symbolDrawings().find((d) => d.id === drawingId);
          if (!drawing) return;
          const { style, textStyle, options } = factoryDefaults(drawing.type);
          get().updateDrawing(drawingId, { style, textStyle, options });
        },
        resetToolDefaults: (type) =>
          set((s) => {
            const { [type]: _dropped, ...rest } = s.toolStyles;
            return { toolStyles: rest, notice: 'Default look will be used for the next drawing' };
          }),
        deleteTemplate: (templateId) =>
          set((s) => ({ drawingTemplates: s.drawingTemplates.filter((t) => t.id !== templateId) })),
        cloneDrawing: (id) => {
          const clipboard = get().clipboard;
          set({ selectedDrawing: id });
          get().copySelected();
          get().paste();
          // Cloning leaves whatever was copied earlier ready to paste.
          set({ clipboard, notice: null });
        },
        reorderDrawing: (id, to) => {
          const found = symbolDrawings().find((d) => d.id === id);
          if (!found) return;
          const rest = symbolDrawings().filter((d) => d.id !== id);
          get().commitDrawings(to === 'front' ? [...rest, found] : [found, ...rest]);
        },
        commitDrawings: (drawings, symbol) => {
          record();
          writeDrawings(drawings, symbol);
        },
        updateDrawing: (id, patch) => {
          const found = symbolDrawings().find((d) => d.id === id);
          if (!found) return;
          record(`${id}:${Object.keys(patch).join()}`);
          const next = { ...found, ...patch };
          writeDrawings(symbolDrawings().map((d) => (d.id === id ? next : d)));
          // Only this drawing's own tool picks up the new look.
          if (patch.style || patch.textStyle || patch.options) {
            set((s) => ({ toolStyles: { ...s.toolStyles, [next.type]: appearance(next) } }));
          }
        },
        removeDrawing: (id) => {
          record();
          writeDrawings(symbolDrawings().filter((d) => d.id !== id));
          if (get().selectedDrawing === id) set({ selectedDrawing: null });
        },
        removeDrawings: (ids) => {
          const gone = new Set(symbolDrawings().filter((d) => ids.includes(d.id) && !d.locked).map((d) => d.id));
          if (!gone.size) return;
          record();
          writeDrawings(symbolDrawings().filter((d) => !gone.has(d.id)));
          set({ selectedDrawing: null, alsoSelected: [] });
        },
        copySelected: () => {
          const found = symbolDrawings().find((d) => d.id === get().selectedDrawing);
          if (found) set({ clipboard: found, notice: 'Drawing copied' });
        },
        paste: () => {
          const source = get().clipboard;
          if (!source) return;
          // Offset slightly in price so the copy does not hide the original.
          const reference = source.points[0].price;
          const shift = reference * 0.001;
          const copy: Drawing = {
            ...source,
            id: uid(),
            locked: false,
            hidden: false,
            style: { ...source.style },
            points: source.points.map((p) => ({ time: p.time, price: p.price - shift })),
          };
          get().commitDrawings([...symbolDrawings(), copy]);
          set({ selectedDrawing: copy.id });
        },
        undo: () => restore('past', 'future'),
        redo: () => restore('future', 'past'),

        createWatchlist: (input) => {
          const name = input.trim().slice(0, 60);
          const { watchlists } = get();
          if (!name || watchlists.some((w) => w.name === name)) {
            set({ notice: name ? 'A list with that name already exists.' : 'Give the list a name.' });
            return false;
          }
          if (full('watchlists', watchlists.length, 'watchlists')) return false;
          set({ watchlists: [...watchlists, { name, symbols: [] }], activeWatchlist: name });
          return true;
        },
        renameWatchlist: (name, input) => {
          const next = input.trim().slice(0, 60);
          const { watchlists, activeWatchlist } = get();
          if (next === name) return true;
          if (!next || watchlists.some((w) => w.name === next)) {
            set({ notice: next ? 'A list with that name already exists.' : 'Give the list a name.' });
            return false;
          }
          set({
            watchlists: watchlists.map((w) => (w.name === name ? { ...w, name: next } : w)),
            activeWatchlist: activeWatchlist === name ? next : activeWatchlist,
            collapsedSections: get().collapsedSections.map((key) =>
              (key.startsWith(collapseKey(name, '')) ? collapseKey(next, key.slice(name.length + 1)) : key)),
          });
          return true;
        },
        deleteWatchlist: (name) => {
          const { watchlists, activeWatchlist } = get();
          if (watchlists.length < 2) return set({ notice: 'Keep at least one watchlist.' });
          const rest = watchlists.filter((w) => w.name !== name);
          set({
            watchlists: rest,
            activeWatchlist: activeWatchlist === name ? rest[0].name : activeWatchlist,
            collapsedSections: get().collapsedSections.filter((key) => !key.startsWith(collapseKey(name, ''))),
          });
        },
        setActiveWatchlist: (name) => {
          if (get().watchlists.some((w) => w.name === name)) set({ activeWatchlist: name });
        },
        addToWatchlist: (symbol, target = get().activeWatchlist, section) => {
          const found = get().watchlists.find((w) => w.name === target);
          const id = symbolOf(symbol);
          if (!found || !id || found.symbols.includes(id)) return;
          if (full('watchlist_symbols', onlySymbols(found.symbols).length, 'symbols in a watchlist')) return;
          editList((entries) => (section === undefined ? [...entries, id] : insertIntoSection(entries, id, section)), target);
        },
        removeFromWatchlist: (symbol) => editList((entries) => entries.filter((e) => e !== symbol)),
        moveInWatchlist: (entry, toIndex) => editList((entries) => moveEntry(entries, entry, toIndex)),
        replaceWatchlist: (entries) => {
          let room = get().limits.watchlist_symbols ?? Infinity;
          const valid = knownEntries(entries).filter((e) => isSection(e) || room-- > 0);
          editList(() => valid);
        },
        addSection: (name, before) => {
          const entries = activeEntries(get());
          const heading = sectionEntry(name);
          if (!heading) return false;
          if (entries.includes(heading)) {
            get().notify(`This list already has a section called “${sectionName(heading)}”.`);
            return false;
          }
          if (countSections(entries) >= MAX_SECTIONS) {
            get().notify(`A list can have up to ${MAX_SECTIONS} sections.`);
            return false;
          }
          const at = before === undefined ? -1 : entries.indexOf(before);
          editList((current) => (at < 0 ? [...current, heading] : [...current.slice(0, at), heading, ...current.slice(at)]));
          return true;
        },
        renameSection: (section, name) => {
          const entries = activeEntries(get());
          const heading = sectionEntry(name);
          if (!heading || !entries.includes(section)) return false;
          if (heading === section) return true;
          if (entries.includes(heading)) {
            get().notify(`This list already has a section called “${sectionName(heading)}”.`);
            return false;
          }
          const { activeWatchlist, collapsedSections } = get();
          editList((current) => current.map((e) => (e === section ? heading : e)));
          const was = collapseKey(activeWatchlist, section);
          set({ collapsedSections: collapsedSections.map((k) => (k === was ? collapseKey(activeWatchlist, heading) : k)) });
          return true;
        },
        removeSection: (section) => {
          const key = collapseKey(get().activeWatchlist, section);
          editList((entries) => entries.filter((e) => e !== section));
          set((s) => ({ collapsedSections: s.collapsedSections.filter((k) => k !== key) }));
        },
        moveWatchSection: (section, before) => editList((entries) => moveSection(entries, section, before)),
        moveToSection: (symbol, section) =>
          editList((entries) => (entries.includes(symbol) ? insertIntoSection(entries, symbol, section) : entries)),
        toggleSection: (section) =>
          set((s) => {
            const key = collapseKey(s.activeWatchlist, section);
            const folded = s.collapsedSections.includes(key);
            return { collapsedSections: folded ? s.collapsedSections.filter((k) => k !== key) : [...s.collapsedSections, key] };
          }),
        setWatchColumns: (watchColumns) => {
          if (watchColumns.length) set({ watchColumns });
        },

        saveLayout: (name) => {
          const { layouts } = get();
          if (full('saved_layouts', layouts.length, 'saved layouts')) return;
          const layout: Layout = { id: uid(), name: name.trim().slice(0, 80) || 'Untitled', document: layoutDocument(), updatedAt: Date.now() };
          set({ layouts: [layout, ...layouts], activeLayoutId: layout.id, notice: `Saved “${layout.name}”` });
        },
        updateLayout: (id) => {
          const document = layoutDocument();
          set((s) => ({
            layouts: s.layouts.map((l) => (l.id === id ? { ...l, document, updatedAt: Date.now() } : l)),
            notice: 'Layout saved',
          }));
        },
        loadLayout: (id) => {
          const layout = get().layouts.find((l) => l.id === id);
          if (!layout) return;
          const chart = sanitizeDocument(layout.document);
          const saved = layout.document.multi;
          const multi = sanitizeMulti(saved ?? { sync: get().multi.sync }, chart);
          set({ chart, multi, activeLayoutId: id, selectedDrawing: null, tool: null, past: [], future: [] });
        },
        renameLayout: (id, name) =>
          set((s) => ({
            layouts: s.layouts.map((l) => (l.id === id && name.trim() ? { ...l, name: name.trim().slice(0, 80), updatedAt: Date.now() } : l)),
          })),
        duplicateLayout: (id) => {
          const { layouts } = get();
          const source = layouts.find((l) => l.id === id);
          if (!source || full('saved_layouts', layouts.length, 'saved layouts')) return;
          set({ layouts: [{ ...source, id: uid(), name: `${source.name} copy`.slice(0, 80), updatedAt: Date.now() }, ...layouts] });
        },
        deleteLayout: (id) =>
          set((s) => ({
            layouts: s.layouts.filter((l) => l.id !== id),
            activeLayoutId: s.activeLayoutId === id ? null : s.activeLayoutId,
          })),

        saveAlert: (alert) => {
          const { alerts } = get();
          const exists = alerts.some((a) => a.id === alert.id);
          if (!exists && full('alerts', alerts.length, 'alerts')) return false;
          set({ alerts: exists ? alerts.map((a) => (a.id === alert.id ? alert : a)) : [alert, ...alerts] });
          return true;
        },
        patchAlert: (id, patch) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
        moveAlert: (id, price) =>
          set((s) => ({
            alerts: s.alerts.map((a) =>
              a.id === id && a.condition.kind === 'price' && a.condition.value !== price
                // Bars that closed before the move must not count against the new level.
                ? { ...a, condition: { ...a.condition, value: price }, createdAt: Date.now(), lastFiredAt: null, lastFiredBar: null }
                : a),
          })),
        removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
        logAlert: (event) => set((s) => ({ alertLog: [event, ...s.alertLog].slice(0, MAX_ALERT_LOG) })),
        clearAlertLog: () => set({ alertLog: [] }),

        resetPractice: (capital) =>
          set((s) => ({ practice: { capital: sanitizePractice({ capital }).capital, epoch: s.practice.epoch + 1 } })),
        saveJournal: (entry) =>
          set((s) => {
            const old = s.journal.find((e) => e.id === entry.id);
            // `recordedAt` is when the entry was first saved: the journal lists the latest saved first, whatever the trade's own date.
            const saved = { ...entry, recordedAt: old?.recordedAt ?? entry.recordedAt ?? Date.now() };
            return {
              journal: old ? s.journal.map((e) => (e.id === entry.id ? saved : e)) : [saved, ...s.journal].slice(0, MAX_JOURNAL),
            };
          }),
        removeJournal: (id) => set((s) => ({ journal: s.journal.filter((e) => e.id !== id) })),

        saveScript: (id, rawName, source) => {
          const name = rawName.trim().slice(0, 60) || 'Untitled script';
          if (source.length > MAX_SOURCE) {
            set({ notice: `Scripts are limited to ${MAX_SOURCE.toLocaleString()} characters.` });
            return null;
          }
          const { scripts } = get();
          const found = scripts.find((s) => s.id === id);
          if (!found) {
            if (full('scripts', scripts.length, 'scripts')) return null;
            const script: Script = { id: uid(), name, source, updatedAt: Date.now(), versions: [] };
            set({ scripts: [script, ...scripts] });
            return script.id;
          }
          const versions = found.source === source
            ? found.versions
            : [{ source: found.source, savedAt: found.updatedAt }, ...found.versions].slice(0, MAX_VERSIONS);
          set({ scripts: scripts.map((s) => (s.id === found.id ? { ...found, name, source, versions, updatedAt: Date.now() } : s)) });
          return found.id;
        },
        deleteScript: (id) => {
          const strip = (doc: ChartDocument) => ({ ...doc, scripts: doc.scripts.filter((i) => i.scriptId !== id) });
          set((s) => ({
            scripts: s.scripts.filter((x) => x.id !== id),
            alerts: s.alerts.filter((a) => !(a.condition.kind === 'script' && a.condition.scriptId === id)),
          }));
          patchCharts(true, strip);
        },
        applyScript: (scriptId) => {
          const { chart, scripts } = get();
          if (!scripts.some((s) => s.id === scriptId)) return;
          if (chart.scripts.some((i) => i.scriptId === scriptId)) return;
          if (full('indicators_per_chart', chart.indicators.length + chart.scripts.length, 'indicators per chart')) return;
          record();
          patchChart({ scripts: [...get().chart.scripts, { uid: uid(), scriptId, inputs: {}, hidden: false }] });
        },
        updateScriptInstance: (id, patch) => {
          record(`${id}:${Object.keys(patch).join()}`);
          patchChart({ scripts: get().chart.scripts.map((i) => (i.uid === id ? { ...i, ...patch } : i)) });
        },
        removeScriptInstance: (id) => {
          record();
          patchChart({ scripts: get().chart.scripts.filter((i) => i.uid !== id) });
        },

        notify: (notice) => set({ notice }),
      };
    },
    {
      name: 'forexcharts.workspace',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => pickPersisted(state),
      merge: (persisted, current) => ({ ...current, ...sanitizePersisted(persisted as LegacyState) }),
      // Rehydrated explicitly on the client to avoid server/client mismatches.
      skipHydration: true,
    },
  ),
);
