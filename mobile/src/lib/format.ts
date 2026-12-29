import { dartIntTryParse, dartMod, dartRound, truncDiv } from './dart/num';
import { utcMs } from './time/tz-date-time';

/**
 * Shows an ISO time such as `2026-10-12T14:40:00-07:00` as `2:40 PM`. The clock is read out of the text, not
 * converted, so it is the campus clock wherever the phone is set.
 */
export function clockFromIso(iso: string): string {
  const match = /T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  return clock12(Number(match[1]), Number(match[2]));
}

/** `14:40` as `2:40 PM`. */
export function clockFromHhmm(hhmm: string): string {
  const parts = hhmm.split(':');
  if (parts.length < 2) return hhmm;
  return clock12(dartIntTryParse(parts[0]!) ?? 0, dartIntTryParse(parts[1]!) ?? 0);
}

/** `2:40 PM–3:45 PM` that can break after the dash, but not before `PM`. */
export const wholeTimes = (text: string) => text.replace(/ (?=[AP]M)/g, '\u00A0').replace('–', '–\u200B');

export function clock12(hour: number, minute: number): string {
  const h = dartMod(hour, 12) === 0 ? 12 : dartMod(hour, 12);
  const period = hour < 12 ? 'AM' : 'PM';
  return `${h}:${String(minute).padStart(2, '0')} ${period}`;
}

/** How long ago something was, from an age in milliseconds: `just now`, `5 min ago`, `3 h ago`, `2 days ago`. */
export function agoText(ageMs: number): string {
  const minutes = truncDiv(ageMs, 60000);
  const hours = truncDiv(ageMs, 3600000);
  const days = truncDiv(ageMs, 86400000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return `${hours} h ago`;
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/** `95` as `1 h 35 min`; under a minute as `less than a minute`. */
export function durationText(minutes: number): string {
  const total = dartRound(minutes);
  if (total < 1) return 'less than a minute';
  if (total < 60) return `${total} min`;
  const h = truncDiv(total, 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The weekday of an ISO date or time (`2026-10-12...`), as `Mon`. */
export function weekdayFromIso(iso: string): string {
  const match = /(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return '';
  const day = new Date(utcMs(Number(match[1]), Number(match[2]), Number(match[3]))).getUTCDay();
  return weekdayNames[(day + 6) % 7]!;
}

export const dayCodes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

export const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
