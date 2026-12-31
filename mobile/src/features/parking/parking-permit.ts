import { PrefTypeError, type Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { PERMITS, type Permit } from '../../../../web/src/data/parking';

const kPermit = 'parking_permit';

/** A damaged value counts as no permit. */
function stored(prefs: Prefs): Permit {
  try {
    const saved = prefs.getString(kPermit);
    return PERMITS.find(({ value }) => value === saved)?.value ?? null;
  } catch (e) {
    if (e instanceof PrefTypeError) return null;
    throw e;
  }
}

/** The parking permit that someone has, kept on this phone only. */
export class ParkingPermit extends Store<Permit> {
  constructor(private readonly prefs: Prefs) {
    super(stored(prefs));
  }

  async set(permit: Permit): Promise<void> {
    this.state = permit;
    try {
      if (permit === null) await this.prefs.remove(kPermit);
      else await this.prefs.setString(kPermit, permit);
    } catch (error) {
      this.state = stored(this.prefs);
      throw error;
    }
  }
}
