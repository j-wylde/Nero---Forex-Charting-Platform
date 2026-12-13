import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module shared with the import script
import { clockMinutes, dayParam, daysBetween, isChallenge, parseForexFactoryDay } from '../scripts/lib/forexFactory.mjs';

/** Hand-written to follow the page's markup as described; it is NOT a saved real page. */
const row = (time: string, cur: string, impact: string, title: string, actual: string, forecast: string, previous: string) => `
<tr class="calendar__row calendar_row" data-event-id="1">
 <td class="calendar__cell calendar__time"><div>${time}</div></td>
 <td class="calendar__cell calendar__currency"><span>${cur}</span></td>
 <td class="calendar__cell calendar__impact"><div><span title="x" class="icon icon--ff-impact-${impact}"></span></div></td>
 <td class="calendar__cell calendar__event"><div><span class="calendar__event-title">${title}</span></div></td>
 <td class="calendar__cell calendar__actual"><span>${actual}</span></td>
 <td class="calendar__cell calendar__forecast"><span>${forecast}</span></td>
 <td class="calendar__cell calendar__previous"><span>${previous}</span></td>
</tr>`;
const page = `<table>${row('8:30am', 'USD', 'red', 'Non-Farm Employment Change', '151K', '160K', '143K')}${row('', 'USD', 'ora', 'Unemployment Rate &amp; more', '4.1%', '4.0%', '4.0%')}${row('1:00pm', 'EUR', 'gra', 'Bank Holiday', '', '', '')}</table>`;

describe('Forex Factory day parser', () => {
  const events = parseForexFactoryDay(page, '2026-03-06', 0);
  it('reads each row', () => {
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ currency: 'USD', title: 'Non-Farm Employment Change', impact: 'high', actual: '151K', forecast: '160K', previous: '143K', time: Date.UTC(2026, 2, 6, 8, 30) });
    expect(events[2]).toMatchObject({ impact: 'holiday', time: Date.UTC(2026, 2, 6, 13, 0) });
  });
  it('gives an event with an empty time cell the time of the one above, and decodes entities', () => {
    expect(events[1].time).toBe(events[0].time);
    expect(events[1].title).toBe('Unemployment Rate & more');
  });
  it('converts the page clock to UTC', () => {
    expect(parseForexFactoryDay(page, '2026-03-06', 60)[0].time).toBe(Date.UTC(2026, 2, 6, 7, 30));
  });
  it('helpers', () => {
    expect(clockMinutes('12:05am')).toBe(5);
    expect(clockMinutes('12:00pm')).toBe(720);
    expect(clockMinutes('All Day')).toBeNull();
    expect(dayParam('2026-03-02')).toBe('mar2.2026');
    expect(daysBetween('2026-02-27', '2026-03-02')).toHaveLength(4);
    expect(isChallenge('<title>Just a moment...</title>')).toBe(true);
    expect(isChallenge(page)).toBe(false);
    expect(parseForexFactoryDay('<html>nothing</html>', '2026-03-06')).toEqual([]);
  });
});
