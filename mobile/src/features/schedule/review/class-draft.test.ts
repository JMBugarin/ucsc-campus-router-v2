import { parsedRow } from '../ocr/parsed-row';
import { ClassDraft, roomNeedsLook } from './class-draft';

const ready = new ClassDraft({
  id: 1,
  course: '  XYZ   10 ',
  title: 'Sample  Calculus',
  section: '01',
  component: 'Lecture',
  days: [4, 0, 2],
  start: '14:40',
  end: '15:45',
  location: 'Kresge  Acad 3201',
  startDate: '2026-09-24',
  endDate: '2026-12-04',
});

describe('ClassDraft', () => {
  it('labels the class, its days and its time', () => {
    expect(ready.label).toBe('  XYZ   10  Lecture');
    expect(new ClassDraft({ id: 1, component: 'Lecture' }).label).toBe('Lecture');
    expect(ready.daysLabel).toBe('FrMoWe');
    expect(ready.timeLabel).toBe('2:40 PM–3:45 PM');
    expect(ready.copyWith({ end: undefined }).timeLabel).toBe('2:40 PM–3:45 PM');
    expect(new ClassDraft({ id: 1, start: '08:00' }).timeLabel).toBe('8:00 AM–?');
    expect(new ClassDraft({ id: 1 }).timeLabel).toBe('');
  });

  it('says what stops it being saved, one thing at a time', () => {
    expect(ready.problem).toBeNull();
    expect(ready.copyWith({ course: '   ' }).problem).toBe('Enter the course, like CSE 130.');
    expect(ready.copyWith({ days: [] }).problem).toBe('Pick the days it meets.');
    expect(new ClassDraft({ id: 1, course: 'A 1', days: [0], start: '09:00' }).problem).toBe('Pick a start and end time.');
    expect(ready.copyWith({ end: '14:40' }).problem).toBe('The end time must be after the start time.');
    expect(new ClassDraft({ id: 1, course: 'A 1', days: [0], start: '09:00', end: '10:00' }).problem).toBe(
      'Pick the first and last dates.',
    );
    expect(ready.copyWith({ endDate: '2026-09-23' }).problem).toBe('The last date is before the first.');
    expect(ready.copyWith({ location: 'x'.repeat(81) }).problem).toBe('Something here is too long to save. Shorten it.');
    expect(ready.copyWith({ location: `${'x'.repeat(40)}    ${'x'.repeat(39)}` }).problem).toBeNull();
  });

  it('is saved tidied, with its days in order', () => {
    const m = ready.toMeeting();
    expect(m.toJson()).toEqual({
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
    });
  });

  it('keeps the reading’s reasons only for a row that needs a look, until the student edits it', () => {
    const unsure = parsedRow({ course: 'ART 20', days: [0], confidence: 0.5, issues: new Set(['guessedDays']) });
    const sure = parsedRow({ course: 'ART 20', days: [0], confidence: 0.97, issues: new Set(['correctedText']) });
    const flagged = ClassDraft.fromRow(3, unsure);
    expect(flagged.reasons).toEqual(['The days may be wrong.']);
    expect(flagged.flagged).toBe(true);
    expect(flagged.copyWith({ edited: true }).flagged).toBe(false);
    expect(ClassDraft.fromRow(4, sure).reasons).toEqual([]);
  });

  it('a room the student should look at', () => {
    expect((['checking', 'found', 'unlisted', 'notFound', 'none', 'unchecked'] as const).filter(roomNeedsLook)).toEqual([
      'unlisted',
      'notFound',
    ]);
  });
});
