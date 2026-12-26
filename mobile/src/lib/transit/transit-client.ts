import type { components } from './api.gen';

export type Departure = components['schemas']['Departure'];
export type Departures = components['schemas']['Departures'];
export type Freshness = components['schemas']['Freshness'];
export type RoomFeedback = components['schemas']['RoomFeedback'];

/** Base address of the classmap-transit service. Empty in builds without it, which hides bus times and room feedback. */
export const transitUrl = process.env.EXPO_PUBLIC_TRANSIT_URL ?? '';

export type FeedbackResult = 'ok' | 'rejected' | 'busy' | 'failed';

export interface TransitClient {
  /** The next buses at one METRO stop. Rejects when the service gives no usable answer. */
  departures(stop: string): Promise<Departures>;
  sendFeedback(feedback: RoomFeedback): Promise<FeedbackResult>;
}

const freshness: readonly unknown[] = ['fresh', 'stale', 'unavailable'];
const kinds: readonly unknown[] = [...freshness, 'scheduled'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTextOrNull = (v: unknown) => v === null || typeof v === 'string';

const isDeparture = (v: unknown) =>
  isRecord(v) &&
  typeof v.trip === 'string' &&
  typeof v.stop === 'string' &&
  Number.isFinite(v.time) &&
  isTextOrNull(v.route) &&
  isTextOrNull(v.headsign) &&
  kinds.includes(v.kind);

const isDepartures = (v: unknown): v is Departures =>
  isRecord(v) && isRecord(v.status) && freshness.includes(v.status.freshness) && Array.isArray(v.departures) && v.departures.every(isDeparture);

export class HttpTransitClient implements TransitClient {
  static readonly timeoutMs = 10_000;
  private readonly base: string;

  constructor(
    base: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.base = base.replace(/\/+$/, '');
  }

  /** The time limit covers the answer's body too. */
  private async ask(path: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), HttpTransitClient.timeoutMs);
    try {
      const response = await this.fetchImpl(this.base + path, {
        ...init,
        headers: { 'User-Agent': 'classmap', ...init.headers },
        credentials: 'omit',
        signal: abort.signal,
      });
      return { status: response.status, text: await response.text() };
    } finally {
      clearTimeout(timer);
    }
  }

  async departures(stop: string): Promise<Departures> {
    const { status, text } = await this.ask(`/v1/departures?stop=${encodeURIComponent(stop)}&limit=20`);
    const body: unknown = status === 200 ? JSON.parse(text) : null;
    if (!isDepartures(body)) throw new Error(`Unusable transit answer (${status})`);
    return body;
  }

  /** Sends the room, the kind and the note, and nothing about the sender. */
  async sendFeedback(feedback: RoomFeedback): Promise<FeedbackResult> {
    try {
      const { status } = await this.ask('/v1/room-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(feedback),
      });
      if (status === 204) return 'ok';
      if (status === 429) return 'busy';
      return status >= 400 && status < 500 ? 'rejected' : 'failed';
    } catch {
      return 'failed';
    }
  }
}

export const defaultTransitClient = (): TransitClient | null => (transitUrl === '' ? null : new HttpTransitClient(transitUrl));
