import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { notificationId, type Reminder, type ReminderScheduler } from './reminder';

const channelId = 'class_reminders';

// Without a group, Android 16 mutes a reminder that comes while an earlier one is still on the screen.
const contentOf = ({ title, body }: Reminder) => ({ title, body, threadIdentifier: channelId });

/** What the phone shows while the app is open: the banner and the sound. */
export function showRemindersInForeground(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Class reminders through expo-notifications, with the ids, the channel and the wording that the app has always had, so that an update plans no reminder twice. */
export class ExpoReminderScheduler implements ReminderScheduler {
  private ready: Promise<void> | null = null;

  private init(): Promise<void> {
    return (this.ready ??=
      Platform.OS === 'android'
        ? Notifications.setNotificationChannelAsync(channelId, {
            name: 'Class reminders',
            description: 'Tells you when a class is about to start',
            importance: AndroidImportance.HIGH,
            enableVibrate: true,
          }).then(() => {})
        : Promise.resolve());
  }

  async requestPermission(): Promise<boolean> {
    await this.init();
    const result = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } });
    // Android opens a settings page for this if it has to. Without it a reminder can arrive some minutes late.
    if (result.granted) await Notifications.requestExactAlarmPermissionsAsync();
    return result.granted;
  }

  async show(reminder: Reminder): Promise<void> {
    await this.init();
    await Notifications.scheduleNotificationAsync({
      identifier: String(notificationId(reminder.key)),
      content: contentOf(reminder),
      trigger: Platform.OS === 'android' ? { channelId } : null,
    });
  }

  async schedule(reminder: Reminder, atMs: number): Promise<void> {
    await this.init();
    await Notifications.scheduleNotificationAsync({
      identifier: String(notificationId(reminder.key)),
      content: contentOf(reminder),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: atMs, channelId },
    });
  }

  async cancel(key: string): Promise<void> {
    await this.init();
    const id = String(notificationId(key));
    await Notifications.cancelScheduledNotificationAsync(id);
    await Notifications.dismissNotificationAsync(id);
  }
}
