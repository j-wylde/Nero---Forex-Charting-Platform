import type { MarketSymbol } from './symbols';

/**
 * Price distance of one pip for forex pairs, quoted with one extra fractional
 * digit (1.08345, 151.237). Other markets are measured in price units: 0.
 */
export function pipSize(market: Pick<MarketSymbol, 'category' | 'precision'>): number {
  return market.category === 'forex' ? 10 ** -(market.precision - 1) : 0;
}
