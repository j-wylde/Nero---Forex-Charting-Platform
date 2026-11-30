export type GridId = '1' | '2h' | '2v' | '3h' | '3l' | '4' | '6' | '8';

export interface Grid {
  id: GridId;
  label: string;
  count: number;
  columns: number;
  rows: number;
  /** The first chart fills the whole first column. */
  tallFirst?: boolean;
}

export const GRIDS: Grid[] = [
  { id: '1', label: 'Single chart', count: 1, columns: 1, rows: 1 },
  { id: '2h', label: '2 charts, side by side', count: 2, columns: 2, rows: 1 },
  { id: '2v', label: '2 charts, stacked', count: 2, columns: 1, rows: 2 },
  { id: '3h', label: '3 charts, side by side', count: 3, columns: 3, rows: 1 },
  { id: '3l', label: '3 charts, one large', count: 3, columns: 2, rows: 2, tallFirst: true },
  { id: '4', label: '4 charts', count: 4, columns: 2, rows: 2 },
  { id: '6', label: '6 charts', count: 6, columns: 3, rows: 2 },
  { id: '8', label: '8 charts', count: 8, columns: 4, rows: 2 },
];

export const getGrid = (id: unknown): Grid => GRIDS.find((g) => g.id === id) ?? GRIDS[0];

/** What follows the selected chart across the others. */
export interface SyncOptions {
  symbol: boolean;
  timeframe: boolean;
  crosshair: boolean;
}

export const DEFAULT_SYNC: SyncOptions = { symbol: false, timeframe: false, crosshair: true };
