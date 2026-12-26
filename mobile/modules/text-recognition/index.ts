import { requireOptionalNativeModule } from 'expo';

type Word = { text: string; x: number; y: number; w: number; h: number };

export type TextReading = {
  width: number;
  height: number;
  lines: (Word & { confidence: number; words: Word[] })[];
};

export type TextRecognition = {
  recognize(path: string): Promise<TextReading>;
};

export function getTextRecognition() {
  return requireOptionalNativeModule<TextRecognition>('TextRecognition');
}
