'use client';

import { PencilRuler } from 'lucide-react';
import { findingLabel } from '@/lib/analysis/drawings';
import type { Finding } from '@/lib/analysis/types';
import { IconButton } from '@/components/ui/IconButton';

const STATE_TONE: Record<Finding['state'], string> = {
  fresh: 'text-accent', tested: 'text-mute', mitigated: 'text-mute', invalidated: 'text-down',
};

const when = (seconds: number) => new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** One finding: what the rule saw, in plain text. Provider and model text is data, never markup. */
export function FindingRow({ finding, onShow, onDraw }: { finding: Finding; onShow: () => void; onDraw: () => void }) {
  const label = findingLabel(finding);
  return (
    <li className="flex min-w-0 items-start gap-1 border-b border-line/60 py-0.5">
      <button type="button" className="min-w-0 flex-1 cursor-pointer px-1 py-0.5 text-left hover:bg-hover" data-tip="Show these bars on the chart" onClick={onShow}>
        <span className="block truncate font-medium">{label}</span>
        <span className="block text-[11px] leading-snug text-mute [overflow-wrap:anywhere]">{finding.reason}</span>
        <span className="block text-[11px] text-mute [overflow-wrap:anywhere]">
          <span className={STATE_TONE[finding.state]}>{finding.state}</span>
          {' · '}{finding.confidence} confidence ({finding.confidenceWhy}) · {when(finding.startTime)}
        </span>
      </button>
      <IconButton label={`Draw ${label} on chart`} onClick={onDraw}><PencilRuler size={13} /></IconButton>
    </li>
  );
}
