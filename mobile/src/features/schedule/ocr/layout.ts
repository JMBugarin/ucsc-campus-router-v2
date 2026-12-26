import { compareNum, dartSort } from '@/lib/dart/sort';

import { normalizeText } from './fields';
import { Box, RecognizedText } from './recognized-text';

export class Token {
  constructor(
    readonly text: string,
    readonly box: Box,
    readonly confidence: number,
    readonly source = text,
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

export function median(values: Iterable<number>): number {
  const sorted = dartSort([...values], compareNum);
  if (sorted.length === 0) return 0;
  const mid = Math.trunc(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function tokensOf(reading: RecognizedText, limit = 6000): Token[] {
  const tokens: Token[] = [];
  for (const line of reading.lines) {
    const text = normalizeText(line.text);
    if (text === '' || !isFiniteBox(line.box)) continue;
    const pieces = text.split(' ');
    const words: [string, Box][] = line.words
      .filter((w) => normalizeText(w.text) !== '')
      .map((w) => [normalizeText(w.text), w.box]);
    if (words.length === pieces.length && words.map((w) => w[0]).join(' ') === text) {
      for (const [word, box] of words) {
        if (isFiniteBox(box)) tokens.push(new Token(word, box, line.confidence, text));
      }
    } else {
      let at = 0;
      for (const piece of pieces) {
        const from = line.box.left + (line.box.width * at) / text.length;
        const to = line.box.left + (line.box.width * (at + piece.length)) / text.length;
        tokens.push(new Token(piece, new Box(from, line.box.top, to, line.box.bottom), line.confidence, text));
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
