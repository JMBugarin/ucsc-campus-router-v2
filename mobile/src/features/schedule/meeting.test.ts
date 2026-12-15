import { Meeting } from './meeting';

describe('Meeting', () => {
  const raw = {
    course: 'XYZ 10',
    title: 'Sample Calculus',
    section: '01',
    component: 'Lecture',
    class_nbr: '',
    days: [0, 2, 4],
    start: '14:40',
    end: '15:45',
    location: 'Kresge Acad 3201',
    start_date: '2026-09-24',
    end_date: '2026-12-04',
  };

  it('round-trips through JSON', () => {
    const meeting = Meeting.fromJson(raw);
    expect(meeting.toJson()).toEqual(raw);
    expect(Meeting.fromJson(meeting.toJson()).toJson()).toEqual(raw);
    expect(JSON.stringify(meeting.toJson())).toBe(JSON.stringify(raw));
  });

  it('skip dates are kept only when there are some', () => {
    expect('skip_dates' in Meeting.fromJson(raw).toJson()).toBe(false);
    const skipping = Meeting.fromJson({ ...raw, skip_dates: ['2026-11-09'] });
    expect(skipping.toJson().skip_dates).toEqual(['2026-11-09']);
  });

  it('labels', () => {
    const meeting = Meeting.fromJson(raw);
    expect(meeting.label).toBe('XYZ 10 Lecture');
    expect(meeting.whenLabel).toBe('MoWeFr');
    expect(meeting.timeLabel).toBe('2:40 PM–3:45 PM');
    const oneOff = Meeting.fromJson({ ...raw, days: [], start_date: '2026-10-12', end_date: '2026-10-12' });
    expect(oneOff.whenLabel).toBe('2026-10-12');
  });

  it('the same class is recognised, a different one is not', () => {
    const a = Meeting.fromJson(raw);
    expect(a.sameClassAs(Meeting.fromJson(raw))).toBe(true);
    expect(a.sameClassAs(Meeting.fromJson({ ...raw, start: '14:50' }))).toBe(false);
    expect(a.sameClassAs(Meeting.fromJson({ ...raw, days: [0, 2] }))).toBe(false);
    expect(a.sameClassAs(Meeting.fromJson({ ...raw, location: 'Soc Sci 2 075' }))).toBe(false);
  });

  it('missing fields do not crash', () => {
    const bare = Meeting.fromJson({ days: [1], start: '09:00', end: '10:00' });
    expect(bare.course).toBe('');
    expect(bare.label).toBe('');
  });
});
