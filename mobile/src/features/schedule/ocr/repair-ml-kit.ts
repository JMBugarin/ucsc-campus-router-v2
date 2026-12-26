import type { TextReading } from '../../../../modules/text-recognition';

type Word = TextReading['lines'][number]['words'][number];

const dayJoinedToTime = /(?<![A-Za-z0-9])((?:Mo|Tu|We|Th|Fr|Sa|Su|[MTWRF])+)(?=[0-9OolI][0-9OolI|]?:[0-9OolI|]{2})/gi;
const extraZero = /(?<=\d:[0-9OolI|]{2})O(?=\s?[AP]\.?M\b)/gi;
const courseZero = /(?<=(?<![A-Za-z0-9])[A-Z]{2,5}\s?\d{1,2})O(?=[A-Z](?![A-Za-z0-9]))/g;

// The F of `MWF` is often read as an E, and the parser takes `MWE` for Monday and Wednesday. A small `fr` is a Friday
// the parser asks the student to check.
const fridayAsE = /(?<=(?<![A-Za-z0-9])(?:(?:M|M?Tu?)W|Tu|(?:M|Tu?|W|Th|R)+[\s,/]+))E(?![A-Za-z0-9])/g;
// `WE` can also be Wednesday, a word (`HOW WE LEARN`) or part of a room (`WE 120`).
const loneWE = /(?<![A-Za-z0-9])WE(?![A-Za-z0-9])/g;
const wordNext = /^(?:['’]|\s+[A-Za-z0-9])/;
const timeNext = /^\s+(?:at\s+)?(?:[0-9OolI|]{1,2}[:.][0-9OolI|]{2}|\d{1,2}\s?[AP]\.?M)/i;
const capitalCodes = /(?<![A-Za-z0-9])(?:TU|WE|TH|SA|SU)*(?:MO|FR)(?:TU|WE|TH|FR|SA|SU)*(?![A-Za-z0-9])/;

function splitWord(word: Word): Word[] {
  const [day, time] = word.text.replace(dayJoinedToTime, '$1 ').split(' ');
  if (day === undefined || time === undefined) return [word];
  const w = (word.w * day.length) / word.text.length;
  return [{ ...word, text: day, w }, { ...word, text: time, x: word.x + w, w: word.w - w }];
}

export function repairMlKit(reply: TextReading): TextReading {
  const usesCapitalCodes = reply.lines.some((line) => capitalCodes.test(line.text));
  const lines = reply.lines.map((line) => {
    const text = line.text
      .replace(dayJoinedToTime, '$1 ')
      .replace(extraZero, '')
      .replace(courseZero, '0')
      .replace(fridayAsE, 'fr')
      .replace(loneWE, (we, at: number, all: string) => {
        const rest = all.slice(at + we.length);
        return usesCapitalCodes || (wordNext.test(rest) && !timeNext.test(rest)) ? we : 'Wfr';
      });
    if (text === line.text) return line;

    const tokens = text.split(/\s+/);
    const words = line.words.flatMap(splitWord).map((word, i) => ({ ...word, text: tokens[i] ?? word.text }));
    return { ...line, text, words };
  });
  return { ...reply, lines };
}
