import { isoDate, isoWithOffset, pacific, pacificTime } from './pacific';
import { TZDateTime, utcMs } from './tz-date-time';

describe('Pacific time', () => {
  it('shows an instant on the campus clock with its offset', () => {
    expect(isoWithOffset(pacificTime(Date.UTC(2026, 9, 12, 21, 40)))).toBe('2026-10-12T14:40:00-07:00');
    expect(isoWithOffset(pacificTime(new Date(Date.UTC(2026, 11, 1, 17, 5))))).toBe('2026-12-01T09:05:00-08:00');
  });

  it('crosses the fall-back change on 2026-11-01', () => {
    const before = pacificTime(Date.UTC(2026, 10, 1, 8, 30));
    const after = before.add(60 * 60000);
    expect(isoWithOffset(before)).toBe('2026-11-01T01:30:00-07:00');
    expect(isoWithOffset(after)).toBe('2026-11-01T01:30:00-08:00');
    expect(isoWithOffset(TZDateTime.of(pacific(), 2026, 11, 1, 1, 30))).toBe('2026-11-01T01:30:00-07:00');
    expect(TZDateTime.of(pacific(), 2026, 11, 1, 9).difference(TZDateTime.of(pacific(), 2026, 10, 31, 9))).toBe(25 * 3600000);
  });

  it('crosses the spring-forward change on 2027-03-14', () => {
    const gap = TZDateTime.of(pacific(), 2027, 3, 14, 2, 30);
    expect(isoWithOffset(gap)).toBe('2027-03-14T03:30:00-07:00');
    expect(TZDateTime.of(pacific(), 2027, 3, 14, 9).difference(TZDateTime.of(pacific(), 2027, 3, 13, 9))).toBe(23 * 3600000);
  });

  it('carries times past 24:00 into the next day, as DateTime.utc does', () => {
    expect(isoWithOffset(TZDateTime.of(pacific(), 2026, 10, 12, 24, 30))).toBe('2026-10-13T00:30:00-07:00');
    expect(isoWithOffset(TZDateTime.of(pacific(), 2026, 12, 31, 25, 0))).toBe('2027-01-01T01:00:00-08:00');
    expect(isoWithOffset(TZDateTime.of(pacific(), 2026, 10, 31, 23, 90))).toBe('2026-11-01T00:30:00-07:00');
    expect(new Date(utcMs(2026, 2, 30)).toISOString()).toBe('2026-03-02T00:00:00.000Z');
  });

  it('keeps years below 100 as they are', () => {
    expect(new Date(utcMs(99, 1, 1)).getUTCFullYear()).toBe(99);
    expect(isoDate({ year: 5, month: 1, day: 2 })).toBe('0005-01-02');
  });
});
