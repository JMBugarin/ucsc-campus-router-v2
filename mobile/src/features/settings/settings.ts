import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

export type Settings = {
  /** Whether to show a notification before each class. */
  readonly remindersOn: boolean;
  /** How many minutes before a class starts the notification comes (0 for at the start). */
  readonly remindLeadMinutes: number;
};

const kRemindersOn = 'reminders_on';
const kRemindLead = 'remind_lead_v2';

export class SettingsController extends Store<Settings> {
  constructor(private readonly prefs: Prefs) {
    super({ remindersOn: prefs.getBool(kRemindersOn) ?? false, remindLeadMinutes: prefs.getInt(kRemindLead) ?? 10 });
  }

  async setRemindersOn(value: boolean): Promise<void> {
    this.state = { ...this.state, remindersOn: value };
    await this.prefs.setBool(kRemindersOn, value);
  }

  async setRemindLead(minutes: number): Promise<void> {
    this.state = { ...this.state, remindLeadMinutes: minutes };
    await this.prefs.setInt(kRemindLead, minutes);
  }
}
