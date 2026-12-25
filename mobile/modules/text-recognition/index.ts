import { requireOptionalNativeModule } from 'expo';

export type TextRecognition = {
  recognize(path: string): Promise<unknown>;
};

export function getTextRecognition() {
  return requireOptionalNativeModule<TextRecognition>('TextRecognition');
}
