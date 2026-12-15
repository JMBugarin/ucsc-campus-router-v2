import { clockFromHhmm, clockFromIso, durationText, weekdayFromIso } from './format';

describe('time and duration text', () => {
  it('clocks are read from the ISO text, not converted', () => {
    expect(clockFromIso('2026-10-12T14:40:00-07:00')).toBe('2:40 PM');
    expect(clockFromIso('2026-10-12T00:05:00-07:00')).toBe('12:05 AM');
    expect(clockFromIso('2026-10-12T12:00:00-07:00')).toBe('12:00 PM');
    expect(clockFromIso('2026-12-01T09:05:00-08:00')).toBe('9:05 AM');
    expect(clockFromIso('not a time')).toBe('not a time');
    expect(clockFromHhmm('08:00')).toBe('8:00 AM');
    expect(clockFromHhmm('16:00')).toBe('4:00 PM');
  });

  it('durations', () => {
    expect(durationText(0.2)).toBe('less than a minute');
    expect(durationText(5)).toBe('5 min');
    expect(durationText(59.6)).toBe('1 h');
    expect(durationText(60)).toBe('1 h');
    expect(durationText(95)).toBe('1 h 35 min');
  });

  it('weekday of an ISO time', () => {
    expect(weekdayFromIso('2026-10-12T14:40:00-07:00')).toBe('Mon');
    expect(weekdayFromIso('2026-10-14T08:00:00-07:00')).toBe('Wed');
    expect(weekdayFromIso('nonsense')).toBe('');
  });
});
