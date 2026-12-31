import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The real road files, for `jest.mock('@/features/driving/road-files', ...)`: Jest has no native module to unpack them. */
export const roadFiles = () => {
  const folder = join(__dirname, '../../assets/roads');
  return {
    roadIndex: () => JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8')),
    roadFile: jest.fn(async (id: string) => {
      const { buffer, byteOffset, byteLength } = readFileSync(join(folder, id + '.bin'));
      return buffer.slice(byteOffset, byteOffset + byteLength);
    }),
  };
};
