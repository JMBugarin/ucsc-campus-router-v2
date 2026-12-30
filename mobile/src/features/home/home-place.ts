import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

const kHome = 'home_place';

/** The dorm or apartment someone saved as home (its id in `housing.json`), kept on this phone only. */
export class HomePlace extends Store<string | null> {
  constructor(private readonly prefs: Prefs) {
    super(prefs.getString(kHome));
  }

  async set(id: string | null): Promise<void> {
    this.state = id;
    try {
      if (id === null) await this.prefs.remove(kHome);
      else await this.prefs.setString(kHome, id);
    } catch (error) {
      this.state = this.prefs.getString(kHome);
      throw error;
    }
  }
}
