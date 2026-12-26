import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';
import type { FeedbackResult } from '@/lib/transit/transit-client';

const kEasy = 'feedback_easy';
const kept = 200;

type EasyVotes = {
  /** The rooms this student marked easy to find, kept on this phone only. */
  readonly marked: readonly string[];
  /** The rooms whose vote is on its way. */
  readonly sending: readonly string[];
};

/** Gives a room one vote from this phone, also when its card is closed and opened again while the vote is on its way. */
export class EasyRooms extends Store<EasyVotes> {
  constructor(private readonly prefs: Prefs) {
    super({ marked: prefs.getStringList(kEasy) ?? [], sending: [] });
  }

  /** Null when [room] has its vote already. */
  async vote(room: string, send: () => Promise<FeedbackResult>): Promise<FeedbackResult | null> {
    if (this.state.marked.includes(room) || this.state.sending.includes(room)) return null;
    this.state = { ...this.state, sending: [...this.state.sending, room] };
    const result = await send();
    const { marked, sending } = this.state;
    this.state = {
      marked: result === 'ok' ? [room, ...marked].slice(0, kept) : marked,
      sending: sending.filter((r) => r !== room),
    };
    if (result === 'ok') await this.prefs.setStringList(kEasy, this.state.marked);
    return result;
  }
}

/** The web map's id for a room, which feedback is filed under: `classroom-unit` and `001` make `classroom-unit-001`. */
export const roomPlaceId = (buildingId: string, room: string) =>
  `${buildingId}-${room.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-')}`;
