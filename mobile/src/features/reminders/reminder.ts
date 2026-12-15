/** A "class starts soon" notification to show or schedule. */
export type Reminder = {
  readonly stage: string;
  /** Identifies this reminder so it is never shown twice. */
  readonly key: string;
  readonly inSeconds: number;
  readonly title: string;
  readonly body: string;
};

/** Shows or schedules class reminders. The real one talks to the phone; tests use a fake. */
export interface ReminderScheduler {
  /** Asks for permission to show notifications (and to be on time). True if notifications are allowed. */
  requestPermission(): Promise<boolean>;
  /** Shows [reminder] right now. */
  show(reminder: Reminder): Promise<void>;
  /** Has the phone show [reminder] at [atMs] (milliseconds since 1970), even if the app is closed by then. */
  schedule(reminder: Reminder, atMs: number): Promise<void>;
  cancel(key: string): Promise<void>;
}

/** A number for the phone that is the same every run: 32-bit FNV-1a, kept to 31 bits as the Flutter app did. */
export function notificationId(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) & 0x7fffffff;
  }
  return hash;
}
