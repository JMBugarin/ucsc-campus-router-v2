/* eslint-disable @typescript-eslint/no-require-imports -- Metro finds a file only by a require with its full name */
import { requireNativeModule } from 'expo';
import { File } from 'expo-file-system';
import { Image } from 'react-native';

import type { RoadIndex } from '../../../../web/src/routing/drive-types';

/** What `data-pipeline/build_road_graph.py` wrote. */
const files: Record<string, () => number> = {
  a2: () => require('../../../assets/roads/a2.bin'),
  a3: () => require('../../../assets/roads/a3.bin'),
  a4: () => require('../../../assets/roads/a4.bin'),
  a5: () => require('../../../assets/roads/a5.bin'),
  b2: () => require('../../../assets/roads/b2.bin'),
  b3: () => require('../../../assets/roads/b3.bin'),
  b4: () => require('../../../assets/roads/b4.bin'),
  b5: () => require('../../../assets/roads/b5.bin'),
  c2: () => require('../../../assets/roads/c2.bin'),
  c3: () => require('../../../assets/roads/c3.bin'),
  c4: () => require('../../../assets/roads/c4.bin'),
  c5: () => require('../../../assets/roads/c5.bin'),
  d1: () => require('../../../assets/roads/d1.bin'),
  d2: () => require('../../../assets/roads/d2.bin'),
  d3: () => require('../../../assets/roads/d3.bin'),
  d4: () => require('../../../assets/roads/d4.bin'),
  e0: () => require('../../../assets/roads/e0.bin'),
  e1: () => require('../../../assets/roads/e1.bin'),
  e2: () => require('../../../assets/roads/e2.bin'),
  e3: () => require('../../../assets/roads/e3.bin'),
  f0: () => require('../../../assets/roads/f0.bin'),
  f1: () => require('../../../assets/roads/f1.bin'),
  f2: () => require('../../../assets/roads/f2.bin'),
  f3: () => require('../../../assets/roads/f3.bin'),
  f4: () => require('../../../assets/roads/f4.bin'),
  f5: () => require('../../../assets/roads/f5.bin'),
  frame: () => require('../../../assets/roads/frame.bin'),
};

export const roadIndex = (): RoadIndex => require('../../../assets/roads/index.json');

type AssetModule = { downloadAsync: (uri: string, md5: string | null, type: string) => Promise<string> };

/** A road file of the app. Android keeps it inside the app's package, so its first use makes a copy that can be read. */
export async function roadFile(id: string): Promise<ArrayBuffer> {
  const { uri } = Image.resolveAssetSource(files[id]!())!;
  const local = await requireNativeModule<AssetModule>('ExpoAsset').downloadAsync(uri, roadIndex().md5?.[id] ?? null, 'bin');
  const { buffer, byteOffset, byteLength } = await new File(local).bytes();
  return buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer;
}
