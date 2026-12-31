import { meeting, testTerms } from '@/test/helpers';

import { currentSchedule, quarterAfter, quarterOf, quartersOf, quarterToAdd, schedulesOf, termOf } from './quarter';
import { eventType } from './meeting';

const running = (startDate: string, endDate: string, course = 'XYZ 10') => meeting({ course }).copyWith({ startDate, endDate });
const fall = running('2026-09-24', '2026-12-04');
const winter = running('2027-01-04', '2027-03-12');
const names = (startDate: string, endDate: string, today = '2026-10-12') => quartersOf(running(startDate, endDate), today).map((q) => q.name);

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

it('puts a class in the quarter it runs in, and an event that goes on in each', () => {
  expect(names('2026-09-10', '2026-12-10')).toEqual(['Fall 2026']);
  expect(names('2026-12-30', '2027-01-03')).toEqual(['Winter 2027']);
  expect(names('2026-10-30', '2026-10-30')).toEqual(['Fall 2026']);
  expect(names('2026-10-01', '2027-05-01')).toEqual(['Fall 2026', 'Winter 2027', 'Spring 2027']);
});

it('keeps an event without a near end to a few quarters and the present one', () => {
  const all = names('2000-01-01', '2100-01-01');
  expect(all).toHaveLength(9);
  expect(all.at(-1)).toBe('Fall 2026');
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

it('suggests the first quarter without classes', () => {
  const next = (today: string, of = [fall]) => quarterToAdd(schedulesOf(of, today), testTerms, today).name;
  expect(next('2026-10-12', [])).toBe('Fall 2026');
  expect(next('2026-10-12')).toBe('Winter 2027');
  expect(next('2026-12-30', [])).toBe('Winter 2027');
  expect(next('2026-10-12', [fall.copyWith({ component: eventType })])).toBe('Fall 2026');
  expect(next('2026-12-30', [fall, winter])).toBe('Spring 2027');
});
