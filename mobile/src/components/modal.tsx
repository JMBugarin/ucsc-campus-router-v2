import { Modal as NativeModal, type ModalProps } from 'react-native';

/** React Native's `Modal`, which turns an iPhone back to portrait unless landscape is listed. */
export function Modal(props: ModalProps) {
  return <NativeModal supportedOrientations={['portrait', 'landscape']} {...props} />;
}
