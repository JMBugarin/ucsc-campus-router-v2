/** State that React reads with `useSyncExternalStore`: a snapshot, replaced whole, and listeners told of each change. */
export class Store<T> {
  private readonly listeners = new Set<() => void>();

  constructor(private current: T) {}

  get state(): T {
    return this.current;
  }

  protected set state(next: T) {
    this.current = next;
    for (const listener of [...this.listeners]) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.onListen();
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Called each time a listener is added. */
  protected onListen(): void {}

  protected get listened(): boolean {
    return this.listeners.size > 0;
  }

  readonly getSnapshot = (): T => this.current;
}
