/**
 * `utf8.decode(bytes, allowMalformed: true)`: each malformed sequence becomes U+FFFD (the WHATWG rules, which Dart
 * follows) and a byte order mark at the very start is dropped.
 */
export function dartUtf8Decode(bytes: Uint8Array): string {
  const units: number[] = [];
  let needed = 0;
  let seen = 0;
  let codePoint = 0;
  let lower = 0x80;
  let upper = 0xbf;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;
    if (needed === 0) {
      if (byte <= 0x7f) units.push(byte);
      else if (byte >= 0xc2 && byte <= 0xdf) {
        needed = 1;
        codePoint = byte & 0x1f;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        if (byte === 0xe0) lower = 0xa0;
        if (byte === 0xed) upper = 0x9f;
        needed = 2;
        codePoint = byte & 0x0f;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        if (byte === 0xf0) lower = 0x90;
        if (byte === 0xf4) upper = 0x8f;
        needed = 3;
        codePoint = byte & 0x07;
      } else units.push(0xfffd);
      continue;
    }
    if (byte < lower || byte > upper) {
      needed = seen = codePoint = 0;
      lower = 0x80;
      upper = 0xbf;
      units.push(0xfffd);
      i--;
      continue;
    }
    lower = 0x80;
    upper = 0xbf;
    codePoint = (codePoint << 6) | (byte & 0x3f);
    if (++seen < needed) continue;
    if (codePoint > 0xffff) units.push(0xd800 + ((codePoint - 0x10000) >> 10), 0xdc00 + ((codePoint - 0x10000) & 0x3ff));
    else units.push(codePoint);
    needed = seen = codePoint = 0;
  }
  if (needed !== 0) units.push(0xfffd);
  const start = units[0] === 0xfeff ? 1 : 0;
  let text = '';
  for (let i = start; i < units.length; i += 8192) text += String.fromCharCode(...units.slice(i, Math.min(i + 8192, units.length)));
  return text;
}
