import { FormatException } from '@/lib/dart/errors';

import { Box, RecognizedText } from './recognized-text';

const line = (
  text: string,
  { confidence = 0.9 as unknown, x = 0.1, y = 0.2, words = [] as unknown[] } = {},
): Record<string, unknown> => ({ text, confidence, x, y, w: 0.5, h: 0.05, words });

const reading = (lines: unknown[], { width = 1000 as unknown, height = 2000 as unknown } = {}) => ({
  width,
  height,
  lines,
});

describe('RecognizedText.fromJson', () => {
  it('turns fractions of the picture into pixels', () => {
    const text = RecognizedText.fromJson(
      reading([
        line('MoWeFr 2:40PM', {
          words: [
            { text: 'MoWeFr', x: 0.1, y: 0.2, w: 0.2, h: 0.05 },
            { text: '2:40PM', x: 0.35, y: 0.2, w: 0.25, h: 0.05 },
          ],
        }),
      ]),
    );
    expect(text.width).toBe(1000);
    expect(text.height).toBe(2000);
    expect(text.lines).toHaveLength(1);
    const first = text.lines[0]!;
    expect(first.text).toBe('MoWeFr 2:40PM');
    expect(first.confidence).toBe(0.9);
    expect(first.box.equals(new Box(100, 400, 600, 500))).toBe(true);
    expect(first.words.map((w) => w.text)).toEqual(['MoWeFr', '2:40PM']);
    expect(first.words[1]!.box.left).toBeCloseTo(350, 9);
    expect(first.words[1]!.box.right).toBeCloseTo(600, 9);
  });

  it('drops lines and words that are only spaces, and keeps the rest in order', () => {
    const text = RecognizedText.fromJson(
      reading([
        line('first'),
        line('   '),
        line('second', {
          words: [
            { text: ' ', x: 0.1, y: 0.2, w: 0.1, h: 0.05 },
            { text: 'second', x: 0.1, y: 0.2, w: 0.1, h: 0.05 },
          ],
        }),
      ]),
    );
    expect(text.lines.map((l) => l.text)).toEqual(['first', 'second']);
    expect(text.lines[1]!.words.map((w) => w.text)).toEqual(['second']);
  });

  it('a missing confidence counts as sure, and one out of range is held to 0 to 1', () => {
    const text = RecognizedText.fromJson(
      reading([
        { text: 'a', x: 0.0, y: 0.0, w: 0.1, h: 0.1 },
        line('b', { confidence: 1.7 }),
        line('c', { confidence: -3 }),
      ]),
    );
    expect(text.lines.map((l) => l.confidence)).toEqual([1.0, 1.0, 0.0]);
  });

  it('a reading with no lines is valid: the picture had no text', () => {
    expect(RecognizedText.fromJson(reading([])).lines).toEqual([]);
  });

  it('survives a round trip through its saved form', () => {
    const original = RecognizedText.fromJson(
      reading([
        line('Kresge Acad 3201', {
          confidence: 0.5,
          words: [{ text: 'Kresge', x: 0.1, y: 0.2, w: 0.2, h: 0.05 }],
        }),
      ]),
    );
    const again = RecognizedText.fromJson(JSON.parse(JSON.stringify(original.toJson())));
    expect(again.width).toBe(original.width);
    const [line0] = again.lines;
    expect(again.lines).toHaveLength(1);
    expect(line0!.text).toBe('Kresge Acad 3201');
    expect(line0!.confidence).toBe(0.5);
    expect(line0!.box.left).toBeCloseTo(original.lines[0]!.box.left, 9);
    expect(line0!.box.bottom).toBeCloseTo(original.lines[0]!.box.bottom, 9);
    expect(line0!.words.map((w) => w.text)).toEqual(['Kresge']);
  });

  const bad: [string, unknown][] = [
    ['not a map', 'nope'],
    ['no size', { lines: [] }],
    ['zero height', reading([], { height: 0 })],
    ['size not a whole number', reading([], { width: 10.5 })],
    ['lines not a list', { width: 10, height: 10, lines: 'x' }],
    ['a line that is not a map', reading(['x'])],
    ['a line with no text', reading([{ x: 0, y: 0, w: 1, h: 1 }])],
    ['a position that is not a number', reading([line('a', { x: NaN })])],
    ['an infinite position', reading([line('a', { y: Infinity })])],
    ['a negative size', reading([{ text: 'a', x: 0, y: 0, w: -1, h: 1 }])],
    ['a confidence that is text', reading([line('a', { confidence: 'high' })])],
  ];
  it.each(bad)('refuses a reading that is the wrong shape: %s', (_, value) => {
    expect(() => RecognizedText.fromJson(value)).toThrow(FormatException);
  });
});
