import type { TextReading } from '../../../../modules/text-recognition';

type Word = TextReading['lines'][number]['words'][number];

const dayJoinedToTime = /(?<![A-Za-z0-9])((?:Mo|Tu|We|Th|Fr|Sa|Su|[MTWRF])+)(?=[0-9OolI][0-9OolI|]?:[0-9OolI|]{2})/gi;
const extraZero = /(?<=\d:[0-9OolI|]{2})O(?=\s?[AP]\.?M\b)/gi;
const courseZero = /(?<=(?<![A-Za-z0-9])[A-Z]{2,5}\s?\d{1,2})O(?=[A-Z](?![A-Za-z0-9]))/g;

function splitWord(word: Word): Word[] {
  const [day, time] = word.text.replace(dayJoinedToTime, '$1 ').split(' ');
  if (day === undefined || time === undefined) return [word];
  const w = (word.w * day.length) / word.text.length;
  return [{ ...word, text: day, w }, { ...word, text: time, x: word.x + w, w: word.w - w }];
}

export function repairMlKit(reply: TextReading): TextReading & { readsFAsE: true } {
  const lines = reply.lines.map((line) => {
    const text = line.text.replace(dayJoinedToTime, '$1 ').replace(extraZero, '').replace(courseZero, '0');
    if (text === line.text) return line;

    const tokens = text.split(/\s+/);
    const words = line.words.flatMap(splitWord).map((word, i) => ({ ...word, text: tokens[i] ?? word.text }));
    return { ...line, text, words };
  });
  return { ...reply, lines, readsFAsE: true };
}
