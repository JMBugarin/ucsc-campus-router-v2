import { dartIntTryParse, dartMod, dartRound, truncDiv } from './dart/num';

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

/** `95` as `1 h 35 min`; under a minute as `less than a minute`. */
export function durationText(minutes: number): string {
  const total = dartRound(minutes);
  if (total < 1) return 'less than a minute';
  if (total < 60) return `${total} min`;
  const h = truncDiv(total, 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export const dayCodes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

export const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** The days as a week shows them, from Sunday on. Saved classes count them from Monday. */
export const weekOrder = [6, 0, 1, 2, 3, 4, 5] as const;
