type LiveSpeeds = { measured: Date; speeds: Record<string, number> };

const url = 'https://pems.dot.ca.gov/feeds/D5/Data/5min/5minagg_latest.txt';
const minute = 60_000;

/** The measured highway speeds. They load only while drives are planned. */
export class LiveTraffic {
  private feed: LiveSpeeds | undefined;
  /** On the running clock, which no change of the time of day moves. */
  private asked = -Infinity;
  private loading: Promise<void> | undefined;

  constructor(
    private readonly request: typeof fetch = (...a) => fetch(...a),
    private readonly clock = Date.now,
    private readonly running = () => performance.now(),
  ) {}

  /** Asks for a newer file at most every two minutes. A plan waits up to 1.5 seconds, and only if it has no speeds. */
  refresh(): Promise<unknown> | undefined {
    const now = this.running();
    if (!this.loading && now - this.asked >= 2 * minute) {
      this.asked = now;
      this.loading = this.load().finally(() => (this.loading = undefined));
    }
    if (this.usable(this.feed) || !this.loading) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([this.loading, new Promise((resolve) => (timer = setTimeout(resolve, 1500)))]).finally(() => clearTimeout(timer));
  }

  now(): { now: Date; feeds: LiveSpeeds[] } {
    return { now: new Date(this.clock()), feeds: this.feed ? [this.feed] : [] };
  }

  /** The router takes speeds of these ages too. */
  private usable(feed: LiveSpeeds | null | undefined): boolean {
    const age = feed ? this.clock() - feed.measured.getTime() : NaN;
    return age >= -minute && age <= 45 * minute;
  }

  private async load(): Promise<void> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10_000);
    try {
      const response = await this.request(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
      if (!response.ok) return;
      const text = await response.text();
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings
      const next = require('../../../../web/src/routing/traffic').readLiveSpeeds(text) as LiveSpeeds | null;
      if (this.usable(next) && !(this.usable(this.feed) && next!.measured <= this.feed!.measured)) this.feed = next!;
    } catch {
      // The usual speeds stand in.
    } finally {
      clearTimeout(timer);
    }
  }
}
