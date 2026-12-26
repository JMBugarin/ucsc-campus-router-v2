import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Keyboard, Platform, TextInput, type LayoutChangeEvent, type ScrollView } from 'react-native';

import { space } from '@/theme/scale';

/** How much of the screen the keyboard covers, 0 while it is hidden. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({ endCoordinates: { height, screenY } }) =>
      // Android's height leaves out the navigation bar beneath the keyboard.
      setHeight(ios ? height : Dimensions.get('screen').height - screenY),
    );
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/** Whether a keyboard this high leaves room for little more than one field, as it does in landscape. */
export const isTight = (height: number, keyboard: number): boolean => height - keyboard < 240;

/**
 * Props for a scroll view that brings the field in use into view once the keyboard is up. Android does that by itself,
 * and an iPhone does only for a field of one line.
 */
export function useShownField() {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const room = useRef(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      const content = ref.current?.getInnerViewRef();
      if (!content) return;
      TextInput.State.currentlyFocusedInput()?.measureLayout(content, (_x, y, _width, height) =>
        ref.current?.scrollTo({ y: Math.max(0, Math.min(y - space.sm, y + height + space.sm - room.current)) }),
      );
    });
    return () => shown.remove();
  }, []);
  const onLayout = (e: LayoutChangeEvent) => {
    room.current = e.nativeEvent.layout.height;
  };
  return { ref, onLayout };
}
