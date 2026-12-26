import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

const kEasy = 'feedback_easy';
const kept = 200;

/** The rooms this student marked easy to find, kept on this phone only, so a room gets one vote from it. */
export class EasyRooms extends Store<readonly string[]> {
  constructor(private readonly prefs: Prefs) {
    super(prefs.getStringList(kEasy) ?? []);
  }

  async add(room: string): Promise<void> {
    this.state = [room, ...this.state.filter((r) => r !== room)].slice(0, kept);
    await this.prefs.setStringList(kEasy, this.state);
  }
}

/** The web map's id for a room, which feedback is filed under: `classroom-unit` and `001` make `classroom-unit-001`. */
export const roomPlaceId = (buildingId: string, room: string) =>
  `${buildingId}-${room.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-')}`;
