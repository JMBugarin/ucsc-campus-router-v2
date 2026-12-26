import { File, Paths } from 'expo-file-system';
import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode } from 'expo-image-picker';
import { Platform } from 'react-native';

import { getTextRecognition, type TextRecognition } from '../../../../modules/text-recognition';
import { PictureException, type PictureReader } from './picture-reader';
import { RecognizedText } from './recognized-text';
import { repairMlKit } from './repair-ml-kit';

function codeOf(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : null;
}

export function devicePictureReader(): PictureReader | null {
  const native = getTextRecognition();
  return native ? new DevicePictureReader(native) : null;
}

export class DevicePictureReader implements PictureReader {
  private readonly copies = new Set<string>();

  constructor(private readonly native: TextRecognition | null) {}

  async pick() {
    let result;
    try {
      result = await launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current,
      });
    } catch (error) {
      const code = codeOf(error);
      if (code === 'load_failed' || code === 'ERR_FAILED_TO_READ_IMAGE') {
        throw new PictureException("Couldn't load that photo. If it is stored in iCloud, connect to the internet so it can download, or choose a screenshot saved on this phone.");
      }
      throw new PictureException("Couldn't open your photos. Try again.");
    }
    if (result.canceled) return null;
    const uri = result.assets[0]?.uri;
    if (!uri) throw new PictureException("Couldn't open that photo. Try another.");
    const cache = Paths.cache.uri.replace(/\/?$/, '/');
    if (uri.startsWith(cache) && /^(ImagePicker\/)?[\w.-]+\.[a-z0-9]+$/i.test(uri.slice(cache.length))) {
      this.copies.add(uri);
    }
    return uri;
  }

  async recognize(path: string) {
    if (!this.native) {
      throw new PictureException("Reading pictures isn't available on this device. You can paste your schedule instead.");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const file = path.startsWith('file://') ? decodeURIComponent(path.slice(7)) : path;
      const reply = await Promise.race([
        this.native.recognize(file),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new PictureException('Reading that picture took too long. Try a smaller screenshot.')), 90_000);
        }),
      ]);
      return RecognizedText.fromJson(Platform.OS === 'android' ? repairMlKit(reply) : reply);
    } catch (error) {
      if (error instanceof PictureException) throw error;
      switch (codeOf(error)) {
        case 'unreadable':
          throw new PictureException("That file isn't a picture I can read.");
        case 'too_large':
          throw new PictureException('That picture is too large to read. Try a screenshot of just your schedule.');
        default:
          throw new PictureException("I couldn't read that picture. Try a clearer screenshot.");
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async release(path: string) {
    if (this.copies.delete(path)) new File(path).delete();
  }
}
