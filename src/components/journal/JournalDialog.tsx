'use client';

import { useState } from 'react';
import type { JournalEntry } from '@/lib/journal';
import { SOURCE_NAMES, SYMBOLS, tickerOf } from '@/lib/market/symbols';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { Row } from '@/components/ui/Fields';

const localInput = (seconds: number | null) =>
  seconds === null ? '' : new Date(seconds * 1000 - new Date(seconds * 1000).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function JournalDialog({ entry, onClose }: { entry: JournalEntry; onClose: () => void }) {
  const [form, setForm] = useState({
    symbol: entry.symbol, side: entry.side, opened: localInput(entry.openedAt), closed: localInput(entry.closedAt),
    entry: String(entry.entry), stop: entry.stop === null ? '' : String(entry.stop),
    target: entry.target === null ? '' : String(entry.target), exit: entry.exit === null ? '' : String(entry.exit),
    size: String(entry.size), setup: entry.setup, notes: entry.notes,
  });
  const [error, setError] = useState('');
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });

  const save = () => {
    const price = (text: string) => (text.trim() === '' ? null : Number(text));
    const seconds = (text: string) => (text ? Math.floor(new Date(text).getTime() / 1000) : null);
    const openedAt = seconds(form.opened);
    const exit = price(form.exit);
    const levels = [Number(form.entry), price(form.stop), price(form.target), exit].filter((v): v is number => v !== null);
    if (openedAt === null) return setError('Enter when the trade was opened.');
    if (form.entry.trim() === '' || levels.some((v) => !(v > 0))) return setError('Prices must be numbers above zero.');
    if (!(Number(form.size) > 0)) return setError('Size must be above zero.');
    const closedAt = exit === null ? null : (seconds(form.closed) ?? Math.floor(Date.now() / 1000));
    if (closedAt !== null && closedAt < openedAt) return setError('The close time is before the open time.');
    useWorkspace.getState().saveJournal({
      ...entry, symbol: form.symbol, side: form.side, openedAt, closedAt, entry: Number(form.entry),
      stop: price(form.stop), target: price(form.target), exit, size: Number(form.size),
      setup: form.setup.trim(), notes: form.notes,
    });
    onClose();
  };

  const input = (key: keyof typeof form, label: string, optional = false) => (
    <Row label={label}>
      <input className="field !h-8 !w-44" inputMode="decimal" aria-label={label} placeholder={optional ? 'Optional' : ''} {...field(key)} />
    </Row>
  );

  return (
    <Dialog title="Journal entry" onClose={onClose} width="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex flex-col gap-1 p-4">
          <Row label="Market">
            <select className="field !h-8 !w-44" aria-label="Market" {...field('symbol')}>
              {!SYMBOLS.some((s) => s.id === form.symbol) && <option value={form.symbol}>{tickerOf(form.symbol)}</option>}
              {SYMBOLS.map((s) => <option key={s.id} value={s.id}>{s.ticker} · {SOURCE_NAMES[s.source]}</option>)}
            </select>
          </Row>
          <Row label="Side">
            <select className="field !h-8 !w-44" aria-label="Side" {...field('side')}>
              <option value="long">Long</option>
              <option value="short">Short</option>
            </select>
          </Row>
          <Row label="Opened"><input type="datetime-local" aria-label="Opened" className="field !h-8 !w-52" {...field('opened')} /></Row>
          {input('entry', 'Entry price')}
          {input('stop', 'Stop loss', true)}
          {input('target', 'Take profit', true)}
          {input('size', 'Size (units)')}
          {input('exit', 'Exit price', true)}
          <Row label="Closed"><input type="datetime-local" aria-label="Closed" className="field !h-8 !w-52" {...field('closed')} /></Row>
          <Row label="Setup"><input className="field !h-8 !w-52" aria-label="Setup" maxLength={80} placeholder="e.g. London FVG" {...field('setup')} /></Row>
          <label className="flex flex-col gap-1">
            <span>Notes</span>
            <textarea className="field !h-24 py-1.5" maxLength={4000} {...field('notes')} />
          </label>
          <p className="text-[11px] text-mute">Leave the exit empty while the trade is open. Results are counted in R, which needs a stop loss.</p>
          {error && <p role="alert" className="text-down">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line p-3">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save</button>
        </footer>
      </form>
    </Dialog>
  );
}
