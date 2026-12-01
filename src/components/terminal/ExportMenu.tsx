'use client';

import { Camera } from 'lucide-react';
import { CATEGORY_LABELS, findSymbol, SOURCE_NAMES } from '@/lib/market/symbols';
import { timeframeLabel } from '@/lib/market/timeframes';
import { download, toCsv } from '@/lib/export';
import { activePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem } from '@/components/ui/Menu';

function snapshot() {
  const { controller, feed } = activePane();
  const { symbol, timeframe } = useWorkspace.getState().chart;
  if (!controller || !feed.source) return null;
  const market = findSymbol(symbol)!;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const title = `${market.ticker} ${timeframeLabel(timeframe)} · ${market.name} (${CATEGORY_LABELS[market.category]}) · ${SOURCE_NAMES[market.source]} ${feed.sourceSymbol} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  return { controller, title, name: `${market.ticker}_${market.source}_${timeframe}_${stamp}` };
}

export async function exportImage(kind: 'png' | 'jpeg' | 'clipboard') {
  const { notify } = useWorkspace.getState();
  const shot = snapshot();
  if (!shot) return notify('Wait for chart data before exporting.');
  const type = kind === 'jpeg' ? 'image/jpeg' : 'image/png';
  const blob = new Promise<Blob>((resolve, reject) =>
    shot.controller.screenshot(shot.title).toBlob((b) => (b ? resolve(b) : reject(new Error('render failed'))), type, 0.94),
  );
  try {
    if (kind === 'clipboard') {
      // Passing the promise keeps Safari's user-gesture requirement satisfied.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      notify('Chart image copied');
    } else download(await blob, `${shot.name}.${kind === 'jpeg' ? 'jpg' : 'png'}`);
  } catch {
    notify(kind === 'clipboard' ? 'The browser blocked clipboard access.' : 'Could not create the image.');
  }
}

function exportCsv() {
  const shot = snapshot();
  if (!shot) return useWorkspace.getState().notify('Wait for chart data before exporting.');
  const { header, rows } = shot.controller.exportRows();
  download(new Blob([toCsv(header, rows)], { type: 'text/csv' }), `${shot.name}.csv`);
}

export function ExportMenu() {
  return (
    <Menu trigger={(open, toggle) => <IconButton label="Export" active={open} onClick={toggle}><Camera size={22} strokeWidth={1.5} /></IconButton>}>
      {(close) => (
        <>
          <MenuItem onClick={() => { void exportImage('png'); close(); }}>Download PNG</MenuItem>
          <MenuItem onClick={() => { void exportImage('jpeg'); close(); }}>Download JPEG</MenuItem>
          <MenuItem onClick={() => { void exportImage('clipboard'); close(); }}>Copy image</MenuItem>
          <MenuItem onClick={() => { exportCsv(); close(); }} hint="loaded bars">Download CSV</MenuItem>
          <p className="border-t border-line px-3 pt-2 pb-1 text-[11px] text-mute">Check your data provider’s terms before sharing exports.</p>
        </>
      )}
    </Menu>
  );
}
