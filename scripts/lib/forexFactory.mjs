// Reads one day of Forex Factory's calendar page into calendar events. No dependencies, so the
// import script and the tests can both load it. Written from the page's published markup
// (rows `calendar__row`, cells `calendar__time`, `__currency`, `__impact`, `__event-title`,
// `__actual`, `__forecast`, `__previous`); if the site changes its markup, fix it here.

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'", '&#39;': "'", '&nbsp;': ' ' };
const clean = (html) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&(?:amp|lt|gt|quot|#0?39|nbsp);/g, (m) => ENTITIES[m] ?? m).replace(/\s+/g, ' ').trim();

/** Inner HTML of the first cell whose class list contains `name`. */
function cell(row, name) {
  const re = new RegExp(`<td[^>]*class="[^"]*${name}[^"]*"[^>]*>([\\s\\S]*?)</td>`, 'i');
  return re.exec(row)?.[1] ?? '';
}

function impactOf(html) {
  const m = /icon--ff-impact-(red|ora|yel|gra)/i.exec(html);
  return { red: 'high', ora: 'medium', yel: 'low', gra: 'holiday' }[m?.[1]?.toLowerCase()] ?? 'holiday';
}

/** "8:30am" -> minutes after midnight; null for "All Day", "Tentative", "Day 2" and the like. */
export function clockMinutes(text) {
  const m = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]) % 12 + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  return hour * 60 + Number(m[2]);
}

/**
 * @param html     the page of one day
 * @param day      "YYYY-MM-DD", the day the page was asked for
 * @param offset   minutes the page's clock is ahead of UTC (the time zone the site displayed in)
 */
export function parseForexFactoryDay(html, day, offset = 0) {
  const [y, mo, d] = day.split('-').map(Number);
  const rows = html.match(/<tr[^>]*class="[^"]*calendar__row[^"]*"[\s\S]*?<\/tr>/gi) ?? [];
  const events = [];
  let minutes = 0;
  for (const row of rows) {
    const title = clean(cell(row, 'calendar__event'));
    const currency = clean(cell(row, 'calendar__currency'));
    if (!title || !currency) continue;
    const stated = clean(cell(row, 'calendar__time'));
    const parsed = clockMinutes(stated);
    // Events at the same time as the one above leave the time cell empty.
    if (parsed !== null) minutes = parsed;
    else if (stated && !/^$/.test(stated)) minutes = 0;
    const time = Date.UTC(y, mo - 1, d, 0, minutes) - offset * 60_000;
    events.push({
      id: `${time}|${currency}|${title}`.slice(0, 400),
      time,
      currency: currency.slice(0, 8),
      title: title.slice(0, 160),
      impact: impactOf(cell(row, 'calendar__impact')),
      actual: clean(cell(row, 'calendar__actual')).slice(0, 24),
      forecast: clean(cell(row, 'calendar__forecast')).slice(0, 24),
      previous: clean(cell(row, 'calendar__previous')).slice(0, 24),
    });
  }
  return events;
}

/** The page is a bot check or a block, not a calendar. */
export const isChallenge = (html) => /just a moment|cf-challenge|attention required|enable javascript and cookies/i.test(html) && !/calendar__row/.test(html);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "2026-03-02" -> "mar2.2026", the form the site's ?day= takes. */
export const dayParam = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return `${MONTHS[m - 1]}${d}.${y}`;
};

/** Every "YYYY-MM-DD" from `from` to `to`, inclusive. */
export function daysBetween(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
