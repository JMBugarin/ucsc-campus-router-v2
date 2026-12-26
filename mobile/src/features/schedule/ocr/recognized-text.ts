import { FormatException } from '@/lib/dart/errors';
import { dartTrim, doubleToString } from '@/lib/dart/num';

export class Box {
  constructor(
    readonly left: number,
    readonly top: number,
    readonly right: number,
    readonly bottom: number,
  ) {}

  get width(): number {
    return this.right - this.left;
  }
  get height(): number {
    return this.bottom - this.top;
  }
  get centerX(): number {
    return (this.left + this.right) / 2;
  }
  get centerY(): number {
    return (this.top + this.bottom) / 2;
  }

  equals(o: Box): boolean {
    return o.left === this.left && o.top === this.top && o.right === this.right && o.bottom === this.bottom;
  }

  toString(): string {
    return `Box(${[this.left, this.top, this.right, this.bottom].map(doubleToString).join(', ')})`;
  }
}

export type RecognizedWord = { readonly text: string; readonly box: Box };

export type RecognizedLine = {
  readonly text: string;
  readonly box: Box;
  readonly confidence: number;
  readonly words: readonly RecognizedWord[];
};

/**
 * What the phone's text recognition read in a picture. Positions are fractions of the picture's size from its top-left
 * corner, multiplied out to pixels here. This is the shape both native modules produce.
 */
export class RecognizedText {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly lines: readonly RecognizedLine[],
    /** The reader often takes the F of a day code for an E, as in `MWE`. */
    readonly readsFAsE = false,
  ) {}

  static fromJson(json: unknown): RecognizedText {
    if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new FormatException('The reading is not a map.');
    const map = json as Record<string, unknown>;
    const { width, height } = map;
    if (!isInt(width) || !isInt(height) || width <= 0 || height <= 0) {
      throw new FormatException("The reading doesn't say how big the picture is.");
    }
    const raw = map.lines;
    if (!Array.isArray(raw)) throw new FormatException('The reading has no lines.');
    const lines: RecognizedLine[] = [];
    for (const item of raw) {
      if (!isMap(item)) throw new FormatException('A line is not a map.');
      const text = item.text;
      if (typeof text !== 'string') throw new FormatException('A line has no text.');
      const box = boxOf(item, width, height);
      if (dartTrim(text) === '') continue;
      const words = item.words;
      lines.push({
        text,
        box,
        confidence: Math.min(Math.max(numberOf(item.confidence ?? 1), 0), 1),
        words: Array.isArray(words)
          ? words
              .filter((w): w is Record<string, unknown> => isMap(w) && typeof w.text === 'string' && dartTrim(w.text) !== '')
              .map((w) => ({ text: w.text as string, box: boxOf(w, width, height) }))
          : [],
      });
    }
    return new RecognizedText(width, height, lines, map.readsFAsE === true);
  }

  toJson(): { width: number; height: number; lines: Record<string, unknown>[] } {
    return {
      width: this.width,
      height: this.height,
      lines: this.lines.map((l) => ({
        text: l.text,
        confidence: l.confidence,
        ...this.fractions(l.box),
        words: l.words.map((w) => ({ text: w.text, ...this.fractions(w.box) })),
      })),
    };
  }

  private fractions(b: Box) {
    return { x: b.left / this.width, y: b.top / this.height, w: b.width / this.width, h: b.height / this.height };
  }
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isMap = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function numberOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FormatException('A position or confidence is not a number.');
  }
  return value;
}

function boxOf(item: Record<string, unknown>, width: number, height: number): Box {
  const x = numberOf(item.x);
  const y = numberOf(item.y);
  const w = numberOf(item.w);
  const h = numberOf(item.h);
  if (w < 0 || h < 0) throw new FormatException('A box has a negative size.');
  return new Box(x * width, y * height, (x + w) * width, (y + h) * height);
}
