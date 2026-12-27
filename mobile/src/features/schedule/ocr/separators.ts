import { changeNames, findDayLists, findDays, findLoneTime, findTimeRange, hourPattern, minutePattern } from './fields';
import { Token, VisualLine } from './layout';
import { Box } from './recognized-text';

const clock = `${hourPattern}\\s*[:.;]\\s*${minutePattern}`;
// What a reader makes of a printed bar, and of a bullet. A 1 can also be a bar, but it may belong to the time.
const bar = '(?:(?:[lJ]|(?<!Fr)i|(?<!FR)I)?[|[\\]Ịị]+(?:[lJiI](?=[A-Z]))?|[lJ]|(?<!Fr)i|(?<!FR)I)';
const bullet = `(?:[•·+*«»]|(?<=[MTRF])e|\\.(?=[A-Z]|\\s*${clock}))`;
const day =
  '(?:M(?:on?|ON?)?|T(?:ues?|UES?|hu(?:rs?)?|HU(?:RS?)?|[uUhH])?|W(?:ed?|ED?)?|R|F(?:ri?|RI?)?|S(?:at?|AT?|un?|UN?)|E)';
const mark = `(?:[/&]?(?:${bar}|${bullet})[/&]?|[,/&]|1(?=\\s*[A-Z]))`;

const splitTen = /(?<![0-9])1 0(?=[:.;][0-9O]{2})/g;
const daysBeforeTime = new RegExp(
  `(?<![A-Za-z0-9])(${day}(?:\\s*(?:${mark}\\s*)?${day}){0,12})\\s*(${mark}|-)?\\s*(1\\s*)?(?!(?<=FR)I|(?<=Fr)i)(?=${clock})`,
  'g',
);
const barAfterTime = new RegExp(`(${clock}(?:\\s*[AaPp]\\.?\\s*[Mm]\\.?)?)(\\s*)([|Il\\]1]\\s+|\\|)(?=[A-Z])`, 'g');
const roomJoinedToTime = new RegExp(`(${clock}\\s*[AP]M)(?=[A-Z][a-z])`, 'g');
const barBetweenDays = new RegExp(`(?<=[A-Za-z])\\s*([/&]?(?:${bar}|${bullet})[/&]?|1)\\s*(?=${day})`, 'g');

// as many characters as the mark had, so that each word can be found again
const asBar = (mark: string) => ` ${'|'.repeat(mark.length)} `;

/** The days of a list with their bars as bars, if they are in week order, as a list always is. */
function withBars(list: string): string {
  const days = list.match(new RegExp(day, 'g'))!.map((d) => (d === 'E' ? 4 : findDays(d)!.days[0]!));
  if (!days.every((d, i) => i === 0 || d > days[i - 1]!)) return list;
  return list.replace(barBetweenDays, (match, read: string) => (/^\s\|\s$/.test(match) ? match : asBar(read)));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** 2 if `text` has a start and end that a class can have, 1 if it has another time, 0 if none. */
function timeScore(text: string): number {
  const range = findTimeRange(text);
  const start = range?.start ?? findLoneTime(text)?.time ?? '';
  if (start < '07:00') return range ? 1 : 0;
  return range && minutes(range.end) - minutes(start) <= 300 ? 2 : 1;
}

// stands before letters that lie on the last word: they were read twice, and no list goes on there
const secondReading = '\ue001 ';

/** Where the text shows printed bars. */
type Bars = { readonly beforeTime: boolean; readonly afterTime: boolean };
type Separated = Bars & { readonly text: string; readonly unsure: boolean };

function separate(text: string, page: Bars = { beforeTime: false, afterTime: false }): Separated {
  let beforeTime = false;
  let afterTime = false;
  let unsure = false;
  const separated = text
    .replace(splitTen, '10')
    .replace(daysBeforeTime, (match, list: string, last = '', one = '', at: number, whole: string) => {
      const days = withBars(list);
      const time = whole.slice(at + match.length);
      if (last ? !new RegExp(bar).test(last) : !one) return `${days}${/[.,]/.test(last) ? '' : ' '}${last.replace('e', '•')} ${one}`;
      // a 1 stuck to the hour is only a bar if the time makes sense without it: `W17:10 PM` is `W | 7:10 PM`
      const stuck = !last && one === '1';
      const without = timeScore(last ? one + time : time);
      const joined = timeScore(`${last}${one.trim()}${time}`);
      const either = stuck && without === 2 && joined === 2;
      unsure ||= either && (page.beforeTime || !/\s1$/.test(match));
      const isBar = either ? page.beforeTime : stuck ? without > joined : without >= joined;
      beforeTime ||= isBar;
      if (!isBar) return `${days} ${last}${one.trim()}`;
      return last ? `${days}${asBar(last)}${one}` : `${days} | `;
    })
    .replace(barAfterTime, (match, time: string, gap: string, read: string) => {
      // apart from the time, a 1 or an I can also begin the room, as in `1 Main St`
      const isBar = gap === '' || /[|\]]/.test(read);
      afterTime ||= isBar;
      if (!isBar && !beforeTime && !page.beforeTime && !page.afterTime) return match;
      unsure ||= !isBar && read.startsWith('1');
      return `${time} | `;
    })
    .replace(roomJoinedToTime, '$1 ')
    .replaceAll(secondReading, '');
  return { text: separated, beforeTime, afterTime, unsure };
}

const inName = '\u00a0';
const wideGap = '\ue000 ';
const initials = /(?<![,/&]\s?)(?<![A-Za-z0-9.\u00a0])(?:(?:[A-Z]|F[Rr])\.\s)+[A-Z][A-Za-z]+/g;

const rangeOfDays = /-|\b(?:to|thru|through)\b/i;
// the E that ML Kit reads for the F of a list
const lostFriday = /^\s?[,/&]\s?E(?![A-Za-z0-9])/;

/** The text of a line with each name and list of days as one word, if its words are close together: `SU, T.`, `M, W`. */
function inWords(line: VisualLine): string {
  const text = line.tokens.map((t, i) => {
    const last = line.tokens[i - 1] ?? t;
    if (i > 0 && t.right <= last.right && /^[A-Za-z]+$/.test(last.text + t.text)) return secondReading + t.text;
    const gap = i === 0 ? 0 : t.left - last.right;
    return gap < -0.2 * line.height || gap > 0.7 * line.height ? wideGap + t.text : t.text;
  });
  const join = (name: string) => name.replaceAll(' ', inName);
  const named = changeNames(text.join(' '), join).replace(initials, join);
  const lists = findDayLists(named).filter((l) => l.certainty !== 'guessed' || rangeOfDays.test(named.slice(l.from, l.to)));
  return lists
    .reduce((s, { from, to }) => {
      const end = to + (lostFriday.exec(s.slice(to))?.[0].length ?? 0);
      return s.slice(0, from) + join(s.slice(from, end)) + s.slice(end);
    }, named)
    .replaceAll(wideGap, '');
}

/** The words of `text`, which has the characters of `tokens` in the same order, each word over its characters. */
function wordsOver(text: string, tokens: readonly Token[], unsure: boolean): Token[] {
  const chars = tokens.flatMap((t) => t.text.split('').map((_, i) => [t, i] as const));
  const edge = (t: Token, i: number) => t.left + (t.width * i) / t.text.length;
  let at = 0;
  return text
    .split(' ')
    .filter((word) => word !== '')
    .map((word) => {
      const own = chars.slice(at, (at += word.replaceAll(inName, '').length));
      const [first, i] = own[0]!;
      const [last, j] = own.at(-1)!;
      const box = new Box(edge(first, i), Math.min(first.top, last.top), edge(last, j + 1), Math.max(first.bottom, last.bottom));
      const confidence = unsure ? 0 : Math.min(...own.map(([t]) => t.confidence));
      return new Token(word.replaceAll(inName, ' '), box, confidence, first.source);
    });
}

/**
 * The lines with the days, the time, the room and the marks between them as words of their own. A phone often joins
 * them, and it reads a printed bar as a letter or a 1: `MWI9:20 AM` is `MW | 9:20 AM`.
 */
export function withSeparators(lines: readonly VisualLine[]): VisualLine[] {
  const texts = lines.map(inWords);
  const alone = texts.map((text) => separate(text));
  const page = { beforeTime: alone.some((l) => l.beforeTime), afterTime: alone.some((l) => l.afterTime) };
  return lines.map((line, i) => {
    const { text, unsure } = separate(texts[i]!, page);
    return text === line.text ? line : new VisualLine(wordsOver(text, line.tokens, unsure));
  });
}
