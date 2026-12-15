const mask64 = (n: bigint) => BigInt.asUintN(64, n);
const pow2of32 = 2 ** 32;

/** Dart VM's seeded `Random`, so tests that draw random input see the same values as the Dart tests did. */
export class DartRandom {
  private state: bigint;

  constructor(seed: number) {
    let n = mask64(BigInt(seed));
    n = mask64(~n + (n << 21n));
    n ^= n >> 24n;
    n = mask64(n * 265n);
    n ^= n >> 14n;
    n = mask64(n * 21n);
    n ^= n >> 28n;
    n = mask64(n + (n << 31n));
    this.state = n === 0n ? 0x5a17n : n;
    for (let i = 0; i < 4; i++) this.next();
  }

  private next(): number {
    this.state = mask64(0xffffda61n * (this.state & 0xffffffffn) + (this.state >> 32n));
    return Number(this.state & 0xffffffffn);
  }

  nextInt(max: number): number {
    if (!Number.isInteger(max) || max <= 0 || max > pow2of32) throw new RangeError(`max must be in 1..2^32: ${max}`);
    if (Number.isInteger(Math.log2(max))) return this.next() % max;
    for (;;) {
      const rnd32 = this.next();
      const result = rnd32 % max;
      if (rnd32 - result + max <= pow2of32) return result;
    }
  }

  nextDouble(): number {
    return (this.nextInt(2 ** 26) * 2 ** 27 + this.nextInt(2 ** 27)) / 2 ** 53;
  }

  nextBool(): boolean {
    return this.nextInt(2) === 0;
  }
}
