import { readLines } from './block-reader';
import { findCourse, findDays, findTimeRange, hasClock, isNoRoom, isSubject } from './fields';
import { Token, VisualLine, visualLines } from './layout';
import { RawRow } from './raw-row';
import { Box } from './recognized-text';
import { withSeparators } from './separators';

const dayCodes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const hourOnly = /^\d{1,2}(?::00)? ?[ap]m$/i;
const homework = /\b(?:hw|homework|due|quiz|exam|midterm|final|project|essay|paper|assignment|pset|problem set|study|reading)\s?\d*\b/i;
const roomNumber = /^[A-Z]?\d{1,4}[A-Z]?$/;

type Week = {
  readonly bottom: number;
  /** the left edge of Monday's column */
  readonly left: number;
  /** every place for it that cuts as few words */
  readonly places: readonly number[];
  readonly width: number;
  readonly named: ReadonlySet<number>;
};

/** The words without the hours at the left of the page. */
function withoutHours(tokens: readonly Token[], h: number): readonly Token[] {
  const text = new Map<number, Token[]>();
  for (const t of tokens) text.set(t.line, [...(text.get(t.line) ?? []), t]);
  const edge = Math.min(...tokens.map((t) => t.left));
  const hours = [...text.values()].filter((line) => line[0]!.left < edge + 3 * h && hourOnly.test(line.map((t) => t.text).join(' ')));
  const right = hours.length < 3 ? edge : Math.max(...hours.flat().map((t) => t.right));
  for (const line of text.values()) {
    if (line.length < 2 || line[0]!.box.centerX >= right) continue;
    const code = line.slice(0, 2).map((t) => t.text).join(' ');
    const course = findCourse(code);
    if (course?.certainty !== 'exact' || course.from !== 0 || course.to !== code.length || !isSubject(course.code)) continue;
    const top = Math.min(...line.map((t) => t.top));
    const bottom = Math.max(...line.map((t) => t.bottom));
    if (hours.some(([hour]) => hour!.top > top && hour!.top <= bottom + 6 * h)) return tokens;
  }
  return tokens.filter((t) => t.box.centerX > right);
}

/** The names of the days side by side, each in its own column. Two of them are enough to find the columns. */
function findWeek(lines: readonly VisualLine[], tokens: readonly Token[], h: number): Week | null {
  for (const line of lines) {
    const names = line.tokens.flatMap((t) => {
      const days = findDays(t.text)?.days ?? [];
      return days.length === 1 ? [{ day: days[0]!, center: t.box.centerX, left: t.left, right: t.right }] : [];
    });
    if (names[0]?.day === 5 && names.some((n) => n.day < 5)) names[0].day = -2;
    const sunday = names[names[0]?.day === -2 ? 1 : 0];
    if (sunday?.day === 6) sunday.day = -1;
    if (names.length < 2) continue;
    const first = names[0]!;
    const last = names[names.length - 1]!;
    const span = last.day - first.day;
    if (span <= 0) continue;
    // Left, centered and right aligned names have different widths. Use the
    // alignment whose corresponding edges are most evenly spaced.
    const alignments = ['center', 'left', 'right'] as const;
    const fit = alignments.map((key) => {
      const width = (last[key] - first[key]) / span;
      const error = Math.max(...names.map((n) => Math.abs(n[key] - first[key] - (n.day - first.day) * width)));
      return { width, error, key };
    });
    const { width, key, error } = fit.reduce((a, b) => b.error < a.error ? b : a);
    if (names.some((n) => Math.abs(n.center - first.center - (n.day - first.day) * width) > width / 4)) continue;

    // Project every column onto Monday. Between consecutive word edges the
    // cut count is constant. Include exact contacts and both sides of a center.
    const low = Math.max(...names.map((n) => n.right - (n.day + 1) * width));
    const high = Math.min(...names.map((n) => n.left - n.day * width));
    if (low > high) continue;
    const below = tokens.filter((t) => t.top > line.bottom);
    // A continuous course title wider than a day is a list, even when
    // a divider could pass through the space between two of its words.
    const tooWide = lines.some((l) => l.top > line.bottom && l.right - l.left > width &&
      l.tokens.every((t, i) => !i || t.left - l.tokens[i - 1]!.right < h) && !hasClock(l.text) && findCourse(l.text));
    if (tooWide) continue;
    // An all-day banner can span many days. Keep it in the page count
    // without letting its word breaks move the day boundaries.
    const banners = new Set(lines.filter((l) => l.top > line.bottom).flatMap((l) =>
      lineParts(l, h).flatMap((part) => part.right - part.left > width ? part.tokens : [])));
    const voters = below.filter((t) => !banners.has(t));
    const cut = (left: number) => voters.filter((t) => t.box.centerX >= left + first.day * width &&
      t.box.centerX < left + (Math.max(last.day, 4) + 1) * width && Math.floor((t.left - left) / width) !== Math.floor((t.right - left) / width)).length;
    const project = (x: number) => x - Math.floor((x - low) / width) * width;
    const points = [...new Set([low, high, ...voters.flatMap((t) => [t.left, t.right, t.box.centerX].map(project).filter((x) => x <= high))])].sort((a, b) => a - b);
    const steps = [0, -1, 1, -2, 2];
    const preferred = [first.center - width / 2, first.left - h / 2].flatMap((edge) => steps.map((step) => edge - first.day * width + (step * h) / 4));
    const edges = [...(key === 'right' && error < 0.1 * h ? [low] : []), ...preferred.filter((x) => x >= low && x <= high), ...points, ...points.slice(1).map((x, i) => (x + points[i]!) / 2)];
    let left = edges.reduce((best, edge) => (cut(edge) < cut(best) ? edge : best));
    const places = edges.filter((edge) => cut(edge) === cut(left));
    // A tied grid can leave the first course entirely outside the week.
    const firstCourse = Math.min(...lines.filter((l) => l.top > line.bottom && findCourse(l.text)).map((l) => l.left));
    if (firstCourse < left + first.day * width) {
      const inside = places.filter((edge) => edge + first.day * width <= firstCourse);
      if (inside.length) left = Math.max(...inside);
    }
    if (cut(left) <= below.length / 20) return { bottom: line.bottom, left, places, width, named: new Set(names.map((n) => n.day)) };
  }
  return null;
}

/** A calendar writes `6 - 8pm` for `6:00 - 8:00pm`. */
function withMinutes(line: VisualLine): VisualLine {
  if (!/^\d{1,2} ?- ?\d{1,2}(?::\d{2})? ?[ap]m\b/i.test(line.text)) return line;
  const hour = line.tokens[0]!;
  return new VisualLine([
    new Token(hour.text.replace(/^\d+/, '$&:00'), hour.box, hour.confidence, hour.source, hour.line),
    ...line.tokens.slice(1),
  ]);
}

/** The words of `next` after the ones of `line`, as if there was space for them. */
function joined(line: VisualLine, next: VisualLine, h: number): VisualLine {
  const dx = line.right + 0.4 * h - next.left;
  const dy = line.centerY - next.centerY;
  const moved = (t: Token) => new Token(t.text, new Box(t.left + dx, t.top + dy, t.right + dx, t.bottom + dy), t.confidence, t.source, t.line);
  return new VisualLine([...line.tokens, ...next.tokens.map(moved)]);
}

/** The line without its last character. */
function withoutEnd(line: VisualLine): VisualLine {
  const last = line.tokens[line.tokens.length - 1]!;
  const rest = last.text.slice(0, -1);
  return new VisualLine([
    ...line.tokens.slice(0, -1),
    ...(rest ? [new Token(rest, last.box, last.confidence, last.source, last.line)] : []),
  ]);
}

/** Puts a time and a room that go on in the next line of a narrow column in one line. */
function unwrap(lines: readonly VisualLine[], h: number): VisualLine[] {
  const out: VisualLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const after = lines[i + 1]?.text ?? '';
    if (/^[A-Z&]{2,5}$/.test(line.text) && isSubject(line.text) && /^\d{1,3}[A-Z]{0,2}$/.test(after)) {
      out.push(joined(line, lines[++i]!, h));
      continue;
    }
    // the edge of the block is read as a character after the dash
    if (/[-–] ?[1Il|]$/.test(line.text) && hasClock(after)) line = withoutEnd(line);
    const goesOn = /^[ap]m$/i.test(after) || (findTimeRange(line.text) === null && findTimeRange(`${line.text} ${after}`) !== null);
    if (hasClock(line.text) && goesOn && !findTimeRange(after)) line = joined(line, lines[++i]!, h);
    const range = findTimeRange(line.text);
    if (range && /[a-z]/i.test(line.text.slice(range.to)) && roomNumber.test(lines[i + 1]?.text ?? '')) {
      line = joined(line, lines[++i]!, h);
    }
    const above = out[out.length - 1];
    const isRoom = above !== undefined && findTimeRange(above.text) !== null && !hasClock(line.text) && !isNoRoom(line.text);
    for (let more = 0; isRoom && more < 2; more++) {
      const l = lines[i + 1];
      if (l === undefined || hasClock(l.text) || (/\d/.test(line.text) ? !roomNumber.test(l.text) : findCourse(l.text) !== null)) break;
      line = joined(line, l, h);
      i++;
    }
    out.push(line);
  }
  return out;
}

/** The lines of each block: a line belongs to the lines right above it. Two blocks at the same time stand beside each other. */
function lineParts(line: VisualLine, h: number): VisualLine[] {
  const ends = [...line.tokens.keys()].filter((i) => i > 0 && line.tokens[i]!.left - line.tokens[i - 1]!.right > 1.2 * h);
  return [0, ...ends].map((from, k) => new VisualLine(line.tokens.slice(from, ends[k])));
}

function blocksOf(lines: readonly VisualLine[], h: number): VisualLine[][] {
  const blocks: VisualLine[][] = [];
  for (const line of lines) {
    for (const part of lineParts(line, h)) {
      const block = blocks.find((b) => b.some((l) => part.top - l.bottom < 1.8 * h && part.left < l.right && l.left < part.right));
      if (block) block.push(part);
      else blocks.push([part]);
    }
  }
  return blocks;
}

/** Reads blocks with the course, time and room of a class each. */
function readBlocks(words: readonly Token[], h: number, notes: string[], readsFAsE: boolean): RawRow[] {
  return blocksOf(visualLines(words, h), h).flatMap((block) => {
    const lines = unwrap(withSeparators(block).map(withMinutes), h);
    const read = readLines(lines, h, notes, readsFAsE);
    for (const row of read) {
      const room = row.cells.get('room');
      if (room?.startsWith(',')) row.cells.set('room', room.slice(1).trimStart());
    }
    const seen = new Set(read.flatMap((row) => row.tokens));
    for (const line of lines) {
      if (line.tokens.some((t) => seen.has(t)) || findCourse(line.text) === null) continue;
      const row = new RawRow('lines');
      row.cells.set('course', line.text);
      row.tokens.push(...line.tokens);
      read.push(row);
    }
    return read;
  });
}
function startsWithDay(text: string, words: string[]) {
  const first = words[0];
  if (!first || first.length < 2) return undefined;
  if (first.length === 2 && words.length > 1 && !/^[a-z]{2}\.?\s*[-:(|]/i.test(text)) return undefined;
  return singleDay(first);
}


// An incomplete second heading can still rule out the day printed above it.
function changedDay(words: Token[], h: number, day: number) {
  for (const line of visualLines(words, h)) {
    for (const part of headingParts(line, h)) {
      const next = startsWithDay(part.text, headingWords(part.text));
      if (next !== undefined && next !== day) return part.top
    }
  }
  return Infinity
}

function headingWords(text: string) {
  return text.toUpperCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^A-Z0-9&+/]/g, ' ').replace(/\b(?:class|classes|today|day|schedule)\b/gi, ' ')
    .split(/\s+/).filter((w) => /[A-Z]/.test(w) && !/^(?:\d{1,4}(?:st|nd|rd|th)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i.test(w))
    .flatMap((w) => w.split(/[&+/]/)).filter((w) => /[A-Z]/.test(w))
}

function singleDay(name: string) {
  const days = name === 'S' ? [5] : findDays(name)?.days
  return days?.length === 1 ? days[0] : undefined
}

function headingParts(line: VisualLine, h: number) {
  return lineParts(line, h).flatMap(({ tokens }) => {
    const cuts = [...tokens.keys()].filter((i) => i &&
      (tokens[i]!.left - tokens[i - 1]!.right > 0.6 * h || /\d(?:st|nd|rd|th)?[,.]?$/i.test(tokens[i - 1]!.text)) &&
      /^(?:mon|tue|wed|thu|fri|sat|sun)/i.test(tokens[i]!.text))
    return [0, ...cuts].map((start, i) => new VisualLine(tokens.slice(start, cuts[i])))
  })
}

/**
 * Reads a week view: a column for each day, with a block for each class. With only the hours at the left, the classes
 * have no days.
 */
export function readWeek(all: readonly Token[], h: number, notes: string[], pageWidth: number, readsFAsE = false): RawRow[] {
  const tokens = withoutHours(all, h);
  const lines = visualLines(tokens, h);
  const candidates = lines.flatMap((line) => {
    const names = []
    const remarks = [];
    let note = false
    let detail = false
    if (hasClock(line.text)) return []
    for (const part of headingParts(line, h)) {
      const text = part.text
      if (findCourse(text)) return []
      const words = headingWords(text)
      if (!words.length) continue
      const name = words.join('/')
      const days = words.map(singleDay)
      const weekend = days.length > 1 && days.every((d) => d === 5 || d === 6)
      if (!weekend && (words.length !== 1 || days[0] === undefined)) {
        const heading = startsWithDay(text, words);
        if (heading !== undefined) {
          remarks.push({ name: words[0]!, day: heading, weekend: false, left: part.left, right: part.right, center: (part.left + part.right) / 2 });
          continue;
        }
        const day = findDays(text)
        if (/\d/.test(text) || (day && day.certainty !== 'guessed')) detail = true
        note = true
        continue
      }
      names.push({ name, day: weekend ? -1 : days[0]!, weekend, left: part.left, right: part.right, center: (part.left + part.right) / 2 })
    }
    if (names.length && remarks.length) {
      names.push(...remarks);
      names.sort((a, b) => a.left - b.left);
    }
    if (detail && names.filter((n) => !n.weekend).length < 2) return []
    return names.length ? [{ line, names, optional: note && names.length === 1 && names[0]!.name.length === 1 }] : []
  })
  const fullWeek = candidates.some((b) => b.names.length >= 5)
  // the last letter of a cut time is no name
  const spelled = candidates.some((b) => b.names.length > 3 && b.names.every((n) => n.name.length > 1));
  let bands = candidates.filter((b) => !fullWeek || !b.names.every((n) => n.weekend)).filter((b) => !spelled || b.names.length > 1 || b.names[0]!.name.length > 1).filter(({ names }, i) => names.length > 1 || /^[TS]$/.test(names[0]!.name) ||
    !candidates.some((b, j) => (j < i || b.names.length > 1) && b.names.some((n) => n.day === names[0]!.day)));
  type Name = (typeof bands)[number]['names'][number];
  const resolve = (labels: Name[]) => {
    const list = labels.filter((n) => !n.weekend)
    const columnOrder = list.slice().sort((a, b) => Math.abs(a.left - b.left) <= 1.5 * h ? 0 : a.left - b.left);
    for (const order of [list, columnOrder]) {
      const chosen: number[] = [];
      for (const [i, n] of order.entries()) {
        const options = n.name === 'T' ? [1, 3] : n.name === 'S' ? (i ? [5, 6] : [-1]) : [!i && n.day === 6 ? -1 : n.day];
        const value = options.find((d) => d > (chosen.at(-1) ?? -2));
        if (value === undefined) break;
        chosen.push(value);
      }
      if (chosen.length === list.length) {
        order.forEach((n, i) => { n.day = (chosen[i]! + 7) % 7; });
        return true;
      }
    }
    return false;
  };
  if (!resolve(bands.flatMap((b) => b.names))) {
    const sure = bands.filter((b) => !b.optional);
    if (sure.length < 2) bands = sure;
    else for (const b of bands) if (b.optional) b.names[0]!.day = -1;
    if (!resolve(sure.flatMap((b) => b.names))) {
      for (const { names } of sure) for (const n of names) if (/^[TS]$/.test(n.name)) n.day = -1;
    }
  }
  const names = bands.flatMap((b) => b.names);
  if (bands.length < 2 || names.length < 3) {
    return singleWeek(tokens, h, notes, tokens.length < all.length, pageWidth, readsFAsE);
  }

  // Estimate the common columns without assuming the days run across the page.
  const fits = (['left', 'center', 'right'] as const).map((key) => {
    const places: number[] = [];
    let error = 0;
    for (const x of names.map((n) => n[key]).sort((a, b) => a - b)) {
      const last = places.at(-1);
      if (last === undefined || x - last > 1.5 * h) places.push(x);
      else error += x - last;
    }
    const width = Math.min(...places.slice(1).map((x, i) => x - places[i]!));
    return { key, places, width, error };
  });
  const fit = fits.sort((a, b) => a.places.length - b.places.length || a.error - b.error)[0]!;
  const { width, key } = fit;
  const column = (x: number) => Math.round((x - fit.places[0]!) / width);
  const known = names.filter((n) => n.day >= 0);
  if (new Set(known.map((n) => n.day)).size !== known.length) {
    if (known.every((n) => known.every((other) => column(n[key]) !== column(other[key]) || n.day === other.day))) {
      return singleWeek(tokens, h, notes, tokens.length < all.length, pageWidth, readsFAsE);
    }
    for (const n of names) n.day = -1;
  }
  const content = tokens.filter((t) => t.top > bands[0]!.line.bottom && !bands.some((b) => b.line.tokens.includes(t)));
  const low = Math.max(...names.map((n) => n.right - (column(n[key]) + 1) * width));
  const high = Math.min(...names.map((n) => n.left - column(n[key]) * width));
  const cut = (left: number) => content.filter((t) => Math.floor((t.left - left) / width) !== Math.floor((t.right - left) / width)).length;
  const project = (x: number) => x - Math.floor((x - low) / width) * width;
  const origins = [key === 'center' ? fit.places[0]! - width / 2 : high, low, high,
    ...content.flatMap((t) => [project(t.left), project(t.right)])].filter((x) => x >= low && x <= high);
  const runs = visualLines(content, h).flatMap((line) => lineParts(line, h));
  const crossed = (left: number) => runs.filter((part) => part.left < left ||
    Math.floor((part.left - left) / width) !== Math.floor((part.right - left) / width)).length;
  const left = origins.sort((a, b) => cut(a) - cut(b) || crossed(a) - crossed(b))[0];
  const stacked = bands[0]!.names.length >= 5;
  const above = tokens.filter((t) => t.bottom < bands[0]!.line.top);
  const early = readBlocks(above, h, [], readsFAsE).filter((row) =>
    findCourse(row.cells.get('course') ?? '') && findTimeRange(row.cells.get('daysTimes') ?? ''));
  for (const row of early) {
    row.cells.delete('days');
    row.unsure = true;
  }
  const scheduled = bands.flatMap(({ line, names: labels }, i) => {
    const bottom = bands[i + 1]?.line.top ?? Infinity;
    if (left === undefined || !Number.isFinite(width) || cut(left) > content.length / 20) {
      const part = tokens.filter((t) => t.box.centerY >= line.top && t.box.centerY < bottom);
      const rows = singleWeek(part, h, notes, true, pageWidth, readsFAsE);
      return rows.length ? rows : readBlocks(part.filter((t) => t.top > line.bottom), h, notes, readsFAsE);
    }
    const part = content.filter((t) => {
      if (t.top <= line.bottom) return false;
      const index = Math.floor((t.box.centerX - left) / width);
      const here = (n: Name) => column(n[key]) === index;
      if (!stacked) {
        const next = bands[i + 1];
        return !next || t.box.centerY < bottom || (t.top <= next.line.bottom && !next.names.some(here));
      }
      if (i && !labels.some(here)) return false;
      return !bands.slice(i + 1).some((b) => b.line.top <= t.box.centerY && b.names.some(here));
    });
    const boxes = new Map<number, Token[]>();
    for (const t of part) {
      if (t.top <= line.bottom) continue;
      const index = Math.floor((t.box.centerX - left) / width);
      const box = boxes.get(index) ?? [];
      box.push(t);
      boxes.set(index, box);
    }
    return [...boxes].flatMap(([index, box]) => {
      const label = labels.find((n) => column(n[key]) === index);
      const rows = readBlocks(box, h, notes, readsFAsE);
      const until = label && !fullWeek ? changedDay(box, h, label.day) : Infinity
      for (const row of rows) {
        if (label && label.day >= 0 && row.tokens[0]!.top < until) row.cells.set('days', dayCodes[label.day]!);
        else row.cells.delete('days');
      }
      return rows;
    });
  });
  return [...early, ...scheduled];
}

function singleWeek(tokens: readonly Token[], h: number, notes: string[], hasHours: boolean, pageWidth: number, readsFAsE: boolean): RawRow[] {
  const week = findWeek(visualLines(tokens, h), tokens, h);
  if (week === null) return hasHours ? readBlocks(tokens, h, notes, readsFAsE) : [];
  const rows: RawRow[] = [];
  const days = new Set<number>();
  const lost = new Set<string>();
  const codeOf = (row: RawRow) => findCourse(row.cells.get('course') ?? '')?.code ?? '';
  const hasTime = (row: RawRow) => findTimeRange(row.cells.get('daysTimes') ?? '') !== null;
  for (let day = -2; day < 7; day++) {
    // a weekday whose name was not read has a column too
    if (!week.named.has(day) && (day < 0 || day > 4)) continue;
    const left = week.left + day * week.width;
    const words = tokens.filter((t) => t.box.centerY > week.bottom && t.box.centerX >= left && t.box.centerX < left + week.width);
    const until = week.named.size < 5 ? changedDay(words, h, (day + 7) % 7) : Infinity
    const blocks = readBlocks(words, h, notes, readsFAsE);
    const read = new Set(blocks.map(codeOf));
    const lines = visualLines(words, h);
    for (const [i, line] of lines.entries()) {
      for (const [j, subject] of line.tokens.entries()) {
        if (!/^[A-Z&]{2,5}$/.test(subject.text) || subject.text === 'AM') continue;
        const next = line.tokens[j + 1];
        const number = next && next.left - subject.right < 0.7 * h ? next :
          lines.slice(i + 1).flatMap((l) => l.tokens).find((t) => t.left < subject.right && t.right > subject.left);
        const match = number?.text.match(/^\d{1,3}[A-Z]{0,2}/);
        if (!match) continue;
        const code = `${subject.text} ${match[0]}`;
        if (!read.has(code)) lost.add(code);
      }
    }
    for (const row of blocks) {
      if (row.tokens[0]!.top >= until) row.cells.delete('days')
      else row.cells.set('days', dayCodes[(day + 7) % 7]!);
      if (!week.named.has(day)) row.unsure = true;
      row.guessedDays = row.tokens[0]!.top < until && week.places.some((edge) => Math.floor((row.tokens[0]!.box.centerX - edge) / week.width) !== day);
      days.add(day);
      rows.push(row);
    }
  }
  for (const row of rows) if (row.cells.has('days') && lost.has(codeOf(row))) row.guessedDays = true;
  // a block of the class on one more day without its time, but not an all-day event above the hours or homework
  const timed = rows.filter(hasTime);
  const first = Math.min(...timed.flatMap((row) => row.tokens.map((t) => t.top))) - h;
  for (const row of rows.filter((r) => !hasTime(r) && !homework.test(r.cells.get('course') ?? '') && r.tokens[0]!.top > first)) {
    const same = timed.filter((r) => codeOf(r) === codeOf(row));
    if (same.some((r) => r.cells.get('days') === row.cells.get('days'))) continue;
    for (const r of same) if (r.cells.has('days')) r.guessedDays = true;
  }
  // a timetable can leave out the days without classes
  const inRow = (d: ReadonlySet<number>) => Math.max(...d) - Math.min(...d) + 1 === d.size;
  // The picture can end inside Monday or Friday. On the left, compare with where the text of the other days starts.
  const others = tokens.filter((t) => t.top > week.bottom && t.box.centerX >= week.left + week.width);
  const starts = visualLines(others, h).flatMap((line) => lineParts(line, h)).map((part) => (part.left - week.left) % week.width);
  const isCut = (hidden: number, least: number) => hidden > least && hidden < 0.92 * week.width;
  const cut = isCut(-week.left, Math.min(...starts)) || isCut(week.left + 5 * week.width - pageWidth, 0.08 * week.width);
  const missing = inRow(week.named) && [0, 4].some((d) => !week.named.has(d) && !days.has(d));
  if (missing || (cut && inRow(new Set([...week.named, ...days])))) {
    for (const row of rows) if (row.cells.has('days')) row.guessedDays = true
  }
  return days.size > 1 ? rows : [];
}
