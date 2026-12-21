import { SOURCE_NAMES } from '@/lib/market/symbols';
import type { ProviderId } from '@/lib/market/types';

/** A colour per broker, so the same pair at two brokers is told apart at a glance. */
export const BROKER_DOT: Record<ProviderId, string> = {
  binance: 'bg-amber-500',
  deriv: 'bg-rose-500',
  capital: 'bg-sky-500',
  tickstream: 'bg-violet-500',
  mt: 'bg-teal-500',
  biquote: 'bg-lime-500',
  fastforex: 'bg-orange-500',
};

export const BROKER_TEXT: Record<ProviderId, string> = {
  binance: 'text-amber-500',
  deriv: 'text-rose-500',
  capital: 'text-sky-500',
  tickstream: 'text-violet-500',
  mt: 'text-teal-500',
  biquote: 'text-lime-500',
  fastforex: 'text-orange-500',
};

export function BrokerBadge({ source }: { source: ProviderId }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-line px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-ink">
      <span aria-hidden className={`size-1.5 rounded-full ${BROKER_DOT[source]}`} />
      {SOURCE_NAMES[source]}
    </span>
  );
}
