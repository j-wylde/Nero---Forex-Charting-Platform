import type { EquityPoint, Trade } from './lang/broker';

export interface DrawdownPoint {
  time: number;
  /** Zero or negative, as a percentage below the running peak. */
  percent: number;
}

export interface Metrics {
  netProfit: number;
  netPercent: number;
  grossProfit: number;
  /** Positive number. */
  grossLoss: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  profitFactor: number | null;
  /** Largest fall from a peak of closing equity. */
  maxDrawdown: number;
  maxDrawdownPercent: number;
  averageTrade: number | null;
  averageWin: number | null;
  /** Positive number. */
  averageLoss: number | null;
  /** Average win divided by average loss. */
  payoffRatio: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  sharpe: number | null;
  sortino: number | null;
  commission: number;
  averageBars: number | null;
  drawdown: DrawdownPoint[];
}

/** Ratios from fewer daily returns than this say nothing useful. */
const MIN_DAYS = 20;

const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
const average = (list: number[]) => (list.length ? total(list) / list.length : null);

/** Return of each UTC day, from the day's last equity value. */
function dailyReturns(equity: EquityPoint[], start: number): number[] {
  const closes: number[] = [];
  let day = NaN;
  for (const point of equity) {
    const key = Math.floor(point.time / 86400);
    if (key === day) closes[closes.length - 1] = point.equity;
    else closes.push(point.equity);
    day = key;
  }
  let previous = start;
  const returns: number[] = [];
  for (const close of closes) {
    if (previous <= 0) break;
    returns.push(close / previous - 1);
    previous = close;
  }
  return returns;
}

export function computeMetrics(trades: Trade[], equity: EquityPoint[], initialCapital: number, daysPerYear: number): Metrics {
  const profits = trades.map((t) => t.pnl);
  const winners = profits.filter((p) => p > 0);
  const losers = profits.filter((p) => p < 0);
  const grossProfit = total(winners);
  const grossLoss = -total(losers);
  const netProfit = total(profits);
  const averageWin = average(winners);
  const averageLoss = losers.length ? grossLoss / losers.length : null;

  let peak = initialCapital;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;
  const drawdown = equity.map(({ time, equity: value }) => {
    peak = Math.max(peak, value);
    const fall = peak - value;
    const percent = peak > 0 ? (fall / peak) * 100 : 0;
    maxDrawdown = Math.max(maxDrawdown, fall);
    maxDrawdownPercent = Math.max(maxDrawdownPercent, percent);
    return { time, percent: percent ? -percent : 0 };
  });

  const returns = dailyReturns(equity, initialCapital);
  let sharpe: number | null = null;
  let sortino: number | null = null;
  if (returns.length >= MIN_DAYS) {
    const mean = average(returns)!;
    const deviation = Math.sqrt(total(returns.map((r) => (r - mean) ** 2)) / (returns.length - 1));
    const downside = Math.sqrt(total(returns.map((r) => Math.min(r, 0) ** 2)) / returns.length);
    const scale = Math.sqrt(daysPerYear);
    if (deviation > 0) sharpe = (mean / deviation) * scale;
    if (downside > 0) sortino = (mean / downside) * scale;
  }

  return {
    netProfit,
    netPercent: (netProfit / initialCapital) * 100,
    grossProfit,
    grossLoss,
    totalTrades: trades.length,
    wins: winners.length,
    losses: losers.length,
    winRate: trades.length ? (winners.length / trades.length) * 100 : null,
    profitFactor: grossLoss ? grossProfit / grossLoss : null,
    maxDrawdown,
    maxDrawdownPercent,
    averageTrade: average(profits),
    averageWin,
    averageLoss,
    payoffRatio: averageWin !== null && averageLoss ? averageWin / averageLoss : null,
    largestWin: winners.length ? Math.max(...winners) : null,
    largestLoss: losers.length ? Math.min(...losers) : null,
    sharpe,
    sortino,
    commission: total(trades.map((t) => t.commission)),
    averageBars: average(trades.map((t) => t.bars)),
    drawdown,
  };
}

export function tradesToCsv(trades: Trade[]): string {
  const iso = (t: number) => new Date(t * 1000).toISOString();
  const cell = (text: string) => {
    // Entry ids come from the script; stop spreadsheets reading them as formulas.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = 'trade,entry_id,side,entry_utc,entry_price,exit_utc,exit_price,quantity,profit,profit_percent,commission,exit_reason,bars,run_up,drawdown';
  const rows = trades.map((t) => [
    t.id, cell(t.entryId), t.side, iso(t.entryTime), t.entryPrice, iso(t.exitTime), t.exitPrice, t.qty,
    t.pnl.toFixed(2), t.pnlPercent.toFixed(4), t.commission.toFixed(2), t.reason, t.bars, t.runUp.toFixed(2), t.drawdown.toFixed(2),
  ].join(','));
  return [header, ...rows].join('\n');
}
