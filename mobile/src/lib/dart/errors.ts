/** Dart's `FormatException`: text that is not in the form it should be. */
export class FormatException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatException';
  }
}
