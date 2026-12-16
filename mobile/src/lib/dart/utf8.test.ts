import fixture from './utf8.fixture.json';
import { dartUtf8Decode } from './utf8';

describe('utf8.decode with allowMalformed, as recorded from the Dart SDK', () => {
  it('gives the same code units for every recorded byte string', () => {
    for (const { bytes, units } of fixture) {
      const text = dartUtf8Decode(Uint8Array.from(bytes));
      expect(Array.from({ length: text.length }, (_, k) => text.charCodeAt(k))).toEqual(units);
    }
  });

  it('decodes long input in chunks without losing a surrogate pair at a chunk edge', () => {
    const text = `${'a'.repeat(8191)}😀${'é'.repeat(9000)}`;
    expect(dartUtf8Decode(new TextEncoder().encode(text))).toBe(text);
  });
});
