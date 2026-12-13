import { calculateEstimate, calculateEstimateLine, EstimationItemError } from '../../src/estimation/estimate.js';
import { measureItem, rateUnits } from '../../src/estimation/measurement.js';

export const measurementLabels = Object.freeze({
  area: 'Area',
  linear: 'Linear',
  count: 'Unit count',
  lumpSum: 'Lump sum',
});

export const measurementSystems = Object.freeze({
  imperial: Object.freeze({ label: 'Imperial (feet and inches)', dimension: 'ft-in', area: 'ft2', linear: 'ft' }),
  metric: Object.freeze({ label: 'Metric', dimension: 'm', area: 'm2', linear: 'm' }),
});
export const defaultMeasurementSystem = 'imperial';

export function emptyDimension(unit) {
  return unit === 'ft-in' ? { unit, feet: '', inches: '' } : { unit, value: '' };
}

export function setMeasurementKind(item, kind, system = defaultMeasurementSystem) {
  if (!Object.hasOwn(measurementLabels, kind)) {
    throw new RangeError('Unknown measurement type');
  }

  const defaults = measurementSystems[system];
  const dimension = () => emptyDimension(defaults.dimension);
  const measurements = {
    area: () => ({ kind, first: dimension(), second: dimension() }),
    linear: () => ({ kind, length: dimension() }),
    count: () => ({ kind, count: '' }),
    lumpSum: () => ({ kind }),
  };
  item.measurement = measurements[kind]();
  delete item.additionalMeasurements;
  item.rate = { amount: '', unit: defaults[kind] ?? rateUnits[kind][0] };
  return item;
}

export function createItem(id, label = '', system = defaultMeasurementSystem) {
  return setMeasurementKind({ id, label }, 'area', system);
}

export function createSampleProject() {
  const dimension = (feet, inches) => ({ unit: 'ft-in', feet, inches });
  return {
    id: 'sample-residential',
    currency: 'INR',
    spaces: [{
      id: 'living-room',
      items: [
        {
          id: 'flooring', label: 'Engineered wood flooring',
          measurement: { kind: 'area', first: dimension('14', '9'), second: dimension('12', '6') },
          rate: { amount: '135', unit: 'ft2' },
        },
        {
          id: 'skirting', label: 'Timber skirting',
          measurement: { kind: 'linear', length: dimension('48', '0') },
          rate: { amount: '85', unit: 'ft' },
        },
        {
          id: 'lighting', label: 'Ceiling downlights',
          measurement: { kind: 'count', count: '6' },
          rate: { amount: '850', unit: 'each' },
        },
      ],
    }],
  };
}

// Guest checks stop at measurement validation. Rates and totals stay behind sign-in.
export function requirementError(item) {
  if (!item.label?.trim()) return 'Enter an item name.';
  try {
    measureItem(item, rateUnits[item.measurement.kind]?.[0]);
    return '';
  } catch (error) {
    return error.userMessage ?? error.message;
  }
}

export function describeIssue(project, error) {
  if (!(error instanceof EstimationItemError)) return error.userMessage ?? error.message;
  const room = project.spaces.find(({ id }) => id === error.spaceId);
  const item = room.items.find(({ id }) => id === error.itemId);
  return `${room.name} · ${item.label || 'Untitled item'} — ${error.cause.userMessage ?? error.cause.message}`;
}

export function evaluateDraft(project, activeRoomId) {
  let issue;
  try {
    const estimate = calculateEstimate(project);
    return {
      estimate,
      lines: new Map(estimate.spaces.filter((space) => !activeRoomId || space.spaceId === activeRoomId).flatMap((space) =>
        space.lines.map((line) => [line.itemId, { line }]))),
    };
  } catch (error) {
    if (!(error instanceof EstimationItemError)) throw error;
    issue = describeIssue(project, error);
  }

  const lines = new Map();
  for (const space of project.spaces) {
    if (activeRoomId && activeRoomId !== space.id) continue;
    for (const item of space.items) {
      try {
        lines.set(item.id, { line: calculateEstimateLine(item, space.id) });
      } catch (error) {
        if (!(error instanceof EstimationItemError)) throw error;
        lines.set(item.id, { error: error.cause.userMessage ?? error.cause.message });
      }
    }
  }
  return { estimate: null, lines, issue };
}
