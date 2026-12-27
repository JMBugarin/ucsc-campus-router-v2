import { isoDate, isoWithOffset, pacific, pacificTime } from './pacific';
import { TZDateTime, utcMs } from './tz-date-time';
import { getLocation } from './zone';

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

  it('keeps changing the clocks after 2037, where the zone data ends', () => {
    const nthSunday = (year: number, month: number, n: number) => 1 + ((7 - new Date(utcMs(year, month, 1)).getUTCDay()) % 7) + 7 * (n - 1);
    for (let year = 2030; year <= 2110; year++) {
      const forward = utcMs(year, 3, nthSunday(year, 3, 2), 10);
      const back = utcMs(year, 11, nthSunday(year, 11, 1), 9);
      const hours = [utcMs(year, 1, 1), forward - 1, forward, back - 1, back, utcMs(year, 12, 31)].map((ms) => pacificTime(ms).timeZoneOffset / 3600000);
      expect([year, hours]).toEqual([year, [-8, -8, -7, -7, -8, -8]]);
    }
    expect(isoWithOffset(TZDateTime.of(pacific(), 2040, 2, 29, 9))).toBe('2040-02-29T09:00:00-08:00');
    expect(isoWithOffset(TZDateTime.of(pacific(), 2040, 7, 2, 9))).toBe('2040-07-02T09:00:00-07:00');
  });

  it('knows which other zones change after 2037', () => {
    const offsets = (zone: string) => [utcMs(2040, 7, 1), utcMs(2050, 1, 1)].map((ms) => getLocation(zone).timeZone(ms).offset / 60000);
    expect(['America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Etc/UTC'].map(offsets)).toEqual([
      [-240, -300], [60, 0], [600, 660], [330, 330], [840, 840], [0, 0],
    ]);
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
