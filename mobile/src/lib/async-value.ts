/** Riverpod's `AsyncValue`, as far as the app uses it: still loading, a value, or the error that stopped it. */
export type AsyncValue<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'data'; readonly value: T }
  | { readonly kind: 'error'; readonly error: unknown };
