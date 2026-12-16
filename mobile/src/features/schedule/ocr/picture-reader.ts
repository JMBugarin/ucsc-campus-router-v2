import type { RecognizedText } from './recognized-text';

export class PictureException extends Error {}

export interface PictureReader {
  pick(): Promise<string | null>;
  recognize(path: string): Promise<RecognizedText>;
  release(path: string): Promise<void>;
}
