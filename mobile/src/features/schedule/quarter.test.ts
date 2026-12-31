import { meeting, testTerms } from '@/test/helpers';

import { eventType } from './meeting';
import { currentSchedule, onlyIn, presentMeetings, quarterAfter, quarterOf, quartersOf, quarterToAdd, schedulesOf, termOf } from './quarter';

const running = (startDate: string, endDate: string, course = 'XYZ 10') => meeting({ course }).copyWith({ startDate, endDate });
const fall = running('2026-09-24', '2026-12-04');
const winter = running('2027-01-04', '2027-03-12');
const club = (startDate: string, endDate: string, days: readonly number[] = [0]) => running(startDate, endDate, 'Club').copyWith({ component: eventType, days });
const names = (startDate: string, endDate: string) => quartersOf(running(startDate, endDate), []).map((q) => q.name);
const cardsOf = (schedules: ReturnType<typeof schedulesOf>, course: string) =>
  schedules.filter((q) => q.meetings.some((m) => m.course === course)).map((q) => q.name);

it.each([
  ['2026-01-01', 'Winter 2026'], ['2026-03-21', 'Winter 2026'], ['2026-03-22', 'Spring 2026'], ['2026-06-15', 'Spring 2026'],
  ['2026-06-16', 'Summer 2026'], ['2026-09-14', 'Summer 2026'], ['2026-09-15', 'Fall 2026'], ['2026-12-31', 'Fall 2026'],
])('%s is in %s', (day, name) => expect(quarterOf(day).name).toBe(name));

it('each quarter leads to the next, over the end of a year too', () => {
  let q = quarterOf('2026-09-24');
  const seen = [q.name];
  while (seen.length < 5) seen.push((q = quarterAfter(q)).name);
  expect(seen).toEqual(['Fall 2026', 'Winter 2027', 'Spring 2027', 'Summer 2027', 'Fall 2027']);
});

it('knows the dates of each published term, and none of another quarter', () => {
  for (const term of testTerms) {
    expect(quarterOf(term.start).name).toBe(term.name);
    expect(names(term.start, term.end)).toEqual([term.name]);
    expect(termOf(quarterOf(term.start), testTerms)).toBe(term);
  }
  expect(termOf(quarterOf('2027-07-01'), testTerms)).toBeNull();
});

it('puts a class in the quarter it runs in, and one that goes on in each', () => {
  expect(names('2026-09-10', '2026-12-10')).toEqual(['Fall 2026']);
  expect(names('2026-12-30', '2027-01-03')).toEqual(['Winter 2027']);
  expect(names('2026-10-30', '2026-10-30')).toEqual(['Fall 2026']);
  expect(names('2026-10-01', '2027-05-01')).toEqual(['Fall 2026', 'Winter 2027', 'Spring 2027']);
});

it('puts an event in each quarter in which it meets, be it for one day', () => {
  const of = (m: ReturnType<typeof club>) => quartersOf(m, []).map((q) => q.name);
  expect(of(club('2026-12-07', '2027-01-11'))).toEqual(['Fall 2026', 'Winter 2027']);
  // The last Monday is December 28.
  expect(of(club('2026-12-07', '2027-01-03'))).toEqual(['Fall 2026']);
  expect(of(club('2026-12-07', '2027-01-04').copyWith({ skipDates: ['2027-01-04'] }))).toEqual(['Fall 2026']);
  expect(of(club('2026-12-30', '2026-12-30', []))).toEqual(['Fall 2026']);
  // One that never meets keeps a card, or nobody could delete it.
  expect(of(club('2026-12-29', '2027-01-02'))).toEqual(['Fall 2026']);
});

it('keeps an event without a near end to a few quarters, the present one and those with classes', () => {
  const all = cardsOf(schedulesOf([club('2000-01-01', '2100-01-01'), winter], '2026-10-12'), 'Club');
  expect(all).toHaveLength(10);
  expect(all.slice(0, 2)).toEqual(['Winter 2027', 'Fall 2026']);
  expect(cardsOf(schedulesOf([club('2024-01-01', '2027-01-31')], '2027-01-04'), 'Club')[0]).toBe('Winter 2027');
  expect(cardsOf(schedulesOf([club('2024-01-01', '2026-12-31')], '2027-01-04'), 'Club')).not.toContain('Winter 2027');
});

it('removes with a quarter only what meets in no other one', () => {
  const gone = (name: string, all: Parameters<typeof schedulesOf>[0], today = '2027-01-04') => {
    const schedules = schedulesOf(all, today);
    return onlyIn(schedules.find((q) => q.name === name)!, schedules);
  };
  const over = club('2026-12-07', '2027-01-11');
  expect(gone('Fall 2026', [over.copyWith({ component: '' })])).toEqual([]);
  const done = club('2026-10-05', '2026-11-30');
  expect(gone('Fall 2026', [fall, over, done, winter])).toEqual([fall, done]);
  expect(gone('Winter 2027', [fall, over, winter])).toEqual([winter]);
  // Its later cards are not shown, but it still meets then.
  const long = club('2000-01-01', '2100-01-01');
  expect(gone('Winter 2000', [long])).toEqual([]);
  expect(gone('Fall 2026', [running('2026-09-24', '2027-01-05')])).toHaveLength(1);
});

it('shows the present quarter until its classes are over, then the next one that was added', () => {
  const both = schedulesOf([fall, winter], '2026-10-12');
  expect(both.map((q) => q.name)).toEqual(['Winter 2027', 'Fall 2026']);
  const current = (today: string, of = [fall, winter]) => currentSchedule(schedulesOf(of, today), today)?.name;
  expect(current('2026-10-12')).toBe('Fall 2026');
  expect(current('2026-12-04')).toBe('Fall 2026');
  expect(current('2026-12-05')).toBe('Winter 2027');
  expect(current('2026-12-30', [fall])).toBe('Fall 2026');
  expect(current('2026-12-30', [])).toBeUndefined();
});

it('an event does not hold the present quarter back when only classes of the next one are ahead', () => {
  const weekly = club('2026-10-01', '2027-03-12');
  const dinner = club('2026-12-21', '2026-12-21', []).copyWith({ course: 'Dinner' });
  const show = (of: Parameters<typeof schedulesOf>[0], today = '2026-12-20') => {
    const schedules = schedulesOf(of, today);
    return [currentSchedule(schedules, today)?.name, presentMeetings(schedules, today).map((m) => m.course)];
  };
  expect(show([fall, weekly, winter.copyWith({ course: 'CSE 101' })])).toEqual(['Winter 2027', ['Club', 'CSE 101']]);
  expect(show([fall, dinner, winter])).toEqual(['Winter 2027', ['Dinner', 'XYZ 10']]);
  expect(show([fall, dinner, winter], '2026-12-22')).toEqual(['Winter 2027', ['XYZ 10']]);
  expect(show([fall, dinner, winter], '2026-10-12')[0]).toBe('Fall 2026');
  expect(show([dinner])).toEqual(['Fall 2026', ['Dinner']]);
});

it('suggests the first quarter without classes', () => {
  const next = (today: string, of = [fall]) => quarterToAdd(schedulesOf(of, today), testTerms, today).name;
  expect(next('2026-10-12', [])).toBe('Fall 2026');
  expect(next('2026-10-12')).toBe('Winter 2027');
  expect(next('2026-12-30', [])).toBe('Winter 2027');
  expect(next('2026-10-12', [fall.copyWith({ component: eventType })])).toBe('Fall 2026');
  expect(next('2026-12-30', [fall, winter])).toBe('Spring 2027');
});

it('shows the January dinner when the only Fall event next meets in Winter', () => {
  const today = '2026-12-30';
  const weekly = club('2026-12-28', '2027-01-31').copyWith({ location: '' });
  const dinner = club('2027-01-01', '2027-01-01', []).copyWith({ course: 'Dinner', location: 'Kresge Acad 3201' });
  const schedules = schedulesOf([weekly, dinner], today);
  expect(currentSchedule(schedules, today)?.name).toBe('Winter 2027');
  expect(presentMeetings(schedules, today)).toContain(dinner);
});
