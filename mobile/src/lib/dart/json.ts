import { FormatException } from './errors';

/**
 * Dart's `as` casts on decoded JSON. Each throws a TypeError where Dart would, so a reader fails on the same input.
 * A missing key reads as null, as in Dart.
 */
export type JsonMap = Record<string, unknown>;

/** `jsonDecode`: text that is not JSON is a FormatException, as in Dart. */
export function jsonDecode(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw e instanceof SyntaxError ? new FormatException(e.message) : e;
  }
}

export const isJsonMap = (v: unknown): v is JsonMap => typeof v === 'object' && v !== null && !Array.isArray(v);

const fail = (v: unknown, type: string, what: string): never => {
  throw new TypeError(`${what}: ${v === null || v === undefined ? 'null' : typeof v} is not a subtype of type '${type}'`);
};

/** `as String`. */
export const asString = (v: unknown, what: string): string => (typeof v === 'string' ? v : fail(v, 'String', what));

/** `as String?`. */
export const asStringOrNull = (v: unknown, what: string): string | null =>
  v === null || v === undefined ? null : asString(v, what);

/** `as bool?`. */
export const asBoolOrNull = (v: unknown, what: string): boolean | null =>
  v === null || v === undefined ? null : typeof v === 'boolean' ? v : fail(v, 'bool?', what);

/** `as num`. */
export const asNum = (v: unknown, what: string): number => (typeof v === 'number' ? v : fail(v, 'num', what));

/** `as List`. */
export const asList = (v: unknown, what: string): readonly unknown[] => (Array.isArray(v) ? v : fail(v, 'List', what));

/** `as List?`. */
export const asListOrNull = (v: unknown, what: string): readonly unknown[] | null =>
  v === null || v === undefined ? null : asList(v, what);

/** `as Map` or `as Map<String, dynamic>`. */
export const asMap = (v: unknown, what: string): JsonMap => (isJsonMap(v) ? v : fail(v, 'Map', what));

/** `as Map?`. */
export const asMapOrNull = (v: unknown, what: string): JsonMap | null =>
  v === null || v === undefined ? null : asMap(v, what);

/** `[for (final x in (v as List? ?? const [])) x as String]`. */
export const stringList = (v: unknown, what: string): string[] => (asListOrNull(v, what) ?? []).map((x) => asString(x, what));

/** `x!`: Dart's null check. */
export const notNull = <T>(v: T | null | undefined, what: string): T => {
  if (v === null || v === undefined) throw new TypeError(`${what}: Null check operator used on a null value`);
  return v;
};
