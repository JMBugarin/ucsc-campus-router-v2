/**
 * Riverpod's `AsyncValue`, as far as the app uses it: still loading, a value, or the error that stopped it. A load
 * that runs again keeps what it had before in [previous], as Riverpod does while it refreshes.
 */
export type AsyncValue<T> =
  | { readonly kind: 'loading'; readonly previous: AsyncSettled<T> | null }
  | AsyncSettled<T>;

export type AsyncSettled<T> = { readonly kind: 'data'; readonly value: T } | { readonly kind: 'error'; readonly error: unknown };

export const asyncData = <T>(value: T): AsyncValue<T> => ({ kind: 'data', value });

export const asyncError = <T>(error: unknown): AsyncValue<T> => ({ kind: 'error', error });

/** Loading again, keeping the last value or error of [before]. */
export const asyncLoading = <T>(before: AsyncValue<T> | null = null): AsyncValue<T> => ({
  kind: 'loading',
  previous: before === null ? null : before.kind === 'loading' ? before.previous : before,
});

/** What a screen shows: the value or error, or while it loads again, the one it had before (Riverpod's `when`). */
export const shown = <T>(v: AsyncValue<T>): AsyncValue<T> => (v.kind === 'loading' && v.previous !== null ? v.previous : v);

/** The value, also while it loads again; undefined while it has none (Riverpod's `value`). */
export function valueOf<T>(v: AsyncValue<T>): T | undefined {
  const s = shown(v);
  return s.kind === 'data' ? s.value : undefined;
}
