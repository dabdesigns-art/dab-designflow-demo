import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEstimate, EstimationItemError } from '../src/estimation/estimate.js';
import { syntheticProject } from './fixtures/synthetic-project.js';
import { divide, zero } from '../src/estimation/decimal.js';
import { rateUnits } from '../src/estimation/measurement.js';

function singleLine(measurement, rate) {
  return {
    id: 'test-project',
    currency: 'INR',
    spaces: [{ id: 'test-space', items: [{ id: 'test-item', measurement, rate }] }],
  };
}

const linear = { kind: 'linear', length: { value: '1', unit: 'm' } };

test('calculates all measurement types and sums each line once without changing inputs', () => {
  const original = structuredClone(syntheticProject);
  assert.deepEqual(calculateEstimate(syntheticProject), {
    projectId: 'demo-project',
    currency: 'INR',
    spaces: [
      {
        spaceId: 'demo-room',
        lines: [
          { itemId: 'demo-floor', quantity: '8.4', rate: { amount: '10.25', unit: 'm2' }, amount: '86.1' },
          { itemId: 'demo-trim', quantity: '275', rate: { amount: '0.15', unit: 'cm' }, amount: '41.25' },
        ],
        subtotal: '127.35',
      },
      {
        spaceId: 'demo-entry',
        lines: [
          { itemId: 'demo-fittings', quantity: '3', rate: { amount: '2.1', unit: 'each' }, amount: '6.3' },
          { itemId: 'demo-setup', quantity: '1', rate: { amount: '8.5', unit: 'lot' }, amount: '8.5' },
        ],
        subtotal: '14.8',
      },
    ],
    subtotal: '142.15',
  });
  assert.deepEqual(syntheticProject, original);
});

test('converts square units in both directions without rounding decimal amounts', () => {
  const area = {
    kind: 'area',
    first: { value: '0.1', unit: 'm' },
    second: { value: '0.2', unit: 'm' },
  };
  const smallUnit = calculateEstimate(singleLine(area, { amount: '0.00003', unit: 'cm2' }));
  const largeUnit = calculateEstimate(singleLine(area, { amount: '0.3', unit: 'm2' }));
  assert.equal(smallUnit.spaces[0].lines[0].quantity, '200');
  assert.equal(smallUnit.subtotal, '0.006');
  assert.equal(largeUnit.subtotal, '0.006');
});

test('accepts an explicit zero rate and rejects missing rates with item context', () => {
  assert.equal(calculateEstimate(singleLine(linear, { amount: '0', unit: 'm' })).subtotal, '0');
  for (const rate of [undefined, { unit: 'm' }, { amount: '', unit: 'm' }]) {
    assert.throws(() => calculateEstimate(singleLine(linear, rate)), (error) =>
      error instanceof EstimationItemError
      && error.spaceId === 'test-space'
      && error.itemId === 'test-item'
      && /Rate amount is required/.test(error.message));
  }
});

test('rejects zero, negative and malformed dimensions', () => {
  for (const value of ['0', '-2', 'NaN', '1e3']) {
    const measurement = { kind: 'linear', length: { value, unit: 'm' } };
    assert.throws(() => calculateEstimate(singleLine(measurement, { amount: '1', unit: 'm' })), EstimationItemError);
  }
});

test('rejects incompatible rate and dimension units', () => {
  assert.throws(() => calculateEstimate(singleLine(linear, { amount: '1', unit: 'm2' })), /Incompatible unit for linear rate/);
  const measurement = { kind: 'linear', length: { value: '1', unit: 'm2' } };
  assert.throws(() => calculateEstimate(singleLine(measurement, { amount: '1', unit: 'm' })), /Incompatible unit for dimension/);
});

test('rejects fractional counts and incompatible lump-sum rates', () => {
  const count = { kind: 'count', count: '1.5' };
  assert.throws(() => calculateEstimate(singleLine(count, { amount: '5', unit: 'each' })), /positive integer/);
  const lumpSum = { kind: 'lumpSum' };
  assert.throws(() => calculateEstimate(singleLine(lumpSum, { amount: '5', unit: 'each' })), /Incompatible unit for lump-sum rate/);
});

test('rejects invalid rate amounts', () => {
  for (const amount of ['-1', 'NaN', ' 1', 1]) {
    assert.throws(() => calculateEstimate(singleLine(linear, { amount, unit: 'm' })), /nonnegative decimal string/);
  }
});

test('prices separate feet and inches exactly in square and running feet', () => {
  const length = { unit: 'ft-in', feet: '6', inches: '6' };
  const width = { unit: 'ft-in', feet: '3', inches: '3' };
  const area = calculateEstimate(singleLine({ kind: 'area', first: length, second: width }, { amount: '10', unit: 'ft2' }));
  const linear = calculateEstimate(singleLine({ kind: 'linear', length }, { amount: '2', unit: 'ft' }));
  assert.equal(area.spaces[0].lines[0].quantity, '21.125');
  assert.equal(area.subtotal, '211.25');
  assert.equal(linear.spaces[0].lines[0].quantity, '6.5');
  assert.equal(linear.subtotal, '13');
});

test('keeps mixed-unit calculations exact even when the displayed quantity repeats', () => {
  const metricLength = { kind: 'linear', length: { value: '1', unit: 'm' } };
  const estimate = calculateEstimate(singleLine(metricLength, { amount: '0.3048', unit: 'ft' }));
  assert.equal(estimate.spaces[0].lines[0].quantity, '3.280839895013123359580052');
  assert.equal(estimate.subtotal, '1');

  const imperialLength = { kind: 'linear', length: { unit: 'ft-in', feet: '6', inches: '6.5' } };
  assert.equal(calculateEstimate(singleLine(imperialLength, { amount: '1', unit: 'm' })).subtotal, '1.9939');
});

test('validates the feet and inches components separately', () => {
  for (const [feet, inches, message] of [
    ['6', '12', /inches must be less than 12/],
    ['6.5', '0', /feet must be a whole number/],
    ['6', '-1', /inches must be a nonnegative decimal string/],
    ['0', '0', /must be greater than zero/],
  ]) {
    const measurement = { kind: 'linear', length: { unit: 'ft-in', feet, inches } };
    assert.throws(() => calculateEstimate(singleLine(measurement, { amount: '1', unit: 'ft' })), message);
  }
});

test('every measurement type rejects the other pricing units and unknown units', () => {
  const measurements = [
    linear, { kind: 'area', first: linear.length, second: linear.length },
    { kind: 'count', count: '1' }, { kind: 'lumpSum' },
  ];
  for (const measurement of measurements) {
    for (const unit of [...Object.values(rateUnits).flat(), 'ft-in', 'unknown', undefined]) {
      const project = singleLine(measurement, { amount: '2', unit });
      if (rateUnits[measurement.kind].includes(unit)) {
        assert.notEqual(calculateEstimate(project).subtotal, '0');
      } else {
        assert.throws(() => calculateEstimate(project), /Incompatible unit/);
      }
    }
  }
});

test('rejects incomplete imperial components, malformed dimensions, counts and excessive inputs', () => {
  const price = { unit: 'ft', amount: '1' };
  for (const value of [undefined, null, '', ' ', '1.2.3', 'Infinity', '1e-2', '-1', '2,500', '1'.repeat(257)]) {
    for (const length of [
      { unit: 'ft-in', feet: '2', inches: value },
      { unit: 'ft-in', feet: value, inches: '1' },
      { unit: 'mm', value },
    ]) {
      assert.throws(() => calculateEstimate(singleLine({ kind: 'linear', length }, price)), EstimationItemError);
    }
    const count = singleLine({ kind: 'count', count: value }, { unit: 'each', amount: '2' });
    assert.throws(() => calculateEstimate(count), EstimationItemError);
    assert.throws(() => calculateEstimate(singleLine(linear, { unit: 'm', amount: value })), EstimationItemError);
  }
  assert.throws(() => calculateEstimate(singleLine({ kind: 'area', first: linear.length }, { unit: 'm2', amount: '1' })), /Width is required/);
  assert.throws(() => calculateEstimate(singleLine({ kind: 'count', count: '0' }, { unit: 'each', amount: '1' })), /positive integer/);
  assert.throws(() => divide(zero, zero), /divide by zero/);
});

test('preserves exact totals past floating point limits and prevents tiny nonzero amounts displaying as zero', () => {
  const count = { kind: 'count', count: '9007199254740993' };
  assert.equal(calculateEstimate(singleLine(count, { unit: 'each', amount: '0.001' })).subtotal, '9007199254740.993');
  const tiny = calculateEstimate(singleLine(linear, { unit: 'ft', amount: '0.0000000000000000000000001' }));
  assert.notEqual(tiny.subtotal, '0');
  const oneInch = { kind: 'linear', length: { unit: 'ft-in', feet: '0', inches: '1' } };
  const project = singleLine(oneInch, { unit: 'ft', amount: '1' });
  const room = project.spaces[0];
  room.items = Array.from({ length: 12 }, (_, index) => ({ ...room.items[0], id: String(index) }));
  assert.equal(calculateEstimate(project).subtotal, '1');
});

test('rejects missing rooms and duplicate IDs before totals can be associated with the wrong line', () => {
  const project = structuredClone(syntheticProject);
  assert.throws(() => calculateEstimate({ ...project, spaces: [] }), /at least one room/);
  const [room] = project.spaces;
  assert.throws(() => calculateEstimate({ ...project, spaces: [room, room] }), /duplicate rooms/);
  room.items.push(room.items[0]);
  assert.throws(() => calculateEstimate(project), /duplicate BOQ/);
});
