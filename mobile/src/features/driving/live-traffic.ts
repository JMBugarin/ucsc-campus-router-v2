type LiveSpeeds = { measured: Date; speeds: Record<string, number> };

const url = 'https://pems.dot.ca.gov/feeds/D5/Data/5min/5minagg_latest.txt';
const minute = 60_000;

/** The measured highway speeds. They load only while drives are planned. */
export class LiveTraffic {
  private feed: LiveSpeeds | undefined;
  private asked = -Infinity;
  private loading: Promise<void> | undefined;

  constructor(
    private readonly request: typeof fetch = (...a) => fetch(...a),
    private readonly clock = Date.now,
  ) {}

  /** Asks for a newer file at most every two minutes. A plan waits up to 1.5 seconds, and only if it has no speeds. */
  refresh(): Promise<unknown> | undefined {
    const now = this.clock();
    if (!this.loading && Math.abs(now - this.asked) >= 2 * minute) {
      this.asked = now;
      this.loading = this.load().finally(() => (this.loading = undefined));
    }
    const recent = this.feed && Math.abs(now - this.feed.measured.getTime()) <= 45 * minute;
    if (recent || !this.loading) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([this.loading, new Promise((resolve) => (timer = setTimeout(resolve, 1500)))]).finally(() => clearTimeout(timer));
  }

  now(): { now: Date; feeds: LiveSpeeds[] } {
    return { now: new Date(this.clock()), feeds: this.feed ? [this.feed] : [] };
  }

  private async load(): Promise<void> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10_000);
    try {
      const response = await this.request(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
      if (!response.ok) return;
      const text = await response.text();
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the router uses the web project’s compiler settings
      this.feed = (require('../../../../web/src/routing/traffic').readLiveSpeeds(text) as LiveSpeeds | null) ?? this.feed;
    } catch {
      // The usual speeds stand in.
    } finally {
      clearTimeout(timer);
    }
  }
}
