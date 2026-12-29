import { dartIntTryParse, dartTrim, truncDiv } from '@/lib/dart/num';
import { compareNum, dartSort } from '@/lib/dart/sort';
import { dartToLowerCase, dartToUpperCase } from '@/lib/dart/string';
import { utcMs } from '@/lib/time/tz-date-time';

/** How sure a reading is: read as printed, repaired from a known misreading, or guessed. */
export type Certainty = 'exact' | 'repaired' | 'guessed';

const certaintyIndex: Record<Certainty, number> = { exact: 0, repaired: 1, guessed: 2 };

export const orWorse = (a: Certainty, b: Certainty): Certainty => (certaintyIndex[a] >= certaintyIndex[b] ? a : b);

export function normalizeText(text: string): string {
  return dartTrim(
    text
      .replace(/[‐-―−]/g, '-')
      .replaceAll('₩', 'W')
      .replaceAll(' ', ' ')
      .replace(/\s+/g, ' '),
  );
}

const digitish: Record<string, string> = {
  O: '0',
  o: '0',
  Q: '0',
  D: '0',
  l: '1',
  I: '1',
  '|': '1',
  i: '1',
  S: '5',
  B: '8',
  Z: '2',
};

/** Letters the phone reads in place of digits, put back: `2O` is `20`. */
export function fixDigits(text: string): string {
  return text
    .split('')
    .map((c) => (Object.hasOwn(digitish, c) ? digitish[c]! : c))
    .join('');
}

const hasConfusable = (text: string) => /[^0-9]/.test(text);

// ---- times ----------------------------------------------------------------------------------------------------

export type TimeRange = {
  readonly start: string;
  readonly end: string;
  readonly certainty: Certainty;
  readonly from: number;
  readonly to: number;
};

export const hourPattern = '(?:[0-9][0-9OolI|]?|[OolI|][0-9]|[lI|])';
export const minutePattern = '[0-9OolI|SB]{2}';
const clockWithColon = new RegExp(
  `(?<![A-Za-z0-9])(${hourPattern})\\s*([:.;])\\s*(${minutePattern})(?![0-9])(?:\\s*([AaPp])\\.?\\s*[Mm]\\b\\.?)?`,
  'g',
);
const clockWithoutColon = /(?<![A-Za-z0-9:.;])([0-9]{1,2})\s*([AaPp])\.?\s*[Mm]\b\.?/g;
const rangeSeparator = /^[\s~_.|,;‖]*(?:[-‐-―−]+|to|until|thru|through)?[\s~_.|,;‖]*$/i;

class Clock {
  constructor(
    readonly hour: number,
    readonly minute: number,
    readonly pm: boolean | null,
    readonly padded: boolean,
    readonly repaired: boolean,
    readonly from: number,
    readonly to: number,
  ) {}

  minutes(isPm: boolean): number {
    return ((this.hour % 12) + (isPm ? 12 : 0)) * 60 + this.minute;
  }
}

function clocks(text: string): Clock[] {
  const found: Clock[] = [];
  for (const m of text.matchAll(clockWithColon)) {
    const hourText = m[1]!;
    const minuteText = m[3]!;
    const hour = dartIntTryParse(fixDigits(hourText));
    const minute = dartIntTryParse(fixDigits(minuteText));
    if (hour === null || minute === null || minute > 59 || hour > 24) continue;
    const meridiem = m[4];
    // a dot or semicolon for the colon is only believed beside AM or PM: `5.50` is a price or a mark, not a time
    if (m[2] !== ':' && meridiem === undefined) continue;
    found.push(
      new Clock(
        hour,
        minute,
        meridiem === undefined ? null : dartToLowerCase(meridiem) === 'p',
        hourText.length === 2 && hourText.startsWith('0'),
        hasConfusable(hourText) || hasConfusable(minuteText),
        m.index,
        m.index + m[0].length,
      ),
    );
  }
  for (const m of text.matchAll(clockWithoutColon)) {
    const start = m.index;
    const end = start + m[0].length;
    if (found.some((c) => start < c.to && c.from < end)) continue;
    const hour = Number(m[1]);
    if (hour < 1 || hour > 12) continue;
    found.push(new Clock(hour, 0, dartToLowerCase(m[2]!) === 'p', false, false, start, end));
  }
  return dartSort(found, (a, b) => compareNum(a.from, b.from));
}

const hhmm = (minutes: number) =>
  `${String(truncDiv(minutes, 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export function findTimeRange(text: string): TimeRange | null {
  const cs = clocks(text);
  for (let i = 0; i + 1 < cs.length; i++) {
    const a = cs[i]!;
    const b = cs[i + 1]!;
    if (!rangeSeparator.test(text.substring(a.to, b.from))) continue;
    const range = resolve(a, b);
    if (range !== null) return range;
  }
  return null;
}

function resolve(a: Clock, b: Clock): TimeRange | null {
  let certainty: Certainty = a.repaired || b.repaired ? 'repaired' : 'exact';
  let start: number;
  let end: number;
  if (a.pm === null && b.pm === null) {
    const twentyFour = a.hour > 12 || b.hour > 12 || a.hour === 0 || b.hour === 0 || a.padded || b.padded;
    if (twentyFour) {
      start = a.hour * 60 + a.minute;
      end = b.hour * 60 + b.minute;
    } else {
      const schoolDayPm = (hour: number) => hour === 12 || hour < 8;
      start = a.minutes(schoolDayPm(a.hour));
      end = b.minutes(schoolDayPm(b.hour));
      certainty = 'guessed';
    }
  } else {
    let aPm = a.pm ?? b.pm!;
    let bPm = b.pm ?? a.pm!;
    if (a.hour < 1 || a.hour > 12 || b.hour < 1 || b.hour > 12) return null;
    if (a.pm === null && a.minutes(aPm) >= b.minutes(bPm)) aPm = !aPm;
    if (b.pm === null && b.minutes(bPm) <= a.minutes(aPm)) bPm = !bPm;
    if (a.pm === null || b.pm === null) certainty = orWorse(certainty, 'repaired');
    start = a.minutes(aPm);
    end = b.minutes(bPm);
  }
  const length = end - start;
  if (start < 0 || end >= 24 * 60 || length < 10 || length > 14 * 60) return null;
  return { start: hhmm(start), end: hhmm(end), certainty, from: a.from, to: b.to };
}

export const hasClock = (text: string) => clocks(text).length > 0;

export type LoneTime = { readonly time: string; readonly from: number; readonly to: number };

export function findLoneTime(text: string): LoneTime | null {
  const cs = clocks(text);
  if (cs.length !== 1) return null;
  const c = cs[0]!;
  const twentyFour = c.hour > 12 || c.hour === 0 || c.padded;
  if (c.pm === null && !twentyFour) {
    const pm = c.hour === 12 || c.hour < 8;
    return { time: hhmm(c.minutes(pm)), from: c.from, to: c.to };
  }
  if (c.pm !== null && (c.hour < 1 || c.hour > 12)) return null;
  const minutes = c.pm === null ? c.hour * 60 + c.minute : c.minutes(c.pm);
  if (minutes >= 24 * 60) return null;
  return { time: hhmm(minutes), from: c.from, to: c.to };
}

// ---- days -----------------------------------------------------------------------------------------------------

export type DaysMatch = {
  readonly days: readonly number[];
  readonly certainty: Certainty;
  readonly from: number;
  readonly to: number;
};

const dayNames: Record<string, number> = {
  monday: 0,
  mon: 0,
  tuesday: 1,
  tues: 1,
  tue: 1,
  wednesday: 2,
  wed: 2,
  thursday: 3,
  thurs: 3,
  thur: 3,
  thu: 3,
  friday: 4,
  fri: 4,
  saturday: 5,
  sat: 5,
  sunday: 6,
  sun: 6,
};
const dayCodePairs: Record<string, number> = { mo: 0, tu: 1, we: 2, th: 3, fr: 4, sa: 5, su: 6 };
const dayLetters: Record<string, number> = { M: 0, T: 1, W: 2, R: 3, F: 4, S: 5, U: 6 };
const misreadCodes: Record<string, number> = { m0: 0, tn: 3 };
// a day code whose first letter was lost: the second letters that belong to only one day
const lostFirstLetter: Record<string, number> = { o: 0, e: 2, h: 3, r: 4, a: 5 };

const lookup = (table: Record<string, number>, key: string) => (Object.hasOwn(table, key) ? table[key]! : null);

/** The days of a word are all letters or all pairs, so `MWE` was `MWF` and `MOWER` was `MOWEFR`. */
export const withFriday = (word: string) =>
  word.replace(/^(MT?U?W|TW)E$/, '$1F').replace(/^((?:TU)?(?:MO|WE)(?:TU|WE|TH)*)R$/, '$1FR');

function dayWord(raw: string): [number[], Certainty] | null {
  const read = raw.replace(/[.,;:]+$/, '');
  if (read === '' || read.length > 14) return null;
  const named = lookup(dayNames, dartToLowerCase(read));
  if (named !== null) return [[named], 'exact'];
  if (!/^[A-Za-z0]+$/.test(read)) return null;
  const word = withFriday(read);
  const upper = word === dartToUpperCase(word);
  const days: number[] = [];
  let certainty: Certainty = word === read ? 'exact' : 'guessed';
  let i = 0;
  while (i < word.length) {
    const pair = i + 1 < word.length ? dartToLowerCase(word.substring(i, i + 2)) : '';
    const code = lookup(dayCodePairs, pair);
    const ch = word[i]!;
    if (code !== null) {
      days.push(code);
      if (!upper && ch !== dartToUpperCase(ch)) certainty = 'guessed';
      i += 2;
    } else if (lookup(misreadCodes, pair) !== null) {
      days.push(misreadCodes[pair]!);
      certainty = orWorse(certainty, 'repaired');
      i += 2;
    } else if (lookup(dayLetters, ch) !== null) {
      days.push(dayLetters[ch]!);
      i += 1;
    } else if (i === word.length - 1 && days.length > 0 && lookup(lostFirstLetter, ch) !== null) {
      days.push(lostFirstLetter[ch]!);
      certainty = 'guessed';
      i += 1;
    } else {
      return null;
    }
  }
  if (new Set(days).size !== days.length) return null;
  return [days, certainty];
}

const shortDayNames = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function misreadShortName(word: string): [number[], Certainty] | null {
  if (word.length !== 3 || Object.hasOwn(dayNames, word)) return null;
  const near: number[] = [];
  for (let d = 0; d < 7; d++) {
    if (editDistance(word, shortDayNames[d]!) === 1) near.push(d);
  }
  return near.length === 1 ? [near, 'guessed'] : null;
}

type DayWord = { readonly text: string; readonly days: readonly number[]; readonly certainty: Certainty; readonly named: boolean };

function readDayWord(raw: string, afterName: boolean): DayWord | null {
  const text = raw.replace(/[.,;:]+$/, '');
  const lower = dartToLowerCase(text);
  // in a list of day names a word one letter off a short name is that name (`Mon, Wea, Fri`), not two codes
  const misread = afterName ? misreadShortName(lower) : null;
  const read = misread ?? dayWord(text);
  // the days of a word are in week order, or start with Sunday: the room `RM 120` is no Thursday
  if (read === null || !read[0].every((d, i, all) => i === 0 || d > all[i - 1]! || (i === 1 && all[0] === 6))) return null;
  return { text, days: read[0], certainty: read[1], named: misread !== null || Object.hasOwn(dayNames, lower) };
}

// a dash is a word of its own at the edge of a word
const wordSpan = /-|[^\s,/&•·●○◦▪▫■□|-](?:[^\s,/&•·●○◦▪▫■□|]*[^\s,/&•·●○◦▪▫■□|-])?/g;
const dayJoiner = /^(?:\s|,|\/|&|and)*$/i;
const barJoiner = /^\s*(?:[•·●○◦▪▫■□]|\|+)\s*$/;
const rangeJoiner = /^\s*(?:-|to|thru|through)\s*$/i;
const letterDays = /^(?:T[UuHhNn]|S[AaUu]|[MTWRFSU])+$/;
const pairDays = /^(?:(?:M[o0]|T[uhn]|We|Fr|S[au])+|(?:M[O0]|T[UHN]|WE|FR|S[AU])+)$/;

/**
 * Whether two day words side by side are one list. A list is in week order and written one way. `apart` is a name or a
 * room beside the days, like the teacher in `MO WF`, and null is no list, like the days of two columns.
 */
function asList(a: DayWord, gap: string, b: DayWord): 'list' | 'range' | 'unsure' | 'apart' | null {
  const inOrder = b.days[0]! > a.days.at(-1)!;
  if (rangeJoiner.test(gap)) return inOrder ? 'range' : 'apart';
  const barred = barJoiner.test(gap);
  if (!barred && !dayJoiner.test(gap)) return null;
  const oneEach = a.days.length + b.days.length === 2;
  const named = a.named && b.named;
  const letters = letterDays.test(a.text) && letterDays.test(b.text);
  const pairs = pairDays.test(a.text + b.text);
  const weekend = /^S[AaUu]$/.test(a.text) || /^S[AaUu]$/.test(b.text);
  if (barred) {
    if (!inOrder) return null;
    if (named || letters) return oneEach && !weekend ? 'list' : 'unsure';
    return oneEach && (pairs || a.named || a.text.length === 1) ? 'unsure' : null;
  }
  if (named) return 'list';
  if (!inOrder) return 'apart';
  if (/[/&]|and/i.test(gap) || ((letters || pairs) && oneEach && !weekend)) return 'list';
  return !letters && !pairs && !b.named && a.days.length === 1 && /^[A-Z]{2}$/.test(a.text) ? 'apart' : 'unsure';
}

const daySurnames = Object.keys({ ...dayNames, ...dayCodePairs }).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('|');

const capitals = '(?:MO|TU|WE|TH|FR|SA|SU)';
const twoDays = '(?:(?:M[oO]?|T[uUhH]?|W[eE]?|R|F[rR]?|S[aAuU]?)[\\s,/&]*){2}';
// before a comma, `AM`, `MWF`, `TuTh` and `Fri` are no surnames
const noSurname =
  '(?:[AaPp][Mm]|(?=[MTWRF]{2})M?T?W?R?F?|M?T?W?T[Hh]F?|(?:Mo|Tu|We|Th|Fr){2,}|(?:MO|TU|WE|TH|FR){2,}|F[Rr]|Fri|FRI|Wed|WED|Tues?|TUES?|Thu(?:rs?)?|THU(?:RS?)?)';

// a bar can be stuck to a name: `Tu, F.I`
const nameEnd = '(?![A-HJ-Za-km-z02-9]|[Il1][A-Za-z0-9])';

// People, like `SU, T.` and `Tu, F`, the building `E&MS` and the rooms `WE 120` and `R Carson Acad`. `M&W` is no name.
const nameLikeDays = new RegExp(
  [
    `(?:${wordSpan.source})(?:&(?:${wordSpan.source}))+`,
    `(?<![,/&]\\s?)\\b(?!${noSurname},)[A-Za-z]{2,},\\s?[A-Z]\\.(?:\\s?[A-Z]\\.)*${nameEnd}`,
    `(?<![,/&]\\s?)\\b(?!${noSurname},)[A-Z][A-Za-z],\\s?[A-Z](?!\\s?[A-Za-z0-9.,/&])`,
    `(?<=[,/&]\\s?)(?!(?:${noSurname}|${daySurnames}),)[A-Z][a-z]+,\\s?[A-Z]\\.(?:\\s?[A-Z]\\.)*${nameEnd}`,
    '(?<![A-Za-z0-9])[A-Z]\\.\\s?(?:S[Uu]|M[Oo])(?![A-Za-z0-9])',
    `(?<![A-Za-z0-9])(?:(?<!${capitals}[\\s,/&]+)${capitals}|S[AU]) [1-9][0-9]{2}[A-Z]?(?![A-Za-z0-9:.;])(?!\\s?[AaPp]\\.?[Mm])`,
    `(?<=(?:${twoDays}|[0-9](?:\\s?[AaPp]\\.?[Mm]\\.?)?)\\s*[•·●○◦▪▫■□|;:@]\\s*)(?:[MTWRFSU]|${capitals}) [0-9]{1,4}[A-Z]?(?![A-Za-z0-9:.;/])(?!\\s?[AaPp]\\.?[Mm])`,
    '(?<![A-Za-z0-9])R Carson',
    `(?<=[•·●○◦▪▫■□|;:@]\\s*)(?:[A-Z]\\.\\s+)*[A-Z]\\.?\\s+(?!(?:Staff|${daySurnames})\\b)[A-Z][a-z]+\\b`,
    '\\b[A-Z][a-z]+,\\s?[A-Z](?=\\s*[•·●○◦▪▫■□|;:@-])',
  ].join('|'),
  'g',
);

/** The text with each name that looks like days changed by `change`. */
export const changeNames = (text: string, change: (name: string) => string) =>
  text.replace(nameLikeDays, (name) => (name.split('&').every((part) => dayWord(part)) ? name : change(name)));

function dayLists(text: string): DaysMatch[] {
  const lists: { days: number[]; certainty: Certainty; from: number; to: number }[] = [];
  let last: DayWord | null = null;
  for (const m of text.matchAll(wordSpan)) {
    if (last !== null && /^(?:and|-|to|thru|through)$/i.test(m[0])) continue;
    const read = readDayWord(m[0], last?.named ?? false);
    const to = m.index + m[0].length;
    const list = lists.at(-1);
    const how = read && last && list ? asList(last, text.substring(list.to, m.index), read) : null;
    if (read && list && how && how !== 'apart') {
      if (how === 'range') for (let d = list.days.at(-1)! + 1; d < read.days[0]!; d++) list.days.push(d);
      list.days.push(...read.days);
      list.certainty = orWorse(list.certainty, how === 'list' ? read.certainty : 'guessed');
      list.to = to;
    } else if (read) {
      if (list && how === 'apart') list.certainty = 'guessed';
      lists.push({ days: [...read.days], certainty: how === 'apart' ? 'guessed' : read.certainty, from: m.index, to });
    }
    last = read;
  }
  return lists.filter((l) => new Set(l.days).size === l.days.length).map((l) => ({ ...l, days: dartSort(l.days, compareNum) }));
}

/** The lists of days in `text`, without the names in it that look like days. */
export const findDayLists = (text: string) => dayLists(changeNames(text, (name) => '_'.repeat(name.length)));

export type ReadDays = (text: string, near?: number | null) => DaysMatch | null;

const plainWord = /[^\s,/&•·●○◦▪▫■□|]+/g;

function plainDayLists(text: string): DaysMatch[] {
  const lists: DaysMatch[] = [];
  let list: { days: number[]; certainty: Certainty; from: number; to: number } | null = null;
  let named = false;
  for (const m of text.matchAll(plainWord)) {
    if (list && /^and$/i.test(m[0])) continue;
    if (list && !dayJoiner.test(text.slice(list.to, m.index))) list = null;
    if (!list) named = false;
    const bare = dartToLowerCase(m[0].replace(/[.,;:]+$/, ''));
    const read = (named ? misreadShortName(bare) : null) ?? dayWord(m[0]);
    if (!read) {
      list = null;
      continue;
    }
    if (!list) {
      list = { days: [], certainty: 'guessed', from: m.index, to: m.index };
      lists.push(list);
    }
    named ||= Object.hasOwn(dayNames, bare);
    list.days.push(...read[0]);
    list.to = m.index + m[0].length;
  }
  return lists.filter((l) => new Set(l.days).size === l.days.length).map((l) => ({ ...l, days: dartSort([...l.days], compareNum) }));
}

function nearest(lists: DaysMatch[], near?: number | null): DaysMatch | null {
  if (near == null || lists.length === 0) return lists[0] ?? null;
  const gap = (l: DaysMatch) => (near < l.from ? l.from - near : near > l.to ? near - l.to : 0);
  return lists.reduce((best, l) => (gap(l) < gap(best) ? l : best));
}

function printedList(text: string, list: DaysMatch): boolean {
  if (!/[•·●○◦▪▫■□|]/.test(text.slice(list.from, list.to))) return false;
  const before = text.slice(0, list.from);
  const after = text.slice(list.to);
  if (/(?<!\d[:.;])\b(?!(?:\d*[ap]m|lec|lecture)\b)[a-z0-9]+[.,:;]?\s+$/i.test(before)) return false;
  return !/^\s+(?!staff\b|\d{1,2}(?:[:.;]\d{2}|\s*[ap]m\b))[a-z0-9]/i.test(after);
}

// The weekday in `MoI Fr`, `TUE | THUl` or `Mo 1 We` has a bar beside it that was read as a letter, so the list lacks it.
function lacksDay(text: string, list: DaysMatch): boolean {
  const before = /([^\s,/&|]+)([\s,/&|]+[Il1\]])?[\s,/&|]+$/.exec(text.slice(Math.max(0, list.from - 20), list.from));
  const after = /^[\s,/&|]+(?:([Il1\]])[\s,/&|]+)?([^\s,/&|]+)/.exec(text.slice(list.to, list.to + 20));
  const days = (word = '', bar?: string) => {
    const bare = word.replace(/[Il1\]](?![Il1\]])/g, '');
    return ((bar || bare !== word) && /^[A-Za-z]+$/.test(bare) ? dayWord(bare)?.[0] : null) ?? [];
  };
  const next = days(after?.[2], after?.[1])[0] ?? 0;
  return (days(before?.[1], before?.[2]).at(-1) ?? 7) < list.days[0]! || (next < 5 && next > list.days.at(-1)!);
}

export function findDays(text: string, near?: number | null): DaysMatch | null {
  const first = nearest(findDayLists(text), near);
  const plain = nearest(plainDayLists(text), near);
  if (!first) return plain;
  if (plain && plain.days.every((day) => first.days.includes(day)) && !lacksDay(text, first)) {
    if (first.days.length === plain.days.length || printedList(text, first)) return first;
  }
  return { ...first, certainty: 'guessed' };
}

/** How a page prints its days, if any of them tells: `MO` and `FR` are codes, `MON` and `FRI` are names. */
export type DayStyle = 'codes' | 'names' | null;

// Friday is `FR` beside `MO`, and `TUE` is mostly a name
const keepsE = /MO|^TUE/;
const afterMo = /(?<![A-Za-z])MO(?:\s|,|\/|&|and\b)*$/;
const nextWord = /^(?:\s|,|\/|&|and\b)+([^\s,/&]+)/i;

// the text with the E of its day codes as an F, where a Friday can stand: once in a list, and not before an earlier day
function withF(text: string, keepWe = false): string {
  let listEnd = -1;
  return text.replace(wordSpan, (word, at: number) => {
    const f = word.replace('E', 'F');
    const days = dayWord(f)?.[0];
    if (f === word || !days || keepsE.test(word) || afterMo.test(text.slice(0, at)) || (keepWe && /^(?:TU)?WE/.test(word))) return word;
    const next = nextWord.exec(text.substring(at + word.length))?.[1] ?? '';
    const after = dayWord(next)?.[0][0] ?? dayWord(next.replace('E', 'F'))?.[0].find((d) => d < 4) ?? 5;
    const inOrder = [...days, after].every((d, i, all) => i === 0 || d > all[i - 1]!);
    if (!inOrder || (listEnd >= 0 && dayJoiner.test(text.substring(listEnd, at)))) return word;
    listEnd = at + word.length;
    return f;
  });
}

export function possibleFriday(text: string, style: DayStyle, match?: DaysMatch): string | null {
  for (const m of text.matchAll(wordSpan)) {
    const word = m[0].replace(/[.,;:]+$/, '');
    if (word.length > 14 || !word.includes('E')) continue;
    if (match) {
      const end = m.index + m[0].length;
      const gap = end <= match.from ? text.slice(end, match.from) : text.slice(match.to, m.index);
      if (!dayJoiner.test(gap)) continue;
    }
    if (Object.hasOwn(dayNames, dartToLowerCase(word)) && (word !== 'TUE' || style === 'names')) continue;
    for (let i = word.indexOf('E'); i >= 0; i = word.indexOf('E', i + 1)) {
      if (dayWord(word.slice(0, i) + 'F' + word.slice(i + 1))) {
        const at = m.index + i;
        return text.slice(0, at) + 'F' + text.slice(at + 1);
      }
    }
  }
  return null;
}

export function findDaysWithLostF(text: string, near: number | null | undefined, style: DayStyle): DaysMatch | null {
  const asRead = findDays(text, near);
  const asF = findDays(withF(text), near);
  const same = asF && asRead && String(asF.days) === String(asRead.days);
  const best = same
    ? { ...asRead, certainty: orWorse(asRead.certainty, asF.certainty) }
    : ((style ? findDays(withF(text, true), near) : asF) ?? asRead);
  return best && (!same || (!best.days.includes(4) && possibleFriday(text, style, best))) ? { ...best, certainty: 'guessed' } : best;
}

// ---- courses, sections, components ----------------------------------------------------------------------

export type CourseMatch = {
  readonly code: string;
  readonly certainty: Certainty;
  readonly from: number;
  readonly to: number;
};

const courseCode = /(?<![A-Za-z0-9])([A-Z][A-Z&]{1,4})\s?([0-9]{1,3}[A-Z]{0,2})(?![A-Za-z0-9])/;
const numberEndingInO = /^([0-9]{1,2})(O{1,2})$/;
const courseCodeMisread = /^\s*(?!FRI\b)([A-Z]{2,5}?)\s?([OIl]{1,3})(?![A-Za-z0-9])/;

// the subjects in UCSC's catalog and in the class search of 2025 to 2027
const subjects = new Set(
  (
    'AM ANCS ANTH APLX ARBC ART ARTG ASTR BIOC BIOE BIOL BME CHEM CHIN CLNI CMMU CMPM COWL CRES CRSN CRWN CSE CSP CT DANM EART ECE ECON EDUC ENVS ' +
    'ESCI FIL FILM FMST FREN GAME GCH GERM GIST GRAD GREE HAVC HCI HEBR HIS HISC HTEC HUMN ITAL JAPN JRLC JWST KRSG LAAD LALS LATN LGST LING LIT ' +
    'MATH MERR METX MSE MUSC NLP OAKS OCEA PBS PERS PHIL PHYE PHYS POLI PRTR PSYC PUNJ SCIC SOCD SOCY SPAN SPHS STAT STEV THEA TIM UCDC VAST WRIT ' +
    'YIDD'
  ).split(' '),
);

/** Whether UCSC has the subject of a course code. */
export const isSubject = (code: string) => subjects.has(code.split(' ')[0]!);

export function findCourse(text: string): CourseMatch | null {
  const m = courseCode.exec(text);
  if (m !== null) {
    const to = m.index + m[0].length;
    // no course number ends in the letter O, so `2O` is `20`
    const zeros = numberEndingInO.exec(m[2]!);
    if (zeros !== null) {
      return { code: `${m[1]} ${zeros[1]}${'0'.repeat(zeros[2]!.length)}`, certainty: 'repaired', from: m.index, to };
    }
    return { code: `${m[1]} ${m[2]}`, certainty: 'exact', from: m.index, to };
  }
  // `BIOLI`: a capital I read at the end is really the digit 1, as in `BIOL 1`
  const misread = courseCodeMisread.exec(text);
  const number = misread === null ? null : dartIntTryParse(fixDigits(misread[2]!));
  if (misread === null || number === null || number < 1) return null;
  return { code: `${misread[1]} ${number}`, certainty: 'guessed', from: misread.index, to: misread.index + misread[0].length };
}

const components: [string, string][] = [
  ['lecture', 'Lecture'],
  ['lec', 'Lecture'],
  ['lect', 'Lecture'],
  ['discussion', 'Discussion'],
  ['disc', 'Discussion'],
  ['dis', 'Discussion'],
  ['laboratory', 'Laboratory'],
  ['lab', 'Laboratory'],
  ['seminar', 'Seminar'],
  ['sem', 'Seminar'],
  ['studio', 'Studio'],
  ['tutorial', 'Tutorial'],
  ['recitation', 'Recitation'],
];
const componentOf = new Map(components);

export function findComponent(text: string): string | null {
  for (const m of text.matchAll(/[A-Za-z]+/g)) {
    const component = componentOf.get(dartToLowerCase(m[0]));
    if (component !== undefined) return component;
  }
  return null;
}

export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i, ...new Array<number>(b.length).fill(0)];
    for (let j = 1; j <= b.length; j++) {
      const change = previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      row[j] = [change, previous[j]! + 1, row[j - 1]! + 1].reduce((x, y) => (x < y ? x : y));
    }
    previous = row;
  }
  return previous[b.length]!;
}

export function closestComponent(cell: string): string | null {
  const word = dartToLowerCase(dartTrim(cell));
  if (word.length < 3) return null;
  const exact = componentOf.get(word);
  if (exact !== undefined) return exact;
  let best: string | null = null;
  let bestDistance = 3;
  for (const [key, value] of componentOf) {
    if (key.length < 6) continue;
    const distance = editDistance(word, key);
    if (distance < bestDistance && distance <= truncDiv(key.length, 4)) {
      best = value;
      bestDistance = distance;
    }
  }
  return best;
}

export function courseStatus(words: Iterable<string>): string {
  for (const raw of words) {
    const w = dartToLowerCase(raw).replace(/[^a-z]/g, '');
    if (w.length < 4) continue;
    if (w === 'wait' || w === 'waiting' || (w.length >= 8 && editDistance(w, 'waitlisted') <= 1)) return 'waitlisted';
    if (w.length >= 6 && editDistance(w, 'dropped') <= 1) return 'dropped';
    if (w !== 'enroll' && w.length >= 6 && editDistance(w, 'enrolled') <= 2) return 'enrolled';
  }
  return 'enrolled';
}

export function sectionOfCell(cell: string): string | null {
  // a stray O or 0 in front (`O01A`) is noise
  const m = /^(?:[Oo0](?=[0-9OoQDIl|]{2}[A-Za-z]$))?([0-9OoQDIl|]{2})([A-Za-z]?)$/.exec(dartTrim(cell));
  if (m === null) return null;
  const digits = fixDigits(m[1]!);
  return dartIntTryParse(digits) === null ? null : `${digits}${dartToUpperCase(m[2]!)}`;
}

const sectionThenComponent = /(?<![A-Za-z0-9])(\d{2}[A-Z]?)\s*[-/]\s*([A-Za-z]{3,10})\b/g;
const componentThenSection = /\b([A-Za-z]{3,10})\s*[-/]?\s*(\d{2}[A-Z]?)(?![0-9:.])/g;

export function findSectionAndComponent(text: string): { section: string; component: string } | null {
  for (const m of text.matchAll(sectionThenComponent)) {
    const component = componentOf.get(dartToLowerCase(m[2]!));
    if (component !== undefined) return { section: m[1]!, component };
  }
  for (const m of text.matchAll(componentThenSection)) {
    const component = componentOf.get(dartToLowerCase(m[1]!));
    if (component !== undefined) return { section: m[2]!, component };
  }
  return null;
}

export function findSection(text: string): string | null {
  const m = /(?:\bsec(?:tion)?\.?\s*|\()(\d{2}[A-Z]?)\b/i.exec(text);
  return m === null ? null : dartToUpperCase(m[1]!);
}

// ---- dates ---------------------------------------------------------------------------------------------------

const usDate = /(?<![0-9])([0-9OolI|]{1,2})\s*[/\\]\s*([0-9OolI|]{1,2})\s*[/\\]\s*([0-9OolI|SB]{4})(?![0-9])/g;

export function findDates(text: string): string[] {
  const dates: string[] = [];
  for (const m of text.matchAll(usDate)) {
    const month = dartIntTryParse(fixDigits(m[1]!));
    const day = dartIntTryParse(fixDigits(m[2]!));
    const year = dartIntTryParse(fixDigits(m[3]!));
    if (month === null || day === null || year === null || month < 1 || month > 12 || day < 1 || day > 31) continue;
    if (year < 2000 || year > 2100) continue;
    if (new Date(utcMs(year, month, day)).getUTCMonth() + 1 !== month) continue;
    dates.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return dates;
}

// ---- rooms ---------------------------------------------------------------------------------------------------

const glyph = /^(?:[•·●○◦▪▫■□*@>▶►|.+«»-]+|e¢?|[OQ0@])\s+(?=[A-Za-z0-9])/;
const label = /^(?:room|rm|location|loc|where|building)\s*:\s*/i;
const lostL = /(?<=[A-Za-z])I(?=[a-z])/g;
const lostLInWord = /\b(?:Cirm|Bidg)\b/g;

export function cleanRoom(text: string): string {
  // an I between letters is an l the phone could not tell from it: `CIrm` is `Clrm`, and `Bidg` is `Bldg`
  let room = normalizeText(text.replaceAll('‖', ' '))
    .replace(lostL, 'l')
    .replace(lostLInWord, (w) => (w === 'Cirm' ? 'Clrm' : 'Bldg'));
  room = room.replace(glyph, '').replace(label, '');
  room = dartTrim(room.replace(/[\s,;:|.-]+$/, ''));
  return room.startsWith('(') && room.endsWith(')') ? dartTrim(room.substring(1, room.length - 1)) : room;
}

const online = /^(?:(?:online|remote|zoom|asynchronous|async)\b|web$)/i;
const tba = /^(?:tba|tbd|to be announced|no room)$/i;

export const isNoRoom = (text: string) => online.test(dartTrim(text)) || tba.test(dartTrim(text));
export const beginsNoRoom = (text: string) => /^(?:online|remote|zoom|async|web|tba|tbd|to be announced|no room)/i.test(text);

const placeWord = /\b(?:hall|auditorium|theat(?:er|re)|library|center|centre|commons|gym|gymnasium|annex|building|bldg)\b/i;

export function looksLikeRoom(text: string): boolean {
  const room = cleanRoom(text);
  if (room === '' || room.length > 44) return false;
  if (isNoRoom(room)) return true;
  if (hasClock(room) || findDates(room).length > 0) return false;
  if (!/[A-Za-z]{2}/.test(room)) return false;
  return /[0-9]/.test(room) || (room.includes(' ') && placeWord.test(room));
}
