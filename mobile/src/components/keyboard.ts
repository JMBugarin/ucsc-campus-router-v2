import { createContext, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Keyboard, Platform, TextInput, type LayoutChangeEvent, type ScrollView, type View } from 'react-native';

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

/** Scrolls a dialog's content to a view in it, such as a field that needs a change. */
export const Reveal = createContext<(view: ComponentRef<typeof View>) => void>(() => {});

/**
 * Keeps the field in use in view: [view] goes to the scroll view around it, [room] to [FieldRoom] and [reveal] to [Reveal]. Android does that
 * by itself, and an iPhone does only for a field of one line. [covered] is the height of what lies over the view's end.
 */
export function useShownField(keyboard: number, covered = 0) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownHeight = useRef(0);
  const [seen, setSeen] = useState(Infinity);
  const seenNow = useRef(Infinity);
  const revealed = useRef<ComponentRef<typeof View>>(null);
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
  const reveal = useCallback((view: ComponentRef<typeof View>) => {
    revealed.current = view;
    const content = ref.current?.getInnerViewRef();
    // The message is the end of the view, so the end comes first when the text is too large for all of it.
    if (content) view.measureLayout(content, (_x, y, _width, height) =>
      ref.current?.scrollTo({ y: Math.max(0, y - space.xs, y + height + space.xs - seenNow.current) }));
  }, []);
  const onLayout = (e: LayoutChangeEvent) => {
    const { height } = e.nativeEvent.layout;
    const grown = height > seenNow.current;
    seenNow.current = height;
    setSeen(height);
    // The keyboard goes only after the scroll to a message, and leaves room for more of the field then.
    if (!grown) revealed.current = null;
    else if (revealed.current) reveal(revealed.current);
  };
  return { room, reveal, view: { ref, onLayout, onContentSizeChange: Platform.OS === 'ios' ? () => show(true) : undefined } };
}
