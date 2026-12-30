import { clockFromHhmm, durationText } from './format';

describe('time and duration text', () => {
  it('clocks have 12 hours', () => {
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
});
