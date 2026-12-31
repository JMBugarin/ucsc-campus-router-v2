import { fireEvent, screen } from 'expo-router/testing-library';

import { openApp, settle, tap, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';
import { bundledCalendar, datesIn } from '@/lib/campus/academic-calendar';
import { holidaysOf } from '@/lib/campus/terms';

import { examsOf, finalOf, finalsOf } from './finals';
import { cleanMeeting } from './import/clean';
import { eventType, Meeting } from './meeting';

const calendar = bundledCalendar();
const holidays = holidaysOf([], calendar);
const winter = (days: number[], start: string, component = 'Lecture', course = 'CSE 101') =>
  meeting({ course, component, days, start, end: '23:00' }).copyWith({ startDate: '2027-01-04', endDate: '2027-03-12' });
const at = (m: Meeting) => {
  const exam = finalOf(m, calendar, holidays);
  return exam && Object.values(exam).join(' ');
};

describe('the calendar data', () => {
  it('has an exam for each start time, three hours long, in finals week', () => {
    for (const f of calendar.finals) {
      expect([Object.keys(f.mwf), Object.keys(f.tuth)].map((k) => k.length)).toEqual([10, 8]);
      for (const time of [...Object.values(f.mwf), ...Object.values(f.tuth)]) {
        const [day, start, end] = time.split(' ') as [string, string, string];
        expect(day >= f.start && day <= f.end).toBe(true);
        expect(Number(end.slice(0, 2)) - Number(start.slice(0, 2))).toBe(3);
      }
    }
  });

  it('is in order, and each break runs to the day before classes or the quarter begin', () => {
    expect(calendar.dates.map((d) => d.start)).toEqual(calendar.dates.map((d) => d.start).sort());
    expect(calendar.dates.every((d) => d.end >= d.start)).toBe(true);
    expect(calendar.dates.filter((d) => d.kind === 'break').map((d) => d.end)).toEqual(['2027-01-03', '2027-03-28', '2027-09-17']);
    expect(datesIn(calendar, '2027-01-18', '2027-01-18').map((d) => d.name)).toEqual(['Martin Luther King, Jr. Day']);
  });
});

describe('the exam of a class', () => {
  // From the registrar's schedule for Winter 2027.
  it.each([
    [[0, 2, 4], '09:20', '2027-03-15 12:00 15:00'],
    [[0, 2], '19:10', '2027-03-16 19:30 22:30'],
    [[4], '14:40', '2027-03-18 08:00 11:00'],
    [[0, 2], '09:00', '2027-03-18 19:30 22:30'],
    [[1, 3], '09:50', '2027-03-18 12:00 15:00'],
    [[1, 3], '19:10', '2027-03-17 08:00 11:00'],
    [[3], '18:00', '2027-03-19 12:00 15:00'],
  ])('goes by the days %j and the start %s', (days, start, exam) => expect(at(winter(days, start))).toBe(exam));

  it.each([
    ['a lab', winter([0], '09:20', 'Laboratory')],
    ['a section', winter([0], '09:20', 'Discussion')],
    ['an event', winter([0], '09:20', eventType)],
    ['days of both kinds', winter([0, 1, 2, 3], '09:20')],
    ['a weekend', winter([5], '09:20')],
    ['no type and a start that is not listed', winter([0], '09:00', '')],
    ['a class that ends in the middle of the quarter', winter([0], '09:20').copyWith({ endDate: '2027-02-05' })],
    ['a summer class', winter([0], '09:20').copyWith({ startDate: '2027-06-21', endDate: '2027-07-23' })],
  ])('there is none for %s', (_, m) => expect(at(m)).toBeNull());

  it.each([
    ['Fall 2026', '2026-12-04', '17:20'],
    ['Winter 2027', '2027-03-12', '19:10'],
  ])('an evening lecture on Friday has none in %s', (_, endDate, start) => {
    const m = (days: number[]) => winter(days, start).copyWith({ startDate: endDate < '2027' ? '2026-09-24' : '2027-01-04', endDate });
    expect(at(m([4]))).toBeNull();
    expect(at(m([0, 2, 4]))).toBeNull();
    expect(at(m([0, 2]))).not.toBeNull();
  });

  it('needs a lecture by the last day of classes', () => {
    const on = (startDate: string, endDate: string) => at(winter([4], '08:00').copyWith({ startDate, endDate }));
    expect(on('2026-12-11', '2026-12-11')).toBeNull();
    expect(on('2026-12-05', '2026-12-11')).toBeNull();
    expect(on('2026-12-04', '2026-12-11')).toBe('2026-12-07 16:00 19:00');
  });

  it('needs a non-holiday lecture before finals', () => {
    const monday = (startDate: string) => at(winter([0], '08:00').copyWith({ startDate, endDate: '2027-06-04' }));
    expect(monday('2027-05-31')).toBeNull();
    expect(monday('2027-05-24')).toBe('2027-06-08 08:00 11:00');
  });

  it('continues past a holiday to a later Monday', () => {
    const lecture = winter([0], '08:00').copyWith({ startDate: '2027-01-18' });
    expect(at(lecture)).not.toBeNull();
  });

  it('is unknown for a course with lectures that lead to different exams', () => {
    const split = [winter([4], '13:20'), winter([0, 2], '09:20', 'Lecture', 'cse  101')];
    expect([...examsOf(split, calendar, holidays).values()]).toEqual([null, null]);
    expect(finalsOf(split, calendar, holidays).size).toBe(0);
    expect(finalsOf([winter([0], '09:20'), winter([2], '09:20')], calendar, holidays).size).toBe(1);
    expect(finalsOf([winter([0], '09:20'), winter([2], '09:20').copyWith({ noFinal: true })], calendar, holidays).size).toBe(0);
  });

  it('is one for each course', () => {
    const exams = [...finalsOf([winter([0, 2], '09:20'), winter([1], '09:50', 'Lecture', 'ART 20')], calendar, holidays).keys()];
    expect(exams.map((m) => `${m.label} ${m.startDate} ${m.start} ${m.location}`)).toEqual(['CSE 101 Final exam 2027-03-15 12:00 Kresge Acad 3201', 'ART 20 Final exam 2027-03-18 12:00 Kresge Acad 3201']);
  });

  it('gives way to one that the student entered, and to no final', () => {
    const left = (course: string, day = '2027-03-17', component = eventType) =>
      finalsOf([winter([0], '09:20'), meeting({ course, component, days: [] }).copyWith({ startDate: day, endDate: day })], calendar, holidays).size;
    for (const name of ['CSE 101 final', 'cse 101  Final Exam', 'CSE 101 exam']) expect(left(name)).toBe(0);
    expect(left('CSE 101', '2027-03-17', 'Final')).toBe(0);
    for (const name of ['CSE 1010 final', 'CSE 101L final', 'CSE 101 exam review', 'CSE 101 final project', 'Final']) expect(left(name)).toBe(1);
    expect(left('CSE 101 exam', '2027-03-05')).toBe(1);
    expect(finalsOf([winter([0], '09:20').copyWith({ noFinal: true })], calendar, holidays).size).toBe(0);
  });

  it('the answer that there is none is saved', () => {
    const none = winter([0], '09:20').copyWith({ noFinal: true });
    expect(Meeting.fromJson(none.toJson()).noFinal).toBe(true);
    expect(cleanMeeting(none).noFinal).toBe(true);
    expect(winter([0], '09:20').toJson()).not.toHaveProperty('no_final');
  });
});

describe('on the Schedule page', () => {
  const finalsWeek = Date.UTC(2026, 11, 8, 20);

  it('a new class has its final, which opens the class and can be turned off', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig, 'week');
    await tap(screen.getByLabelText(/^XYZ 10 Final exam, Thu, Dec 10, 4:00 PM–7:00 PM, Kresge Acad 3201/));
    expect(screen.getByText('Edit class')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('switch', { name: /^Final exam, Thu, Dec 10, 4:00 PM–7:00 PM, usually in the same room/ }));
    await tapText('Save');
    expect(rig.schedule.stored).toEqual([meeting().copyWith({ noFinal: true })]);
    expect(screen.queryByText('XYZ 10 Final exam')).toBeNull();
  });

  const own = meeting({ course: 'XYZ 10 final', component: eventType, days: [], start: '09:00', end: '11:00' })
    .copyWith({ startDate: '2026-12-08', endDate: '2026-12-08' });

  it.each([false, true])('shows the entered final and preserves noFinal=%s', async (noFinal) => {
    const lecture = meeting().copyWith({ noFinal });
    const rig = new TestRig({ stored: [lecture, own], now: mondayNoon });
    await openApp(rig, 'week');
    await tap(screen.getByLabelText(/^XYZ 10 Lecture, Monday/));
    expect(screen.queryByRole('switch', { name: /^Final exam/ })).toBeNull();
    expect(screen.getByText('Final exam, Tue, Dec 8, 9:00 AM–11:00 AM')).toBeOnTheScreen();
    await tapText('Save');
    expect(rig.schedule.stored).toContainEqual(lecture);
  });

  it('shows the entered final even when lectures predict different times', async () => {
    const friday = meeting({ days: [4], start: '13:20', end: '14:25' });
    await openApp(new TestRig({ stored: [meeting({ days: [0, 2] }), friday, own], now: mondayNoon }), 'week');
    await tap(screen.getByLabelText(/^XYZ 10 Lecture, Friday/));
    expect(screen.getByText('Final exam, Tue, Dec 8, 9:00 AM–11:00 AM')).toBeOnTheScreen();
    expect(screen.queryByText(/can’t tell when its final is/)).toBeNull();
    expect(screen.queryByRole('switch', { name: /^Final exam/ })).toBeNull();
  });

  it('the form says when lectures at different times leave the final open', async () => {
    const friday = meeting({ days: [4], start: '13:20', end: '14:25' });
    await openApp(new TestRig({ stored: [meeting({ days: [0, 2] }), friday], now: mondayNoon }), 'week');
    expect(screen.queryByText('XYZ 10 Final exam')).toBeNull();
    await tap(screen.getByLabelText(/^XYZ 10 Lecture, Friday/));
    expect(screen.queryByRole('switch', { name: /^Final exam/ })).toBeNull();
    expect(screen.getByText(/can’t tell when its final is/)).toBeOnTheScreen();
  });

  it('either of two lectures at one time turns the final off', async () => {
    const rig = new TestRig({ stored: [meeting({ days: [0] }), meeting({ days: [2] })], now: mondayNoon });
    await openApp(rig, 'week');
    expect(screen.getAllByText('XYZ 10 Final exam')).toHaveLength(1);
    await tap(screen.getByLabelText(/^XYZ 10 Lecture, Wednesday/));
    await fireEvent.press(screen.getByRole('switch', { name: /^Final exam/ }));
    await tapText('Save');
    expect(screen.queryByText('XYZ 10 Final exam')).toBeNull();
  });

  it('finals week shows the exams and not that the term is over', async () => {
    const rig = new TestRig({ stored: [meeting()], now: finalsWeek, prefs: { week_view: 'calendar' } });
    await openApp(rig, 'week');
    expect(screen.getByText('Finals week')).toBeOnTheScreen();
    expect(screen.getByLabelText('XYZ 10 Final exam, Thu, Dec 10, 4:00 PM–7:00 PM, Kresge Acad 3201')).toBeOnTheScreen();
    await tapText('Day');
    expect(screen.getByText('Finals week. Next class: Thu 4:00 PM, XYZ 10 Final exam.')).toBeOnTheScreen();
    await tapLabel('Next day');
    await tapLabel('Next day');
    expect(screen.getByText('XYZ 10 Final exam')).toBeOnTheScreen();
    expect(screen.getByText('1 final exam, 4:00 PM to 7:00 PM.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('More for XYZ 10 Final exam')).toBeNull();
    await tapLabel('Next day');
    await tapLabel('Next day');
    expect(screen.getByText('Winter break.')).toBeOnTheScreen();
  });

  it('removing a quarter leaves nothing of it', async () => {
    const rig = new TestRig({ stored: [meeting()], now: mondayNoon });
    await openApp(rig, 'week');
    await tapLabel('Remove Fall 2026');
    expect(screen.queryByText(/stay/)).toBeNull();
    await tap(screen.getAllByText('Remove').at(-1)!);
    expect(rig.schedule.stored).toEqual([]);
    expect(screen.getByText('No schedules yet')).toBeOnTheScreen();
  });

  it('lists the dates that are left in the quarter', async () => {
    await openApp(new TestRig({ stored: [winter([0], '09:20')], now: Date.UTC(2027, 0, 16, 20) }), 'week');
    expect(screen.queryByText('Winter classes begin')).toBeNull();
    for (const name of ['Martin Luther King, Jr. Day', 'Presidents Day', 'Spring enrollment, first pass', 'Finals week', 'Spring break']) expect(screen.getByText(name)).toBeOnTheScreen();
  });
});

it('reminds of an exam', async () => {
  const rig = new TestRig({ stored: [meeting()], now: Date.UTC(2026, 11, 8, 20), remindersOn: true });
  const { reminders } = rig.appServices();
  await reminders.settled();
  await settle();
  expect([...rig.scheduler.scheduled]).toEqual([['2026-12-10T16:00:00-08:00|class|XYZ 10 Final exam|Kresge Acad 3201', Date.UTC(2026, 11, 10, 23, 50)]]);
});
