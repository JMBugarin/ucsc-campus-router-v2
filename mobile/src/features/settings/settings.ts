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

export class SettingsController extends Store<Settings> {
  constructor(private readonly prefs: Prefs) {
    const appearance = readable(() => prefs.getString(kAppearance));
    super({
      remindersOn: prefs.getBool(kRemindersOn) ?? false,
      remindLeadMinutes: prefs.getInt(kRemindLead) ?? 10,
      appearance: modes.find((m) => m === appearance) ?? 'auto',
      opaquePanels: readable(() => prefs.getBool(kOpaquePanels)) ?? false,
      reduceMotion: readable(() => prefs.getBool(kReduceMotion)) ?? false,
    });
  }

  async setRemindersOn(value: boolean): Promise<void> {
    this.state = { ...this.state, remindersOn: value };
    await this.prefs.setBool(kRemindersOn, value);
  }

  async setRemindLead(minutes: number): Promise<void> {
    this.state = { ...this.state, remindLeadMinutes: minutes };
    await this.prefs.setInt(kRemindLead, minutes);
  }

  async setAppearance(mode: AppearanceMode): Promise<void> {
    this.state = { ...this.state, appearance: mode };
    await this.prefs.setString(kAppearance, mode);
  }

  async setOpaquePanels(on: boolean): Promise<void> {
    this.state = { ...this.state, opaquePanels: on };
    await this.prefs.setBool(kOpaquePanels, on);
  }

  async setReduceMotion(on: boolean): Promise<void> {
    this.state = { ...this.state, reduceMotion: on };
    await this.prefs.setBool(kReduceMotion, on);
  }
}
