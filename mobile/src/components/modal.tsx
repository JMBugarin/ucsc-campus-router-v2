import { useEffect } from 'react';
import { Dimensions, Modal as NativeModal, type ModalProps } from 'react-native';

import { InsideGlass } from '@/components/glass';

/** React Native's `Modal`, which turns an iPhone back to portrait unless landscape is listed. */
export function Modal(props: ModalProps) {
  return (
    <InsideGlass.Provider value={false}>
      <NativeModal supportedOrientations={['portrait', 'landscape']} {...props} />
    </InsideGlass.Provider>
  );
}

/** Closes a menu when the window changes, because the menu stands where its button was. */
export function useCloseOnResize(close: () => void) {
  useEffect(() => {
    const resized = Dimensions.addEventListener('change', close);
    return () => resized.remove();
  }, [close]);
}
