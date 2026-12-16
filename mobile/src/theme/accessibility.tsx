import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** The phone settings that turn glass into solid surfaces. */
export type GlassSettings = { readonly reduceTransparency: boolean; readonly increaseContrast: boolean };

/** Reads those settings and reports changes while the app runs (`AccessibilityEnvironment`). Tests pass a fake. */
export interface AccessibilityEnvironment {
  current(): Promise<GlassSettings>;
  /** Calls [onChange] with each change. Returns a function that stops it. */
  listen(onChange: (change: Partial<GlassSettings>) => void): () => void;
}

const neither: GlassSettings = { reduceTransparency: false, increaseContrast: false };

/**
 * Reduce Transparency and Increase Contrast (`Darker System Colors`) from iOS. Elsewhere glass is never drawn, so
 * both read as off. A setting that cannot be read is off, as a missing platform channel was in the Flutter app.
 */
export const deviceAccessibility: AccessibilityEnvironment = {
  async current() {
    if (Platform.OS !== 'ios') return neither;
    const [reduceTransparency, increaseContrast] = await Promise.all([
      AccessibilityInfo.isReduceTransparencyEnabled().catch(() => false),
      AccessibilityInfo.isDarkerSystemColorsEnabled().catch(() => false),
    ]);
    return { reduceTransparency, increaseContrast };
  },
  listen(onChange) {
    if (Platform.OS !== 'ios') return () => {};
    const subscriptions = [
      AccessibilityInfo.addEventListener('reduceTransparencyChanged', (on) => onChange({ reduceTransparency: on })),
      AccessibilityInfo.addEventListener('darkerSystemColorsChanged', (on) => onChange({ increaseContrast: on })),
    ];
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

const GlassOn = createContext(false);

/** Decides for everything inside whether glass surfaces are drawn as glass right now. */
export function GlassProvider({
  supported,
  environment,
  children,
}: {
  supported: boolean;
  environment: AccessibilityEnvironment;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<GlassSettings>(neither);
  useEffect(() => {
    let live = true;
    environment.current().then(
      (now) => live && setSettings(now),
      () => {},
    );
    const stop = environment.listen((change) => live && setSettings((before) => ({ ...before, ...change })));
    return () => {
      live = false;
      stop();
    };
  }, [environment]);
  const on = supported && !settings.reduceTransparency && !settings.increaseContrast;
  return <GlassOn.Provider value={on}>{children}</GlassOn.Provider>;
}

/** Whether glass is drawn: the platform supports it and neither Reduce Transparency nor Increase Contrast is on. */
export const useGlassOn = (): boolean => useContext(GlassOn);
