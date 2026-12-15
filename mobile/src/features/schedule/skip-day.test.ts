import { isoDate, utcDay } from '@/lib/time/pacific';
import { meeting } from '@/test/helpers';

import { Meeting } from './meeting';

describe('a class that skips days', () => {
  const base = meeting();

  it('skipping adds the date, in order, once', () => {
    const once = base.skipping('2026-10-21', '2026-10-12')!;
    const more = once.skipping('2026-10-14', '2026-10-12')!.skipping('2026-10-21', '2026-10-12')!;
    expect(more.skipDates).toEqual(['2026-10-14', '2026-10-21']);
    expect(more.toJson().skip_dates).toEqual(['2026-10-14', '2026-10-21']);
    expect(Meeting.fromJson(more.toJson()).skipDates).toEqual(more.skipDates);
    expect(base.skipDates).toEqual([]);
    expect('skip_dates' in base.toJson()).toBe(false);
  });

  it('dates already past are forgotten, so the list stays short', () => {
    const m = base.skipping('2026-10-05', '2026-10-05')!.skipping('2026-10-21', '2026-10-12')!;
    expect(m.skipDates).toEqual(['2026-10-21']);
  });

  it('there is a limit of sixty, and the sixty-first is refused', () => {
    let m = base;
    for (let i = 0; i < Meeting.maxSkipDates; i++) m = m.skipping(isoDate(utcDay(2027, 1, 1 + i)), '2026-10-12')!;
    expect(m.skipDates).toHaveLength(60);
    expect(m.skipping('2027-06-01', '2026-10-12')).toBeNull();
    expect(m.skipping('2027-01-01', '2026-10-12')!.skipDates).toHaveLength(60);
  });

  it('a day can be given back', () => {
    const m = base.skipping('2026-10-14', '2026-10-12')!.skipping('2026-10-21', '2026-10-12')!;
    expect(m.meetingOn('2026-10-14').skipDates).toEqual(['2026-10-21']);
    expect(m.skips('2026-10-21')).toBe(true);
    expect(m.meetingOn('2026-10-21').skips('2026-10-21')).toBe(false);
  });
});
