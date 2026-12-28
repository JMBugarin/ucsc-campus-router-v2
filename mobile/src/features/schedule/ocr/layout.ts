import { compareNum, dartSort } from '@/lib/dart/sort';

import { normalizeText } from './fields';
import { Box, RecognizedText } from './recognized-text';

export class Token {
  constructor(
    readonly text: string,
    readonly box: Box,
    readonly confidence: number,
    readonly source = text,
    readonly line = 0,
  ) {}

  get left(): number {
    return this.box.left;
  }
  get right(): number {
    return this.box.right;
  }
  get top(): number {
    return this.box.top;
  }
  get bottom(): number {
    return this.box.bottom;
  }
  get centerY(): number {
    return this.box.centerY;
  }
  get height(): number {
    return this.box.height;
  }
  get width(): number {
    return this.box.width;
  }

  toString(): string {
    return this.text;
  }
}

const parts = 16;

/** Each pair closer than the tolerance gives its part of the page the distance that is left in that window. */
function rowScores(centers: Float64Array, tolerance: number, tall: number): number[] {
  const y = centers.sort();
  const scores = Array<number>(parts).fill(0);
  let first = 0;
  let sum = 0;
  for (let i = 0; i < y.length; i++) {
    const center = y[i]!;
    while (first < i && center - y[first]! > tolerance) sum -= y[first++]!;
    const part = Math.max(0, Math.min(parts - 1, Math.floor((center * parts) / tall)));
    scores[part]! += (i - first) * (tolerance - center) + sum;
    sum += center;
  }
  return scores;
}

/**
 * The words with their rows level, or null if the rows are level already. On a straight page, blocks at different heights can
 * look like a slope, but the words inside their lines stay level. In a photo these words follow the slope, often only a part of it.
 */
export function straighten(tokens: Token[]): { words: Token[]; clear: boolean } | null {
  if (tokens.length < 16) return null;
  // Sample groups of neighbors so long pages still contribute whole rows.
  const sample: Token[] = [];
  for (let i = 0; i < 8; i++) {
    const start = Math.floor((tokens.length * i) / 8);
    const end = Math.floor((tokens.length * (i + 1)) / 8);
    sample.push(...tokens.slice(start, Math.min(start + 64, end)));
  }
  const height = typicalHeight(sample);
  const x = sample.map((t) => t.box.centerX).sort((a, b) => a - b);
  const span = x[x.length - 1]! - x[0]!;
  if (span < 15 * height || x.some((v, i) => i > 0 && v - x[i - 1]! > span / 3)) return null;

  // Seen from the side, the rows of a page point at one spot: their slope changes evenly from top to bottom.
  const tolerance = height * 0.35;
  const middle = x[0]! + span / 2;
  const y = sample.map((t) => t.centerY);
  const start = Math.min(...y);
  const tall = Math.max(height, Math.max(...y) - start);
  const slopes = Array.from({ length: 101 }, (_, i) => (i - 50) / 500);
  const scores = slopes.map((slope) => {
    const centers = Float64Array.from(sample, (t) => t.centerY - start - slope * (t.box.centerX - middle));
    return rowScores(centers, tolerance, tall);
  });
  const scoreOf = (top: number, bottom: number) => {
    let sum = 0;
    for (let i = 0; i < parts; i++) sum += scores[Math.round(top + ((bottom - top) * (i + 0.5)) / parts)]![i]!;
    return sum;
  };

  let best = Math.max(sample.length * tolerance, scoreOf(50, 50) * 1.2);
  let top = 0;
  let bottom = 0;
  // A camera brings the rows less than a fifth closer at one side of the page.
  const reach = Math.floor((200 * tall) / span);
  for (let i = 0; i <= 100; i++) {
    for (let j = Math.max(0, i - reach); j <= Math.min(100, i + reach); j++) {
      const score = scoreOf(i, j) / (i === j ? 1 : 1.05);
      if (score <= best) continue;
      best = score;
      top = slopes[i]!;
      bottom = slopes[j]!;
    }
  }
  if (Math.max(Math.abs(top), Math.abs(bottom)) < 0.004) return null;

  const turn = (bottom - top) / tall;
  // A long page can have words beyond the ones in the sample.
  if (tokens.some((t) => Math.abs(turn * (t.box.centerX - middle)) > 0.2)) return null;
  const level = (t: Token) => {
    const fromMiddle = t.box.centerX - middle;
    return start + (t.centerY - start - top * fromMiddle) / (1 + turn * fromMiddle);
  };
  // Two unrelated blocks can line up by chance. Each side must improve on its own.
  const total = (words: Token[], center: (t: Token) => number) =>
    rowScores(Float64Array.from(words, center), tolerance, tall).reduce((a, b) => a + b);
  for (const half of [sample.filter((t) => t.box.centerX < middle), sample.filter((t) => t.box.centerX >= middle)]) {
    if (total(half, level) <= total(half, (t) => t.centerY)) return null;
  }
  const words = tokens.map((t) => {
    const dy = t.centerY - level(t);
    return new Token(t.text, new Box(t.left, t.top - dy, t.right, t.bottom - dy), t.confidence, t.source, t.line);
  });

  let shown = 0;
  let removed = 0;
  let rises = 0;
  let lines = 0;
  for (let first = 0, last = 0; first < tokens.length; first = ++last) {
    while (tokens[last + 1]?.line === tokens[first]!.line && Math.abs(tokens[last + 1]!.left - tokens[last]!.right) < height) last++;
    const rise = tokens[last]!.centerY - tokens[first]!.centerY;
    const change = rise - (words[last]!.centerY - words[first]!.centerY);
    shown += rise * change;
    removed += change * change;
    rises += rise * rise;
    if (last > first) lines++;
  }
  if (shown <= removed * 0.05) return null;
  // Boxes that are not quite level follow a slope by chance. Three standard errors tell a real one.
  const fit = (shown * shown) / removed;
  return { words, clear: shown > removed * 0.15 && fit * (lines - 1) > 9 * (rises - fit) };
}

export function median(values: Iterable<number>): number {
  const sorted = dartSort([...values], compareNum);
  if (sorted.length === 0) return 0;
  const mid = Math.trunc(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function tokensOf(reading: RecognizedText, limit = 6000): Token[] {
  const tokens: Token[] = [];
  for (const [n, line] of reading.lines.entries()) {
    const text = normalizeText(line.text);
    if (text === '' || !isFiniteBox(line.box)) continue;
    const pieces = text.split(' ');
    const words: [string, Box][] = line.words
      .filter((w) => normalizeText(w.text) !== '')
      .map((w) => [normalizeText(w.text), w.box]);
    if (words.length === pieces.length && words.map((w) => w[0]).join(' ') === text) {
      for (const [word, box] of words) {
        if (isFiniteBox(box)) tokens.push(new Token(word, box, line.confidence, text, n));
      }
    } else {
      let at = 0;
      for (const piece of pieces) {
        const from = line.box.left + (line.box.width * at) / text.length;
        const to = line.box.left + (line.box.width * (at + piece.length)) / text.length;
        tokens.push(new Token(piece, new Box(from, line.box.top, to, line.box.bottom), line.confidence, text, n));
        at += piece.length + 1;
      }
    }
    if (tokens.length > limit) break;
  }
  return withoutRepeats(tokens);
}

const isFiniteBox = (b: Box) =>
  Number.isFinite(b.left) && Number.isFinite(b.top) && Number.isFinite(b.right) && Number.isFinite(b.bottom);

function withoutRepeats(tokens: readonly Token[]): Token[] {
  const kept: Token[] = [];
  const byText = new Map<string, Token[]>();
  for (const t of tokens) {
    let same = byText.get(t.text);
    if (same === undefined) {
      same = [];
      byText.set(t.text, same);
    }
    if (same.some((o) => overlap(o.box, t.box) > 0.6)) continue;
    same.push(t);
    kept.push(t);
  }
  return kept;
}

const { min, max } = Math;

function overlap(a: Box, b: Box): number {
  const w = min(a.right, b.right) - max(a.left, b.left);
  const h = min(a.bottom, b.bottom) - max(a.top, b.top);
  if (w <= 0 || h <= 0) return 0;
  const smaller = min(a.width * a.height, b.width * b.height);
  return smaller <= 0 ? 0 : (w * h) / smaller;
}

export function typicalHeight(tokens: readonly Token[]): number {
  const heights = dartSort(
    tokens.filter((t) => /[A-Za-z0-9]{2}/.test(t.text)).map((t) => t.height),
    compareNum,
  );
  return heights.length === 0 ? 10 : heights[Math.floor(heights.length * 0.35)]!;
}

/** Marks a wide gap between two words of a line: the edge of a table cell. */
export const cellBreak = '‖';

export class VisualLine {
  readonly tokens: Token[];
  readonly top: number;
  readonly bottom: number;
  readonly centerY: number;
  readonly left: number;
  readonly right: number;
  private heightCache: number | null = null;

  constructor(tokens: readonly Token[]) {
    this.tokens = dartSort([...tokens], (a, b) => compareNum(a.left, b.left));
    this.top = this.tokens.map((t) => t.top).reduce((a, b) => Math.min(a, b));
    this.bottom = this.tokens.map((t) => t.bottom).reduce((a, b) => Math.max(a, b));
    this.centerY = this.tokens.map((t) => t.centerY).reduce((a, b) => a + b) / this.tokens.length;
    this.left = this.tokens[0]!.left;
    this.right = this.tokens.map((t) => t.right).reduce((a, b) => Math.max(a, b));
  }

  get height(): number {
    this.heightCache ??= median(this.tokens.map((t) => t.height));
    return this.heightCache;
  }

  get text(): string {
    return this.tokens.map((t) => t.text).join(' ');
  }

  textWithBreaks(gap: number): string {
    let out = this.tokens[0]!.text;
    for (let i = 1; i < this.tokens.length; i++) {
      out += this.tokens[i]!.left - this.tokens[i - 1]!.right > gap ? ` ${cellBreak} ` : ' ';
      out += this.tokens[i]!.text;
    }
    return out;
  }
}

class Group {
  readonly tokens: Token[];
  sum: number;

  constructor(first: Token) {
    this.tokens = [first];
    this.sum = first.centerY;
  }

  get center(): number {
    return this.sum / this.tokens.length;
  }
}

export function visualLines(tokens: readonly Token[], h: number): VisualLine[] {
  const sorted = dartSort([...tokens], (a, b) => compareNum(a.centerY, b.centerY));
  const groups: Group[] = [];
  for (const t of sorted) {
    let home: Group | null = null;
    for (let i = groups.length - 1; i >= 0 && i >= groups.length - 3; i--) {
      const g = groups[i]!;
      if (Math.abs(t.centerY - g.center) <= 0.5 * Math.min(Math.max(t.height, h), 1.4 * h)) {
        home = g;
        break;
      }
    }
    if (home === null) {
      groups.push(new Group(t));
    } else {
      home.tokens.push(t);
      home.sum += t.centerY;
    }
  }
  return dartSort(
    groups.map((g) => new VisualLine(g.tokens)),
    (a, b) => compareNum(a.centerY, b.centerY),
  );
}
