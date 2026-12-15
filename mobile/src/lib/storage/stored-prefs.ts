import { MapPrefs, type PrefValue } from './prefs';

/** The part of `expo-sqlite/kv-store` the prefs use. */
export interface KeyValueStorage {
  getAllKeysAsync(): Promise<string[]>;
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  removeItemAsync(key: string): Promise<boolean>;
  /** Stores every pair in one transaction: all of them or none. */
  multiSet(pairs: [string, string][]): Promise<void>;
}

/** Each value is kept as JSON, which keeps the SharedPreferences types apart: text, true/false, a whole number, a list of text. */
export const encodePref = (value: PrefValue): string => JSON.stringify(value);

/** The stored value, or undefined when the text is not one of the four types. */
export function decodePref(text: string): PrefValue | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value as string[];
  return undefined;
}

/**
 * Prefs kept in SQLite. Like SharedPreferences, every value is read into memory at start, reads come from memory,
 * and a write changes memory at once and returns when it is stored. Writes reach the database in the order made.
 */
export class StoredPrefs extends MapPrefs {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    values: ReadonlyMap<string, PrefValue>,
    private readonly storage: KeyValueStorage,
  ) {
    super(values);
  }

  /** Reads every stored value. A value that cannot be read is left out, as if it was never saved. */
  static async load(storage: KeyValueStorage): Promise<StoredPrefs> {
    const values = new Map<string, PrefValue>();
    for (const key of await storage.getAllKeysAsync()) {
      const text = await storage.getItemAsync(key);
      const value = text === null ? undefined : decodePref(text);
      if (value !== undefined) values.set(key, value);
    }
    return new StoredPrefs(values, storage);
  }

  protected override async write(key: string, value: PrefValue | null): Promise<void> {
    await super.write(key, value);
    const stored = this.queue.then(async () => {
      if (value === null) await this.storage.removeItemAsync(key);
      else await this.storage.setItemAsync(key, encodePref(value));
    });
    this.queue = stored.catch(() => undefined);
    await stored;
  }
}
