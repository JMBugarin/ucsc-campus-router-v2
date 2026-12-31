import { occursOn } from '@/features/today/day-plan';
import { isoDate, utcDay } from '@/lib/time/pacific';

import { parseIcs } from './ics';

/** A calendar with one weekly Monday and Wednesday class for each of [events], which says how its event ends and what it skips. */
const calendar = (...events: { until: string; skip?: string[] }[]) =>
  [
    'BEGIN:VCALENDAR',
    ...events.flatMap(({ until, skip = [] }) => [
      'BEGIN:VEVENT',
      'SUMMARY:ABC 5 Lecture',
      'LOCATION:Cowell Acad 113',
      'DTSTART;TZID=America/Los_Angeles:20260928T150000',
      'DTEND;TZID=America/Los_Angeles:20260928T160000',
      `RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=${until}`,
      ...skip.map((d) => `EXDATE;TZID=America/Los_Angeles:${d}T150000`),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].join('\r\n');

const terms = (text: string) => parseIcs(text).meetings.map((m) => [m.endDate, m.skipDates]);

it.each([
  ['CSE 101', '', 'CSE 101'],
  ['CSE13S', '', 'CSE13S'],
  ['Physics Laboratory', 'Laboratory', 'Physics Laboratory'],
  ['Seminar on cities', '', 'Seminar on cities'],
  ['Chess club', 'Event', 'Chess club'],
])('classifies %s from its calendar summary', (name, component, label) => {
  const text = calendar({ until: '20261026' }).replace('ABC 5 Lecture', name);
  expect(parseIcs(text).meetings).toMatchObject([{ component, label }]);
});

describe('calendar events for the same class', () => {
  const short = { until: '20261026' };
  const long = { until: '20261130' };

  it.each([
    [[short, long]],
    [[long, short]],
    [[short, long, short]],
  ])('that end on different days are one class to the later end', (events) => {
    expect(terms(calendar(...events))).toEqual([['2026-11-30', []]]);
  });

  it('skip only the days on which none of them happens', () => {
    const a = { until: '20261026', skip: ['20261005', '20261012'] };
    const b = { until: '20261130', skip: ['20261005', '20261014', '20261109'] };
    for (const events of [[a, b], [b, a]]) expect(terms(calendar(...events))).toEqual([['2026-11-30', ['2026-10-05', '2026-11-09']]]);
  });

  it('meet on every day that any of them does', () => {
    const days = Array.from({ length: 70 }, (_, i) => isoDate(utcDay(2026, 9, 28 + i)));
    const compact = (iso: string) => iso.replaceAll('-', '');
    for (let n = 1; n <= 60; n++) {
      const pick = (k: number) => days[(n * n * k + 7 * k) % days.length]!;
      const events = [1, 2, 3].map((k) => ({ until: compact(pick(k)), skip: [4, 5, 6, 7].map((j) => compact(pick(k * j))) }));
      const apart = events.flatMap((e) => parseIcs(calendar(e)).meetings);
      const together = parseIcs(calendar(...events)).meetings;
      expect(together).toHaveLength(1);
      const on = (iso: string) => utcDay(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8)));
      for (const d of days) expect([n, d, occursOn(together[0]!, on(d), new Set())]).toEqual([n, d, apart.some((m) => occursOn(m, on(d), new Set()))]);
    }
  });
});
