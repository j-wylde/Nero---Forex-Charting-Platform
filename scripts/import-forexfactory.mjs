// Fills the calendar archive (.data/calendar-archive.json) with past days from Forex Factory,
// so Bar replay can show a day's news. Run it yourself, on your own machine:
//
//   node scripts/import-forexfactory.mjs --from 2026-03-01 --to 2026-03-31
//   node scripts/import-forexfactory.mjs --file saved-page.html --day 2026-03-02   (a page you saved from your browser)
//
// Options: --utc-offset <minutes the page's clock is ahead of UTC, default 0>  --delay <seconds between pages, default 8>
//
// Forex Factory's terms restrict automated use. This is for your own, personal use: it asks for one page at
// a time, slowly, says what it is, and STOPS at the first block, bot check or rate limit. It does not try to
// get around any of them. Do not redistribute what it saves.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { daysBetween, dayParam, isChallenge, parseForexFactoryDay } from './lib/forexFactory.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const file = process.env.CALENDAR_ARCHIVE_FILE || path.join(process.cwd(), '.data', 'calendar-archive.json');
const offset = Number(args['utc-offset'] ?? 0);
const delay = Math.max(5, Number(args.delay ?? 8));

async function load() {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8'));
    return { events: raw.events ?? [], days: raw.days ?? [] };
  } catch {
    return { events: [], days: [] };
  }
}

async function save(archive, events, day) {
  const byId = new Map(archive.events.map((e) => [e.id, e]));
  // The page has actual results; keep them when the weekly feed later repeats the event without them.
  for (const e of events) byId.set(e.id, { ...byId.get(e.id), ...e });
  archive.events = [...byId.values()].sort((a, b) => a.time - b.time);
  archive.days = [...new Set([...archive.days, day])].sort();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(archive));
  await rename(`${file}.tmp`, file);
}

const archive = await load();

if (args.file) {
  if (!args.day) throw new Error('--file needs --day YYYY-MM-DD');
  const events = parseForexFactoryDay(await readFile(args.file, 'utf8'), args.day, offset);
  if (!events.length) throw new Error('No calendar rows found in that file. The markup may have changed.');
  await save(archive, events, args.day);
  console.log(`${args.day}: saved ${events.length} events from ${args.file}`);
  process.exit(0);
}

if (!args.from || !args.to) throw new Error('Give --from and --to (YYYY-MM-DD), or --file and --day.');
for (const day of daysBetween(args.from, args.to)) {
  if (archive.days.includes(day)) { console.log(`${day}: already saved`); continue; }
  const response = await fetch(`https://www.forexfactory.com/calendar?day=${dayParam(day)}`, {
    headers: { 'User-Agent': 'ChartingPips personal calendar import', Accept: 'text/html', Cookie: 'fftimezone=Etc/UTC' },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response) { console.error(`${day}: no answer. Stopping.`); process.exit(1); }
  const html = await response.text();
  if (!response.ok || isChallenge(html)) {
    console.error(`${day}: blocked (HTTP ${response.status}). Stopping, not trying to get around it. Save the page from your browser and use --file instead.`);
    process.exit(1);
  }
  const events = parseForexFactoryDay(html, day, offset);
  if (!events.length) { console.error(`${day}: the page had no calendar rows. The markup may have changed. Stopping.`); process.exit(1); }
  await save(archive, events, day);
  console.log(`${day}: saved ${events.length} events`);
  await new Promise((r) => setTimeout(r, (delay + Math.random() * 4) * 1000));
}
