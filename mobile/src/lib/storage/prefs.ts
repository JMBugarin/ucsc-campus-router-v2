/** A value as SharedPreferences kept it: the Flutter app stored these types. */
export type PrefValue = string | boolean | number | readonly string[];

/**
 * The phone's small key-value store, with the value types and keys the Flutter app used (`shared_preferences`).
 * Reads are synchronous from memory; writes return when they are stored.
 */
export interface Prefs {
  getString(key: string): string | null;
  getBool(key: string): boolean | null;
  getInt(key: string): number | null;
  getStringList(key: string): string[] | null;
  setString(key: string, value: string): Promise<void>;
  setBool(key: string, value: boolean): Promise<void>;
  setInt(key: string, value: number): Promise<void>;
  setStringList(key: string, value: readonly string[]): Promise<void>;
  remove(key: string): Promise<void>;
}

/** A read of the wrong type fails, as SharedPreferences' casts do. */
export class PrefTypeError extends TypeError {
  constructor(key: string, wanted: string) {
    super(`The value of ${key} is not a ${wanted}.`);
    this.name = 'PrefTypeError';
  }
}

/** Typed reads and writes over a map of values. */
export class MapPrefs implements Prefs {
  protected readonly values: Map<string, PrefValue>;

  constructor(initial: Readonly<Record<string, PrefValue>> | ReadonlyMap<string, PrefValue> = {}) {
    this.values = new Map(initial instanceof Map ? initial : Object.entries(initial));
  }

  private read<T extends PrefValue>(key: string, wanted: string, is: (v: PrefValue) => v is T): T | null {
    const v = this.values.get(key);
    if (v === undefined) return null;
    if (!is(v)) throw new PrefTypeError(key, wanted);
    return v;
  }

  getString(key: string): string | null {
    return this.read(key, 'String', (v): v is string => typeof v === 'string');
  }
  getBool(key: string): boolean | null {
    return this.read(key, 'bool', (v): v is boolean => typeof v === 'boolean');
  }
  getInt(key: string): number | null {
    return this.read(key, 'int', (v): v is number => typeof v === 'number' && Number.isInteger(v));
  }
  getStringList(key: string): string[] | null {
    const list = this.read(key, 'List<String>', (v): v is readonly string[] => Array.isArray(v));
    return list === null ? null : [...list];
  }

  protected async write(key: string, value: PrefValue | null): Promise<void> {
    if (value === null) this.values.delete(key);
    else this.values.set(key, value);
  }

  setString(key: string, value: string): Promise<void> {
    return this.write(key, value);
  }
  setBool(key: string, value: boolean): Promise<void> {
    return this.write(key, value);
  }
  /** Only whole numbers a JavaScript number holds exactly; the store reads back nothing else. */
  setInt(key: string, value: number): Promise<void> {
    if (!Number.isInteger(value)) throw new PrefTypeError(key, 'int');
    if (!Number.isSafeInteger(value)) throw new RangeError(`The value of ${key} is too large to store: ${value}`);
    return this.write(key, value);
  }
  setStringList(key: string, value: readonly string[]): Promise<void> {
    return this.write(key, [...value]);
  }
  remove(key: string): Promise<void> {
    return this.write(key, null);
  }
}
