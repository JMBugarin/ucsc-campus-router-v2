import { createHash } from 'node:crypto';

import { Image } from 'react-native';

import { roadFile, roadIndex } from './road-files';

jest.mock('../../../assets/roads/frame.bin', () => 1);
jest.spyOn(Image, 'resolveAssetSource').mockReturnValue({ uri: 'asset:///frame.bin', width: 0, height: 0, scale: 1 });

const mockDownload = jest.fn();
const mockDelete = jest.fn();
let mockBytes: Uint8Array[] = [];
jest.mock('expo', () => ({ requireNativeModule: () => ({ downloadAsync: mockDownload }) }));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { MD5: 'MD5' },
  digest: async (_: string, bytes: Uint8Array) => new Uint8Array(jest.requireActual<typeof import('node:crypto')>('node:crypto').createHash('md5').update(bytes).digest()).buffer,
}));
jest.mock('expo-file-system', () => ({ File: class { bytes = async () => mockBytes.shift()!; delete = mockDelete; } }));

const good = new Uint8Array([1, 2, 3, 4]);
const bad = new Uint8Array([1, 2, 3, 5]);
beforeEach(() => {
  mockDownload.mockReset().mockResolvedValue('file:///copy.bin');
  mockDelete.mockReset();
  roadIndex().md5!.frame = createHash('md5').update(good).digest('hex');
});

test('gives a file that is the one of the index', async () => {
  mockBytes = [good];
  expect(new Uint8Array(await roadFile('frame'))).toEqual(good);
  expect(mockDelete).not.toHaveBeenCalled();
});

test('makes a damaged copy again, once', async () => {
  mockBytes = [bad, good];
  expect(new Uint8Array(await roadFile('frame'))).toEqual(good);
  expect(mockDelete).toHaveBeenCalledTimes(1);
  mockBytes = [bad, bad, good];
  await expect(roadFile('frame')).rejects.toThrow('Damaged road file frame');
});
