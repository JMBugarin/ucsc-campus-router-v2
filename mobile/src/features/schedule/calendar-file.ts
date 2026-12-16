import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';

import { FormatException } from '@/lib/dart/errors';
import { dartUtf8Decode } from '@/lib/dart/utf8';

const maxCalendarBytes = 1_000_000;

const tooLarge = () => new FormatException('That file is too large to be a class calendar.');

/** Picks a calendar file and returns its text, or null if nothing was chosen (`pickCalendarFileText`). */
export async function pickCalendarFileText(): Promise<string | null> {
  const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  const file = new File(asset.uri);
  try {
    if ((asset.size ?? 0) > maxCalendarBytes) throw tooLarge();
    const bytes = await file.bytes();
    if (bytes.length > maxCalendarBytes) throw tooLarge();
    return dartUtf8Decode(bytes);
  } finally {
    try {
      file.delete();
    } catch {
      // The copy in the cache folder is the system's to clear.
    }
  }
}
