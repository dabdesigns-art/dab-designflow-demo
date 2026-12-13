export const zero = Object.freeze({ numerator: 0n, denominator: 1n });

// Reduce the fraction so repeated mixed-unit additions stay small.
function ratio(numerator, denominator) {
  let a = numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

export function parseDecimal(value, field) {
  if (value == null || (typeof value === 'string' && !value.trim())) {
    throw new TypeError(`${field} is required.`);
  }
  // Bound work before constructing BigInts, including for pasted input.
  if (typeof value === 'string' && value.length > 256) {
    throw new RangeError(`${field} is too long. Use at most 256 characters.`);
  }
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    const error = new TypeError(`${field} must be a nonnegative decimal string`);
    error.userMessage = `${field} must be zero or more. Use digits and a decimal point, for example 2.5.`;
    throw error;
  }
  const [whole, fraction = ''] = value.split('.');
  return ratio(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
}

export function multiply(left, right) {
  return ratio(left.numerator * right.numerator, left.denominator * right.denominator);
}

export function divide(left, right) {
  if (right.numerator === 0n) throw new RangeError('Cannot divide by zero.');
  return ratio(left.numerator * right.denominator, left.denominator * right.numerator);
}

export function add(left, right) {
  return ratio(left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator);
}

export function formatDecimal({ numerator, denominator }) {
  const whole = numerator / denominator;
  let remainder = numerator % denominator;
  if (!remainder) return String(whole);

  let factors = denominator;
  while (factors % 2n === 0n) factors /= 2n;
  while (factors % 5n === 0n) factors /= 5n;
  // Only repeating values are truncated, at the output boundary.
  const repeats = factors !== 1n;
  let fraction = '';
  // Keep leading zeros for very small values so a positive amount never displays as zero.
  let visible = whole !== 0n;
  while (remainder && (!repeats || fraction.length < 24 || !visible)) {
    remainder *= 10n;
    const digit = remainder / denominator;
    fraction += digit;
    if (digit) visible = true;
    remainder %= denominator;
  }
  fraction = fraction.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}
