import { setMeasurementKind } from './estimate-draft.js';
import { isCompatibleRate } from '../../src/estimation/measurement.js';

// Only single, independent measurements can be edited in place. The full editor
// retains unit changes, linked data and multi-part takeoffs.
export function dimensionsFor(item) {
  if (item.useRoomSize || item.additionalMeasurements?.length) return [];
  const part = item.measurement;
  if (part.kind === 'linear') return [['length', 'Length']];
  if (part.kind !== 'area') return [];
  return part.area ? [['area', 'Area']] : [['first', 'Length'], ['second', 'Width']];
}

export function hasDimension(item, field) {
  const [key, property] = field.split('.');
  if (!dimensionsFor(item).some(([name]) => name === key)) return false;
  const dimension = item.measurement[key];
  return dimension.unit === 'ft-in' ? ['feet','inches'].includes(property) : property === 'value';
}

export function changeDimension(item, field, value) {
  if (!hasDimension(item,field)) return false;
  const [key, property] = field.split('.');
  item.measurement[key][property] = value;
  return true;
}

export function entryField(item) {
  const first = dimensionsFor(item)[0];
  if (first) return first[0] + (item.measurement[first[0]].unit === 'ft-in' ? '.feet' : '.value');
  return item.measurement.kind === 'count' && !item.useRoomSize && !item.additionalMeasurements?.length ? 'count' : 'label';
}

// Reuse pricing and specifications without carrying an old quantity, client
// service link or room-specific remarks into the new line.
export function reuseItem(source, id, system) {
  const item = setMeasurementKind({id, label: source.label}, source.measurement.kind, system);
  for (const field of ['trade','material','finish','specification']) {
    if (source[field] !== undefined) item[field] = source[field];
  }
  if (isCompatibleRate(item.measurement.kind, source.rate?.unit)) {
    item.rate = {unit:source.rate.unit, amount:source.rate.amount ?? ''};
  }
  return item;
}
