import { PrefTypeError, type Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

/** Light or dark for this app only; `auto` follows the phone. */
export type AppearanceMode = 'auto' | 'light' | 'dark';

const modes: readonly AppearanceMode[] = ['auto', 'light', 'dark'];

export type Settings = {
  /** Whether to show a notification before each class. */
  readonly remindersOn: boolean;
  /** How many minutes before a class starts the notification comes (0 for at the start). */
  readonly remindLeadMinutes: number;
  readonly appearance: AppearanceMode;
  readonly opaquePanels: boolean;
  readonly reduceMotion: boolean;
};

const kRemindersOn = 'reminders_on';
const kRemindLead = 'remind_lead_v2';
const kAppearance = 'appearance';
const kOpaquePanels = 'opaque_panels';
const kReduceMotion = 'reduce_motion';

/** A setting of the look must not stop the start, so a damaged value counts as none. */
function readable<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch (e) {
    if (e instanceof PrefTypeError) return null;
    throw e;
  }
}

const read = {
  remindersOn: (prefs: Prefs) => prefs.getBool(kRemindersOn) ?? false,
  remindLeadMinutes: (prefs: Prefs) => prefs.getInt(kRemindLead) ?? 10,
  appearance: (prefs: Prefs) => {
    const appearance = readable(() => prefs.getString(kAppearance));
    return modes.find((m) => m === appearance) ?? 'auto';
  },
  opaquePanels: (prefs: Prefs) => readable(() => prefs.getBool(kOpaquePanels)) ?? false,
  reduceMotion: (prefs: Prefs) => readable(() => prefs.getBool(kReduceMotion)) ?? false,
};

export class SettingsController extends Store<Settings> {
  constructor(private readonly prefs: Prefs) {
    super({
      remindersOn: read.remindersOn(prefs),
      remindLeadMinutes: read.remindLeadMinutes(prefs),
      appearance: read.appearance(prefs),
      opaquePanels: read.opaquePanels(prefs),
      reduceMotion: read.reduceMotion(prefs),
    });
  }

  private async save<K extends keyof Settings>(field: K, value: Settings[K], write: () => Promise<void>): Promise<void> {
    this.state = { ...this.state, [field]: value };
    try {
      await write();
    } catch (error) {
      // Prefs has restored the stored value or retained a more recent choice.
      this.state = { ...this.state, [field]: read[field](this.prefs) };
      throw error;
    }
  }

  setRemindersOn(value: boolean): Promise<void> {
    return this.save('remindersOn', value, () => this.prefs.setBool(kRemindersOn, value));
  }

  setRemindLead(minutes: number): Promise<void> {
    return this.save('remindLeadMinutes', minutes, () => this.prefs.setInt(kRemindLead, minutes));
  }

  setAppearance(mode: AppearanceMode): Promise<void> {
    return this.save('appearance', mode, () => this.prefs.setString(kAppearance, mode));
  }

  setOpaquePanels(on: boolean): Promise<void> {
    return this.save('opaquePanels', on, () => this.prefs.setBool(kOpaquePanels, on));
  }

  setReduceMotion(on: boolean): Promise<void> {
    return this.save('reduceMotion', on, () => this.prefs.setBool(kReduceMotion, on));
  }
}
