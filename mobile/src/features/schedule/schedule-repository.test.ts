import { MapPrefs } from '@/lib/storage/prefs';
import { meeting, mondayNoon, testCampus, testTerms } from '@/test/helpers';

import { meetsBetween, onlyIn, schedulesOf } from './quarter';
import { ScheduleController } from './schedule-controller';
import { LocalScheduleRepository } from './schedule-repository';

const weekly = (start: string) =>
  ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Chess club', `DTSTART:${start}T100000`, `DTEND:${start}T110000`, 'RRULE:FREQ=WEEKLY;BYDAY=MO', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const [fall, winter] = ['Fall 2026', 'Winter 2027'].map((name) => testTerms.find((t) => t.name === name)!);

it.each([
  ['in the chosen term', '20261005', fall, '2026-12-04'],
  ['before the chosen term', '20261005', winter, '2027-03-12'],
  ['after the chosen term', '20270104', fall, '2027-03-12'],
  ['in the break after it', '20261214', fall, '2027-03-12'],
  ['after the present term', '20270104', undefined, '2027-03-12'],
])('a weekly event without an end that starts %s stops with a term that it reaches', async (_, start, term, end) => {
  const repo = new LocalScheduleRepository(new MapPrefs(), async () => testCampus, async () => testTerms, () => mondayNoon);
  expect((await repo.importCalendar(weekly(start), term)).meetings).toMatchObject([{ endDate: end }]);
});

it('a weekly event after the last published term goes on for some weeks', async () => {
  const repo = new LocalScheduleRepository(new MapPrefs(), async () => testCampus, async () => [fall!], () => mondayNoon);
  const [club] = (await repo.importCalendar(weekly('20270104'), fall)).meetings;
  expect(club!.endDate > '2027-02-01').toBe(true);
});

it('keeps both January club meetings after importing a calendar and removing Fall', async () => {
  const repo = new LocalScheduleRepository(new MapPrefs(), async () => testCampus, async () => testTerms, () => mondayNoon);
  const january = meeting({ course: 'CSE 101' }).copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
  await repo.save([meeting(), january]);
  const schedule = new ScheduleController(repo);
  const parsed = await repo.importCalendar(weekly('20261207').replace('BYDAY=MO', 'BYDAY=MO;COUNT=6'), fall);
  await schedule.addChecked(parsed.meetings, parsed.notes);
  const cards = schedulesOf(await schedule.meetings(), '2026-12-07');
  await schedule.removeAll(onlyIn(cards.find((q) => q.name === 'Fall 2026')!, cards));
  await schedule.reload();
  const saved = await schedule.meetings();
  expect(saved).toEqual([january, expect.objectContaining({ course: 'Chess club', isEvent: true })]);
  for (const day of ['2027-01-04', '2027-01-11']) expect(meetsBetween(saved[1]!, day, day)).toBe(true);
});
