import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { utcMs } from '@/lib/time/tz-date-time';

import { ExpoReminderScheduler } from './expo-scheduler';
import { notificationId, type Reminder } from './reminder';

const mockCalls: unknown[][] = [];
const mockAnswer = { notifications: true, exactAlarms: true };
jest.mock('expo-notifications', () => {
  const record = (name: string, answer = async (): Promise<unknown> => null) =>
    (...args: unknown[]) => (mockCalls.push([name, ...args]), answer());
  return {
    AndroidImportance: { HIGH: 6 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationChannelAsync: record('channel'),
    requestPermissionsAsync: record('ask for notifications', async () => ({ granted: mockAnswer.notifications })),
    requestExactAlarmPermissionsAsync: record('ask for exact alarms', async () => ({ granted: mockAnswer.exactAlarms })),
    scheduleNotificationAsync: record('schedule'),
    cancelScheduledNotificationAsync: record('cancel'),
    dismissNotificationAsync: record('dismiss'),
  } satisfies Partial<Record<keyof typeof Notifications, unknown>>;
});

const reminder: Reminder = { stage: 'class', key: '2026-10-12T14:40:00-07:00|class', inSeconds: 600, title: 'CSE 30 in 10 min', body: 'Room 1' };
const id = String(notificationId(reminder.key));
const content = { title: reminder.title, body: reminder.body, threadIdentifier: 'class_reminders' };
const names = () => mockCalls.map(([name]) => name);

beforeEach(() => {
  mockCalls.length = 0;
  Object.assign(mockAnswer, { notifications: true, exactAlarms: true });
});
afterEach(() => jest.restoreAllMocks());

describe('on Android', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  it('asks for exact alarms once notifications are allowed', async () => {
    expect(await new ExpoReminderScheduler().requestPermission()).toBe(true);
    expect(names()).toEqual(['channel', 'ask for notifications', 'ask for exact alarms']);
  });

  it('does not ask for exact alarms while notifications are blocked', async () => {
    mockAnswer.notifications = false;
    expect(await new ExpoReminderScheduler().requestPermission()).toBe(false);
    expect(names()).toEqual(['channel', 'ask for notifications']);
  });

  it('still allows reminders if exact alarms are refused', async () => {
    mockAnswer.exactAlarms = false;
    expect(await new ExpoReminderScheduler().requestPermission()).toBe(true);
  });

  it('puts every reminder in one channel, made once, and in one group', async () => {
    const scheduler = new ExpoReminderScheduler();
    const at = utcMs(2026, 10, 12, 21, 30);
    await scheduler.schedule(reminder, at);
    await scheduler.show(reminder);
    expect(mockCalls).toEqual([
      ['channel', 'class_reminders', { name: 'Class reminders', description: 'Tells you when a class is about to start', importance: 6, enableVibrate: true }],
      ['schedule', { identifier: id, content, trigger: { type: 'date', date: at, channelId: 'class_reminders' } }],
      ['schedule', { identifier: id, content, trigger: { channelId: 'class_reminders' } }],
    ]);
  });
});

describe('on an iPhone', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'ios'));

  it('asks for banners and sound, not for badges, and shows a reminder at once', async () => {
    const scheduler = new ExpoReminderScheduler();
    expect(await scheduler.requestPermission()).toBe(true);
    await scheduler.show(reminder);
    expect(mockCalls).toContainEqual(['ask for notifications', { ios: { allowAlert: true, allowSound: true } }]);
    expect(mockCalls.at(-1)).toEqual(['schedule', { identifier: id, content, trigger: null }]);
    expect(names()).not.toContain('channel');
  });

  it('cancels a reminder that waits and one that is on the screen', async () => {
    await new ExpoReminderScheduler().cancel(reminder.key);
    expect(mockCalls).toEqual([['cancel', id], ['dismiss', id]]);
  });
});
