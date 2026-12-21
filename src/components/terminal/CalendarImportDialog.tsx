'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { importCalendarCsv, type CalendarImportResult } from '@/lib/feed/api';
import { Dialog } from '@/components/ui/Dialog';

const ZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Europe/Moscow', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Tehran', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];

const SOURCE_TEXT = { given: 'the zone you chose', detected: 'found from the file', assumed: 'assumed, because the file could not settle it' } as const;

/** Loads a calendar CSV (for example the Forex Factory news dump from Kaggle) as the history replay reads. */
export function CalendarImportDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [zone, setZone] = useState('');
  const [state, setState] = useState<{ busy: boolean; error: string; result: CalendarImportResult | null }>({ busy: false, error: '', result: null });

  const run = async () => {
    if (!file) return;
    setState({ busy: true, error: '', result: null });
    try {
      const result = await importCalendarCsv(file, zone);
      // Every replay day is fetched again from the new history.
      await client.invalidateQueries({ queryKey: ['calendar'] });
      setState({ busy: false, error: '', result });
    } catch (error) {
      setState({ busy: false, error: error instanceof Error ? error.message : 'Import failed', result: null });
    }
  };

  const { busy, error, result } = state;
  return (
    <Dialog title="Import calendar history" onClose={onClose}>
      <div className="space-y-3 p-4 text-[13px]">
        <p className="text-mute">
          Choose a calendar CSV with date, time, currency, impact, event, actual, forecast and previous columns. It is saved on this
          computer and used by the replay calendar for any day it covers.
        </p>
        <label className="block space-y-1">
          <span>CSV file</span>
          <input type="file" accept=".csv,text/csv" data-autofocus className="field !h-auto w-full py-1.5" disabled={busy}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setState({ busy: false, error: '', result: null }); }} />
        </label>
        <label className="block space-y-1">
          <span>Time zone of the times in the file</span>
          <select className="field w-full" value={zone} disabled={busy} onChange={(e) => setZone(e.target.value)}>
            <option value="">Find it from the file (recommended)</option>
            {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </label>
        {busy && <p role="status" className="text-mute">Reading and saving {file?.name}. A file of many years can take a minute.</p>}
        {error && <p role="alert" className="text-down">{error}.</p>}
        {result && (
          <div role="status" className="space-y-1 rounded border border-line p-2">
            <p><b>{result.events.toLocaleString()}</b> events saved, {result.from} to {result.to}.</p>
            <p>Clock times read as <b>{result.zone}</b> ({SOURCE_TEXT[result.zoneSource]}{result.zoneNote ? `: ${result.zoneNote}` : ''}).</p>
            {result.zoneSource === 'assumed' && <p className="text-down">Check one known release (Non-Farm Payrolls is 13:30 UTC in winter) and import again with the right zone if it is off.</p>}
            {result.skipped > 0 && <p className="text-mute">{result.skipped.toLocaleString()} rows skipped because they were not complete events.</p>}
            {result.withoutClock > 0 && <p className="text-mute">{result.withoutClock.toLocaleString()} events had no clock time (all-day or tentative) and sit at the start of their day.</p>}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>{result ? 'Done' : 'Cancel'}</button>
          <button type="button" className="btn btn-primary" disabled={!file || busy} onClick={() => void run()}>{busy ? 'Importing…' : 'Import'}</button>
        </div>
      </div>
    </Dialog>
  );
}
