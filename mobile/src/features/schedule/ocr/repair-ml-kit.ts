import type { TextReading } from '../../../../modules/text-recognition';

const extraZero = /(?<=\d:[0-9OolI|]{2})O(?=\s?[AP]\.?M\b)/gi;
const courseZero = /(?<=(?<![A-Za-z0-9])[A-Z]{2,5}\s?\d{1,2})O(?=[A-Z](?![A-Za-z0-9]))/g;

export function repairMlKit(reply: TextReading): TextReading & { readsFAsE: true } {
  const lines = reply.lines.map((line) => {
    const text = line.text.replace(extraZero, '').replace(courseZero, '0');
    if (text === line.text) return line;

    const tokens = text.split(/\s+/);
    return { ...line, text, words: line.words.map((word, i) => ({ ...word, text: tokens[i] ?? word.text })) };
  });
  return { ...reply, lines, readsFAsE: true };
}
