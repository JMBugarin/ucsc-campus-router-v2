import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** Has VoiceOver say [text] when it appears or changes, as TalkBack does for an `accessibilityLiveRegion`. */
export function useAnnouncement(text: string | null) {
  useEffect(() => {
    if (Platform.OS === 'ios' && text !== null) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
