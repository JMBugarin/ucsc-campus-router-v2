import { createContext, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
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

/** Whether a window this high is that of a phone on its side. */
export const isShort = (height: number): boolean => height < 480;

/** Whether a keyboard this high leaves room for little more than one field, as it does in landscape. */
export const isTight = (height: number, keyboard: number): boolean => height - keyboard < 240;

/** How high a dialog shows its content. A field of many lines stays below it, so that the line in use is never hidden. */
export const FieldRoom = createContext(Infinity);

/**
 * Keeps the field in use in view: [view] goes to the scroll view around it and [room] to [FieldRoom]. Android does that
 * by itself, and an iPhone does only for a field of one line. [covered] is the height of what lies over the view's end.
 */
export function useShownField(keyboard: number, covered = 0) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownHeight = useRef(0);
  const [seen, setSeen] = useState(Infinity);
  const room = seen - covered;
  const show = useCallback(
    (onlyIfGrown: boolean) => {
      const content = ref.current?.getInnerViewRef();
      if (!content) return;
      TextInput.State.currentlyFocusedInput()?.measureLayout(content, (_x, y, _width, height) => {
        if (onlyIfGrown && height === shownHeight.current) return;
        shownHeight.current = height;
        const top = Math.max(2, Math.min(space.sm, room - height - 2));
        ref.current?.scrollTo({ y: Math.max(0, Math.min(y - top, y + height + space.sm - room)) });
      });
    },
    [room],
  );
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    if (keyboard > 0 && room !== Infinity) show(false);
    const shown = Keyboard.addListener('keyboardDidShow', () => show(false));
    return () => shown.remove();
  }, [keyboard, room, show]);
  const onLayout = (e: LayoutChangeEvent) => setSeen(e.nativeEvent.layout.height);
  return { room, view: Platform.OS === 'ios' ? { ref, onLayout, onContentSizeChange: () => show(true) } : { onLayout } };
}
