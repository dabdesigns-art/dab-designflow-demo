export const zero = Object.freeze({ numerator: 0n, denominator: 1n });

// Reduce the fraction so repeated mixed-unit additions stay small.
function ratio(numerator, denominator) {
  let a = numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

export function parseDecimal(value, field) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new TypeError(`${field} must be a nonnegative decimal string`);
  }
  const [whole, fraction = ''] = value.split('.');
  return ratio(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
}

export function multiply(left, right) {
  return ratio(left.numerator * right.numerator, left.denominator * right.denominator);
}

export function divide(left, right) {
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
  while (remainder && (!repeats || fraction.length < 24)) {
    remainder *= 10n;
    fraction += remainder / denominator;
    remainder %= denominator;
  }
  fraction = fraction.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}
