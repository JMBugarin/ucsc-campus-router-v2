/** Dart's `FormatException`: text that is not in the form it should be. */
export class FormatException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatException';
  }
}

/** Dart's `UnsupportedError`, thrown by `toInt()` and `round()` on infinity or NaN. */
export class UnsupportedError extends Error {
  constructor(message: string) {
    super(`Unsupported operation: ${message}`);
    this.name = 'UnsupportedError';
  }
}

/** Dart's `IntegerDivisionByZeroException`, thrown by `%` and `~/` on whole numbers. */
export class IntegerDivisionByZeroException extends Error {
  constructor() {
    super('IntegerDivisionByZeroException');
    this.name = 'IntegerDivisionByZeroException';
  }
}

/** Dart's `ArgumentError`, thrown by `DateTime.utc` for an instant outside the range. */
export class ArgumentError extends Error {
  constructor(message: string) {
    super(`Invalid argument(s): ${message}`);
    this.name = 'ArgumentError';
  }
}
