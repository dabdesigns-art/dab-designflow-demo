import { add, formatDecimal, multiply, parseDecimal, zero } from './decimal.js';
import { measure } from './measurement.js';

/** @typedef {{value: string, unit: 'ft'|'in'|'m'|'cm'|'mm'} | {unit: 'ft-in', feet: string, inches: string}} Dimension */
/** @typedef {(
 *   {kind: 'area', first: Dimension, second: Dimension} |
 *   {kind: 'linear', length: Dimension} |
 *   {kind: 'count', count: string} |
 *   {kind: 'lumpSum'}
 * )} Measurement */
/** @typedef {{amount: string, unit: 'ft'|'in'|'m'|'cm'|'mm'|'ft2'|'m2'|'cm2'|'mm2'|'each'|'lot'}} Rate */
/** @typedef {{id: string, measurement: Measurement, rate?: Rate}} EstimationItem */
/** @typedef {{id: string, items: EstimationItem[]}} Space */
/** @typedef {{id: string, currency: string, spaces: Space[]}} Project */

export class EstimationItemError extends Error {
  constructor(spaceId, itemId, cause) {
    super(`Space "${spaceId}", item "${itemId}": ${cause.message}`, { cause });
    this.name = 'EstimationItemError';
    this.spaceId = spaceId;
    this.itemId = itemId;
  }
}

function calculateLine(item, spaceId) {
  try {
    if (item.rate?.amount == null || item.rate.amount === '') {
      throw new TypeError('Rate amount is required');
    }

    const rate = parseDecimal(item.rate.amount, 'rate amount');
    const quantity = measure(item.measurement, item.rate.unit);
    return { rate, quantity, amount: multiply(quantity, rate) };
  } catch (cause) {
    throw new EstimationItemError(spaceId, item.id, cause);
  }
}

function formatLine(item, { rate, quantity, amount }) {
  return {
    itemId: item.id,
    quantity: formatDecimal(quantity),
    rate: { amount: formatDecimal(rate), unit: item.rate.unit },
    amount: formatDecimal(amount),
  };
}

/** Calculate one line independently so editors can show feedback on incomplete drafts. */
export function calculateEstimateLine(item, spaceId) {
  return formatLine(item, calculateLine(item, spaceId));
}

/**
 * Calculate an estimate in the project's single currency. All rates use that currency.
 * Arithmetic is exact. Repeating decimals are truncated only when serialized.
 * An invalid line rejects the estimate.
 * @param {Project} project
 */
export function calculateEstimate(project) {
  let subtotal = zero;
  const spaces = project.spaces.map((space) => {
    let spaceSubtotal = zero;
    const lines = space.items.map((item) => {
      const line = calculateLine(item, space.id);
      spaceSubtotal = add(spaceSubtotal, line.amount);
      return formatLine(item, line);
    });

    subtotal = add(subtotal, spaceSubtotal);
    return { spaceId: space.id, lines, subtotal: formatDecimal(spaceSubtotal) };
  });

  return {
    projectId: project.id,
    currency: project.currency,
    spaces,
    subtotal: formatDecimal(subtotal),
  };
}
