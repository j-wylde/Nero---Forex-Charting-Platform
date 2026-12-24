import { candleFindings } from './candles';
import { findingLabel } from './drawings';
import { gapFindings } from './gaps';
import { levelFindings } from './levels';
import { liquidityFindings } from './liquidity';
import { orderBlockFindings } from './orderBlocks';
import { consolidationFindings } from './patterns/consolidations';
import { flagFindings } from './patterns/flags';
import { reversalFindings } from './patterns/reversals';
import { structureFindings, trendAt } from './structure';
import { DEFAULT_SETTINGS, type Analysis, type AnalysisInput, type AnalysisModule, type Direction, type Finding, type FindingModel, type Settings } from './types';
import { zoneFindings } from './zones';

/** Fewer closed bars than this cannot support the rules. */
export const MIN_BARS = 30;

export interface RegisteredModule {
  /** Shown in notes when the module fails. */
  name: string;
  model: FindingModel;
  run: AnalysisModule;
}

/**
 * Every rule set, in one list. A new model (chart patterns, ICT, BTMM) is one more entry.
 * Modules receive the structure findings the engine computed once.
 */
export const MODULES: ReadonlyArray<RegisteredModule> = [
  { name: 'market structure', model: 'structure', run: (_input, _settings, structure) => structure },
  { name: 'candle patterns', model: 'candle', run: (input, settings) => candleFindings(input, settings) },
  { name: 'supply and demand', model: 'sd', run: (input, settings) => zoneFindings(input, settings) },
  { name: 'order blocks', model: 'smc', run: orderBlockFindings },
  { name: 'fair value gaps', model: 'smc', run: (input, settings) => gapFindings(input, settings) },
  { name: 'liquidity', model: 'smc', run: (input, settings) => liquidityFindings(input, settings) },
  { name: 'key levels', model: 'smc', run: (input, settings) => levelFindings(input, settings) },
  { name: 'reversal patterns', model: 'pattern', run: (input, settings) => reversalFindings(input, settings) },
  { name: 'triangles, wedges and channels', model: 'pattern', run: (input, settings) => consolidationFindings(input, settings) },
  { name: 'flags', model: 'pattern', run: (input, settings) => flagFindings(input, settings) },
];

const sign = (direction: Direction) => (direction === 'bullish' ? 1 : direction === 'bearish' ? -1 : 0);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function tally(input: AnalysisInput, settings: Settings, structure: Finding[], findings: Finding[], notes: string[]): { bias: Direction; biasWhy: string[] } {
  let score = 0;
  const biasWhy: string[] = [];
  const add = (weight: number, direction: Direction, text: string) => {
    if (direction === 'neutral') return;
    score += weight * sign(direction);
    biasWhy.push(`${text} (${weight * sign(direction) > 0 ? '+' : ''}${weight * sign(direction)})`);
  };

  if (settings.models.structure) {
    const last = structure[structure.length - 1];
    if (last) add(2, last.direction, `Structure on this timeframe is ${last.direction}: the last break was a ${last.direction} ${last.kind.toUpperCase()} at ${last.levels.broken}`);
    if (input.higher && input.higher.length >= MIN_BARS) {
      try {
        const trend = trendAt({ ...input, candles: input.higher }, settings);
        add(2, trend, `Higher-timeframe structure is ${trend}`);
      } catch (error) {
        notes.push(`higher-timeframe structure failed: ${message(error)}`);
      }
    }
  }
  const range = findings.find((f) => f.kind === 'premiumDiscount');
  if (range) add(1, range.direction, `Price is in ${range.direction === 'bullish' ? 'discount' : 'premium'} of the last swing range`);

  if (settings.models.pattern) {
    // Only a pattern a bar has closed through counts; one still forming adds nothing. `findings` is newest first.
    const confirmed = findings.find((f) => f.model === 'pattern' && f.state === 'mitigated' && f.direction !== 'neutral');
    if (confirmed) add(1, confirmed.direction, `Chart pattern: a confirmed ${findingLabel(confirmed).toLowerCase()} points ${confirmed.direction}`);
  }

  if (biasWhy.length === 0) biasWhy.push('No structure break or swing range found yet.');
  return { bias: score > 0 ? 'bullish' : score < 0 ? 'bearish' : 'neutral', biasWhy };
}

/** Rounds numbers with long decimals (floating point noise) to 8 significant digits for reading. */
export function tidyNumbers(text: string): string {
  return text.replace(/\d+\.\d{7,}/g, (n) => String(Number(Number(n).toPrecision(8))));
}

/**
 * Runs every enabled module over closed bars. A module that throws is reported in `notes`
 * and the rest still run. The result depends only on the bars given, so analysing a prefix of
 * a series never uses anything later.
 */
export function analyse(input: AnalysisInput, settings: Settings = DEFAULT_SETTINGS, modules: ReadonlyArray<RegisteredModule> = MODULES): Analysis {
  if (input.candles.length < MIN_BARS) {
    return { bias: 'neutral', biasWhy: [], findings: [], notes: [`Not enough bars to analyse (need ${MIN_BARS}).`] };
  }
  const notes: string[] = [];
  let structure: Finding[] = [];
  try {
    structure = structureFindings(input, settings);
  } catch (error) {
    notes.push(`market structure failed: ${message(error)}`);
  }

  const byId = new Map<string, Finding>();
  for (const module of modules) {
    if (!settings.models[module.model]) continue;
    try {
      for (const finding of module.run(input, settings, structure)) {
        if (!Object.values(finding.levels).every(Number.isFinite)) {
          notes.push(`${module.name}: dropped a finding with a non-finite level (${finding.id}).`);
          continue;
        }
        if (!byId.has(finding.id)) byId.set(finding.id, { ...finding, reason: tidyNumbers(finding.reason), confidenceWhy: tidyNumbers(finding.confidenceWhy) });
      }
    } catch (error) {
      notes.push(`${module.name} failed: ${message(error)}`);
    }
  }
  const findings = [...byId.values()].sort((a, b) => b.endTime - a.endTime || b.startTime - a.startTime || a.id.localeCompare(b.id));
  const tallied = tally(input, settings, structure, findings, notes);
  return { ...tallied, biasWhy: tallied.biasWhy.map(tidyNumbers), findings, notes };
}
