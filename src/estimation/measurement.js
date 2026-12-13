import { add, divide, multiply, parseDecimal, zero } from './decimal.js';

const decimal = (value) => parseDecimal(value, 'unit factor');
const one = decimal('1');
// Exact SI definitions of the international foot and inch.
const lengthUnits = new Map([
  ['ft', decimal('0.3048')], ['in', decimal('0.0254')],
  ['m', one], ['cm', decimal('0.01')], ['mm', decimal('0.001')],
]);
const areaUnits = new Map(
  ['ft', 'm', 'cm', 'mm'].map((unit) => [`${unit}2`, multiply(lengthUnits.get(unit), lengthUnits.get(unit))]),
);
const countUnits = new Map([['each', one]]);
const lumpSumUnits = new Map([['lot', one]]);

export const dimensionUnits = Object.freeze(['ft-in', ...lengthUnits.keys()]);
export const rateUnits = Object.freeze({
  area: Object.freeze([...areaUnits.keys()]),
  linear: Object.freeze([...lengthUnits.keys()]),
  count: Object.freeze([...countUnits.keys()]),
  lumpSum: Object.freeze([...lumpSumUnits.keys()]),
});

export function isCompatibleRate(kind, unit) {
  return Object.hasOwn(rateUnits, kind) && rateUnits[kind].includes(unit);
}

// Convert each takeoff to the pricing unit before adding exact fractions.
export function measureItem(item, unit) {
  const extra = item.additionalMeasurements ?? [];
  if (!Array.isArray(extra)) throw new TypeError('Check the measurement list.');
  if (extra.length && item.measurement?.kind === 'lumpSum') {
    throw new RangeError('A lump sum covers one lot. Add a separate item for another lot.');
  }
  const parts = [item.measurement, ...extra].map((part, index) => {
    try {
      if (part?.kind !== item.measurement?.kind) throw new RangeError('Use the same measurement type for every entry.');
      return measure(part, unit);
    } catch (error) {
      if (!extra.length) throw error;
      throw new RangeError(`Measurement ${index + 1} — ${error.userMessage ?? error.message}`, { cause: error });
    }
  });
  return { quantity: parts.reduce(add, zero), parts };
}

function unitFactor(units, unit, field) {
  if (!units.has(unit)) throw new RangeError(`Incompatible unit for ${field}`);
  return units.get(unit);
}

function feetAndInchesInMetres(dimension, field) {
  const feet = parseDecimal(dimension.feet, `${field} feet`);
  const inches = parseDecimal(dimension.inches, `${field} inches`);
  if (feet.denominator !== 1n) throw new RangeError(`${field} feet must be a whole number`);
  if (inches.numerator >= 12n * inches.denominator) {
    throw new RangeError(`${field} inches must be less than 12`);
  }
  return add(multiply(feet, lengthUnits.get('ft')), multiply(inches, lengthUnits.get('in')));
}

function lengthInMetres(dimension, field) {
  const length = dimension?.unit === 'ft-in'
    ? feetAndInchesInMetres(dimension, field)
    : multiply(parseDecimal(dimension?.value, field),
      unitFactor(lengthUnits, dimension.unit, `dimension (${field})`));
  if (length.numerator === 0n) throw new RangeError(`${field} must be greater than zero`);
  return length;
}

export function measure(measurement, rateUnit) {
  switch (measurement?.kind) {
    case 'area': {
      if (measurement.area !== undefined) {
        if (measurement.first || measurement.second) throw new Error('Choose either a known area or length and width.');
        const value = parseDecimal(measurement.area?.value, 'Area');
        if (!value.numerator) throw new RangeError('Area must be greater than zero.');
        return divide(multiply(value, unitFactor(areaUnits, measurement.area.unit, 'area')),
          unitFactor(areaUnits, rateUnit, 'area rate'));
      }
      const area = multiply(lengthInMetres(measurement.first, 'Length'), lengthInMetres(measurement.second, 'Width'));
      return divide(area, unitFactor(areaUnits, rateUnit, 'area rate'));
    }
    case 'linear':
      return divide(lengthInMetres(measurement.length, 'Length'), unitFactor(lengthUnits, rateUnit, 'linear rate'));
    case 'count': {
      unitFactor(countUnits, rateUnit, 'count rate');
      const value = measurement.count;
      if (typeof value !== 'string' || !/^\d+$/.test(value) || /^0+$/.test(value)) {
        throw new RangeError('Count must be a positive integer, for example 3.');
      }
      return parseDecimal(value, 'Count');
    }
    case 'lumpSum':
      return unitFactor(lumpSumUnits, rateUnit, 'lump-sum rate');
    default:
      throw new TypeError('Unsupported measurement kind');
  }
}
