import { screen } from 'expo-router/testing-library';

import { addBy, openApp, tapText } from '@/test/app';
import { classRow, course, myUcscPage } from '@/test/ocr-pages';
import { TestRig } from '@/test/rig';

import { parseIcs } from './import/ics';
import { parseSchedule } from './ocr/schedule-parser';
import { fitsImportMessage } from './schedule-screen';

it.each([
  [320, 568, 1, 160], [320, 568, 2, 112], [320, 568, 3.1, 40],
  [568, 320, 1, 160], [568, 320, 2, 128], [568, 320, 3.1, 40],
  [390, 844, 1, 160], [390, 844, 2, 160], [390, 844, 3.1, 78],
] as const)('fits the last readable character at %i × %i and scale %f', (width, height, fontScale, limit) => {
  const size = { width, height, fontScale };
  expect(fitsImportMessage('x'.repeat(limit), size)).toBe(true);
  expect(fitsImportMessage('x'.repeat(limit + 1), size)).toBe(false);
});

async function checkDialog(title: string, notes: readonly string[]) {
  expect(screen.getByText(title)).toBeOnTheScreen();
  for (const note of new Set(notes)) {
    expect(screen.getAllByText(note)).toHaveLength(notes.filter((item) => item === note).length);
  }
  expect(screen.queryByText(/Skipped .*Skipped /)).toBeNull();
  await tapText('Close');
  expect(screen.queryByText(title)).toBeNull();
  expect(screen.queryByText(/Skipped /)).toBeNull();
}

it('keeps every cancelled calendar event in a scrollable result', async () => {
  const rig = new TestRig();
  const names = Array.from({ length: 40 }, (_, i) => 'Seminar ' + i);
  rig.pickedCalendarText = ['BEGIN:VCALENDAR', ...names.map((name) =>
    `BEGIN:VEVENT\nSUMMARY:${name}\nSTATUS:CANCELLED\nEND:VEVENT`), 'END:VCALENDAR'].join('\n');
  rig.schedule.importCalendar = async (text) => ({ ...parseIcs(text), locations: [] });
  await openApp(rig, 'schedule');
  await addBy('Calendar file');
  await checkDialog('Added 0 classes', names.map((name) => `Skipped "${name}" (cancelled).`));
});

it('shows the complete explanation and every note for a picture with no classes', async () => {
  const rig = new TestRig();
  const dropped = Array.from({ length: 10 }, (_, i) => course('DEF ' + (30 + i), 'Sample Dropped', [
    classRow(String(20000 + i), '01', 'Lecture', 'Tu', '9:00AM', '9:55AM', 'Soc Sci 2 075', 'Pat Example'),
  ], { status: 'Dropped' }));
  const picture = myUcscPage(dropped).build();
  const parsed = parseSchedule(picture);
  expect(parsed.problem).toBe('noClasses');
  expect(parsed.notes).toEqual(expect.arrayContaining(dropped.map(({ code }) => `Skipped ${code} (dropped).`)));
  rig.pictures = {
    pick: async () => 'picture',
    recognize: async () => picture,
    release: async () => {},
  };
  await openApp(rig, 'schedule');
  await addBy('Read a picture');
  expect(screen.getByText("I couldn't find any classes in that picture. Try a screenshot of your class list, like MyUCSC's Class Schedule page, or paste the text instead.")).toBeOnTheScreen();
  await checkDialog('No classes found', parsed.notes);
});
