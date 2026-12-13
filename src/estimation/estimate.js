import { add, formatDecimal, multiply, parseDecimal, zero } from './decimal.js';
import { measureItem } from './measurement.js';

/** @typedef {{value: string, unit: 'ft'|'in'|'m'|'cm'|'mm'} | {unit: 'ft-in', feet: string, inches: string}} Dimension */
/** @typedef {(
 *   {kind: 'area', first: Dimension, second: Dimension} |
 *   {kind: 'area', area: {unit: 'ft2'|'m2'|'cm2'|'mm2', value: string}} |
 *   {kind: 'linear', length: Dimension} |
 *   {kind: 'count', count: string} |
 *   {kind: 'lumpSum'}
 * )} Measurement */
/** @typedef {{amount: string, unit: 'ft'|'in'|'m'|'cm'|'mm'|'ft2'|'m2'|'cm2'|'mm2'|'each'|'lot'}} Rate */
/** @typedef {{id: string, measurement: Measurement, additionalMeasurements?: Measurement[], rate?: Rate}} EstimationItem */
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

export function parseRate(amount) {
  return parseDecimal(amount, 'Rate amount');
}

function calculateLine(item, spaceId) {
  try {
    const rate = parseRate(item.rate?.amount);
    const { quantity, parts } = measureItem(item, item.rate.unit);
    return { rate, quantity, parts, amount: multiply(quantity, rate) };
  } catch (cause) {
    throw new EstimationItemError(spaceId, item.id, cause);
  }
}

function formatLine(item, { rate, quantity, parts, amount }) {
  return {
    itemId: item.id,
    quantity: formatDecimal(quantity),
    ...(parts.length > 1 ? { quantities: parts.map(formatDecimal) } : {}),
    rate: { amount: formatDecimal(rate), unit: item.rate.unit },
    amount: formatDecimal(amount),
  };
}

/** Calculate one line independently so editors can show feedback on incomplete drafts. */
export function calculateEstimateLine(item, spaceId) {
  return formatLine(item, calculateLine(item, spaceId));
}

// Keep exact amounts in memory for filtered and grouped totals, never in JSON.
export function evaluateRow(item, spaceId) {
  try {
    const result = calculateLine(item, spaceId);
    return { line: formatLine(item, result), amount: result.amount };
  } catch (error) {
    if (!(error instanceof EstimationItemError)) throw error;
    return { error: error.cause.userMessage ?? error.cause.message };
  }
}

export function subtotalRows(rows) {
  if (rows.some((row) => !row.amount)) return undefined;
  return formatDecimal(rows.reduce((sum, row) => add(sum, row.amount), zero));
}

/**
 * Calculate an estimate in the project's single currency. All rates use that currency.
 * Arithmetic is exact. Repeating decimals are truncated only when serialized.
 * An invalid line rejects the estimate.
 * @param {Project} project
 */
export function calculateEstimate(project) {
  if (!Array.isArray(project?.spaces) || !project.spaces.length) {
    throw new TypeError('Add at least one room to the project.');
  }
  const spaceIds = new Set();
  let subtotal = zero;
  const spaces = project.spaces.map((space) => {
    if (!space?.id || spaceIds.has(space.id) || !Array.isArray(space.items)) {
      throw new TypeError('Check the room list for missing or duplicate rooms.');
    }
    spaceIds.add(space.id);
    const itemIds = new Set();
    let spaceSubtotal = zero;
    const lines = space.items.map((item) => {
      if (!item?.id || itemIds.has(item.id)) {
        throw new TypeError('Check this room for missing or duplicate BOQ item IDs.');
      }
      itemIds.add(item.id);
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
