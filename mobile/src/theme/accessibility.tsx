import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Appearance, Platform } from 'react-native';

/** The phone settings that change the look: the first two turn glass into solid surfaces, the last stops movement. */
export type LookSettings = { readonly reduceTransparency: boolean; readonly increaseContrast: boolean; readonly reduceMotion: boolean };

/** Reads those settings and reports changes while the app runs. Tests pass a fake. */
export interface AccessibilityEnvironment {
  current(): Promise<LookSettings>;
  /** Calls [onChange] with each change. Returns a function that stops it. */
  listen(onChange: (change: Partial<LookSettings>) => void): () => void;
}

const none: LookSettings = { reduceTransparency: false, increaseContrast: false, reduceMotion: false };

/** The settings of this phone. Android never draws glass, so only Reduce Motion counts there. A setting that cannot be read is off. */
export const deviceAccessibility: AccessibilityEnvironment = {
  async current() {
    const read = (setting: Promise<boolean>) => setting.catch(() => false);
    const reduceMotion = await read(AccessibilityInfo.isReduceMotionEnabled());
    if (Platform.OS !== 'ios') return { ...none, reduceMotion };
    const [reduceTransparency, increaseContrast] = await Promise.all([
      read(AccessibilityInfo.isReduceTransparencyEnabled()),
      read(AccessibilityInfo.isDarkerSystemColorsEnabled()),
    ]);
    return { reduceTransparency, increaseContrast, reduceMotion };
  },
  listen(onChange) {
    const subscriptions = [AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => onChange({ reduceMotion: on }))];
    if (Platform.OS === 'ios') {
      subscriptions.push(
        AccessibilityInfo.addEventListener('reduceTransparencyChanged', (on) => onChange({ reduceTransparency: on })),
        AccessibilityInfo.addEventListener('darkerSystemColorsChanged', (on) => onChange({ increaseContrast: on })),
      );
    }
    return () => subscriptions.forEach((s) => s.remove());
  },
};

/** Glass is drawn on iOS 26 and later; anything else gets the solid look. */
export function osSupportsGlass(platform: string, version: string | number): boolean {
  if (platform !== 'ios') return false;
  const major = /\d+/.exec(String(version))?.[0];
  return major !== undefined && Number(major) >= 26;
}

/** A build made with `EXPO_PUBLIC_FORCE_SOLID=true` draws solid surfaces, which is how the fallback is checked. */
export const glassSupportedOnThisPhone = (): boolean =>
  process.env.EXPO_PUBLIC_FORCE_SOLID !== 'true' && osSupportsGlass(Platform.OS, Platform.Version);

/** What the phone itself permits, before the choices made in the app. */
const PhoneLook = createContext({ supported: false, glass: false, still: false });
const GlassOn = createContext(false);
const Still = createContext(false);

/** Decides for everything inside whether glass is drawn as glass and whether things move, right now. */
export function LookProvider({
  supported,
  environment,
  children,
}: {
  supported: boolean;
  environment: AccessibilityEnvironment;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<LookSettings>(none);
  useEffect(() => {
    let live = true;
    // The first read can end after a change, with the value from before it.
    let changed: Partial<LookSettings> = {};
    const stop = environment.listen((change) => {
      if (!live) return;
      changed = { ...changed, ...change };
      setSettings((before) => ({ ...before, ...change }));
    });
    environment.current().then(
      (now) => live && setSettings({ ...now, ...changed }),
      () => {},
    );
    return () => {
      live = false;
      stop();
    };
  }, [environment]);
  const glass = supported && !settings.reduceTransparency && !settings.increaseContrast;
  const still = settings.reduceMotion;
  return (
    <PhoneLook.Provider value={useMemo(() => ({ supported, glass, still }), [supported, glass, still])}>
      <GlassOn.Provider value={glass}>
        <Still.Provider value={still}>{children}</Still.Provider>
      </GlassOn.Provider>
    </PhoneLook.Provider>
  );
}

/** The choices of the Settings page, inside a [LookProvider]. They can only make the look calmer than the phone's own settings do. */
export function ChosenLook({
  appearance,
  opaquePanels,
  reduceMotion,
  children,
}: {
  appearance: 'auto' | 'light' | 'dark';
  opaquePanels: boolean;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  const phone = useContext(PhoneLook);
  // This also turns the keyboard, the status bar and the phone's own dialogs.
  useLayoutEffect(() => Appearance.setColorScheme(appearance), [appearance]);
  return (
    <GlassOn.Provider value={phone.glass && !opaquePanels}>
      <Still.Provider value={phone.still || reduceMotion}>{children}</Still.Provider>
    </GlassOn.Provider>
  );
}

/** What the phone permits, for the switches that can do nothing where the phone has decided already. */
export const usePhoneLook = () => useContext(PhoneLook);

/** Whether glass is drawn: the platform supports it, and neither Reduce Transparency, Increase Contrast nor Opaque panels is on. */
export const useGlassOn = (): boolean => useContext(GlassOn);

/** Whether Reduce Motion is on, on the phone or in the app: a change of place or size then happens at once. */
export const useReduceMotion = (): boolean => useContext(Still);
