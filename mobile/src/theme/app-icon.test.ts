import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { on, parse, ratio } from '@/test/contrast';

import app from '../../app.json';
import { darkColors, lightColors } from './colors';

const file = (path: string) => join(__dirname, '../..', path);
const { ios, android, icon, plugins } = app.expo;
const optionsOf = <T>(name: string) => plugins.find((p) => Array.isArray(p) && p[0] === name)![1] as T;
const splash = optionsOf<{ backgroundColor: string; image: string; dark: { backgroundColor: string } }>('expo-splash-screen');
const notifications = optionsOf<{ icon: string }>('expo-notifications');

/** Width, height and color type from the head of a PNG. Type 6 has transparency, type 2 has none. */
function png(path: string) {
  const bytes = readFileSync(file(path));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), type: bytes[25] };
}

it('the splash screen has the color of the land, which the app shows until the map draws', () => {
  expect(splash.backgroundColor).toBe(lightColors.land);
  expect(splash.dark.backgroundColor).toBe(darkColors.land);
  expect(existsSync(file(splash.image))).toBe(true);
});

it('the store icon has no transparency, and the layers of Android are square', () => {
  expect(ios).not.toHaveProperty('icon');
  expect(png(icon)).toEqual({ width: 1024, height: 1024, type: 2 });
  expect(png(android.adaptiveIcon.backgroundImage)).toEqual({ width: 1024, height: 1024, type: 2 });
  expect(png(android.adaptiveIcon.foregroundImage)).toEqual({ width: 1024, height: 1024, type: 6 });
  expect(png(android.adaptiveIcon.monochromeImage)).toEqual({ width: 432, height: 432, type: 6 });
  expect(png(notifications.icon)).toEqual({ width: 96, height: 96, type: 6 });
});

it("the weakest text of Android's date and time dialogs is at least 4.5:1", () => {
  const accent = optionsOf<{ light: string; dark: string }>('./plugins/android-accent');
  const head = parse(accent.light).rgb;
  expect(ratio('rgba(255,255,255,0.7)', head)).toBeGreaterThanOrEqual(4.5);
  // OK and Cancel. The head of the dark dialog is gray, without the accent.
  expect(ratio(accent.light, on(head, '#FFFFFF'))).toBeGreaterThanOrEqual(4.5);
  expect(ratio(accent.dark, on(head, '#424242'))).toBeGreaterThanOrEqual(4.5);
});
