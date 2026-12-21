/**
 * Monte Carlo simulation of a strategy's account from three summary numbers: win rate,
 * average win and average loss, each in percent of the account per trade. This is a
 * simulation of what could happen if those numbers held, not a record of what did.
 * The random numbers come from a seeded generator, so the same inputs give the same paths.
 */
export interface MonteCarloInput {
  simulations: number;
  tradesPerSim: number;
  startBalance: number;
  /** 0-100. */
  winRate: number;
  /** Percent of the balance gained by a winning trade (positive). */
  avgGain: number;
  /** Percent of the balance lost by a losing trade (positive number). */
  avgLoss: number;
  seed?: number;
}

export interface SimulationPath { values: number[]; final: number; maxDrawdown: number; maxWinStreak: number; maxLossStreak: number }

export interface MonteCarloResult {
  paths: SimulationPath[];
  tradesPerSim: number;
  avgFinal: number;
  medianFinal: number;
  maxFinal: number;
  minFinal: number;
  /** Mean of the largest peak-to-trough fall of each path, in percent. */
  avgMaxDrawdown: number;
  worstDrawdown: number;
  maxWinStreak: number;
  maxLossStreak: number;
  /** Average gain divided by average loss; null with no loss. */
  avgRr: number | null;
}

export const MAX_SIMULATIONS = 500;
export const MAX_SIM_TRADES = 2000;

/** mulberry32: a small seeded generator returning numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clampInput = (input: MonteCarloInput): MonteCarloInput => ({
  ...input,
  simulations: Math.min(MAX_SIMULATIONS, Math.max(1, Math.floor(input.simulations) || 1)),
  tradesPerSim: Math.min(MAX_SIM_TRADES, Math.max(1, Math.floor(input.tradesPerSim) || 1)),
  startBalance: Math.max(0, input.startBalance || 0),
  winRate: Math.min(100, Math.max(0, input.winRate || 0)),
  avgGain: Math.max(0, input.avgGain || 0),
  avgLoss: Math.min(100, Math.max(0, input.avgLoss || 0)),
});

export function runMonteCarlo(raw: MonteCarloInput): MonteCarloResult {
  const input = clampInput(raw);
  const random = seededRandom(input.seed ?? 1);
  const paths: SimulationPath[] = [];
  for (let s = 0; s < input.simulations; s += 1) {
    let balance = input.startBalance;
    let peak = balance;
    let maxDrawdown = 0;
    let wins = 0;
    let losses = 0;
    let maxWinStreak = 0;
    let maxLossStreak = 0;
    const values = [balance];
    for (let i = 0; i < input.tradesPerSim; i += 1) {
      const win = random() * 100 < input.winRate;
      balance *= win ? 1 + input.avgGain / 100 : 1 - input.avgLoss / 100;
      values.push(balance);
      wins = win ? wins + 1 : 0;
      losses = win ? 0 : losses + 1;
      maxWinStreak = Math.max(maxWinStreak, wins);
      maxLossStreak = Math.max(maxLossStreak, losses);
      peak = Math.max(peak, balance);
      if (peak > 0) maxDrawdown = Math.max(maxDrawdown, ((peak - balance) / peak) * 100);
    }
    paths.push({ values, final: balance, maxDrawdown, maxWinStreak, maxLossStreak });
  }
  const finals = paths.map((p) => p.final).sort((a, b) => a - b);
  const mid = Math.floor(finals.length / 2);
  return {
    paths,
    tradesPerSim: input.tradesPerSim,
    avgFinal: finals.reduce((a, b) => a + b, 0) / finals.length,
    medianFinal: finals.length % 2 ? finals[mid] : (finals[mid - 1] + finals[mid]) / 2,
    maxFinal: finals[finals.length - 1],
    minFinal: finals[0],
    avgMaxDrawdown: paths.reduce((a, p) => a + p.maxDrawdown, 0) / paths.length,
    worstDrawdown: Math.max(...paths.map((p) => p.maxDrawdown)),
    maxWinStreak: Math.max(...paths.map((p) => p.maxWinStreak)),
    maxLossStreak: Math.max(...paths.map((p) => p.maxLossStreak)),
    avgRr: input.avgLoss > 0 ? input.avgGain / input.avgLoss : null,
  };
}
