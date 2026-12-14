import { parseRate } from '../../src/estimation/estimate.js';
import { isCompatibleRate, rateUnits } from '../../src/estimation/measurement.js';
import { setMeasurementKind } from './estimate-draft.js';

export function validateRateUnit(libraries, rateId, unit) {
  if (!Object.values(rateUnits).some((units) => units.includes(unit))) {
    throw new Error('Choose a supported pricing unit.');
  }
  const conflicts = libraries.items.filter((item) =>
    rateId && item.rateId === rateId && !isCompatibleRate(item.kind, unit));
  if (conflicts.length) {
    const names = conflicts.map((item) => item.name).join(', ');
    throw new Error(`This unit is incompatible with ${names}. Choose a compatible unit or create a separate rate.`);
  }
}

export function validateLibraryEntry(libraries, library, entry) {
  if (!entry.name?.trim()) throw new Error('Enter a name.');
  if (library === 'packages') {
    if (!Array.isArray(entry.itemIds) || !entry.itemIds.length || new Set(entry.itemIds).size !== entry.itemIds.length) {
      throw new Error('Choose at least one service and include each service once.');
    }
    for (const id of entry.itemIds) {
      const service = libraries.items.find((item) => item.id === id);
      if (!service) throw new Error('Choose existing services for the package.');
      validateLibraryEntry(libraries, 'items', service);
    }
  }
  if (library === 'rates') {
    validateRateUnit(libraries, entry.id, entry.unit);
    parseRate(entry.amount);
  }
  if (library === 'items') {
    if (entry.materialOptions !== undefined && (!Array.isArray(entry.materialOptions)
      || entry.materialOptions.some((key) => !libraries.materials.some((material) => material.id === key)))) {
      throw new Error('Choose available material options.');
    }
    if (!Object.hasOwn(rateUnits, entry.kind)) throw new Error('Choose a measurement type.');
    const rate = libraries.rates.find(({ id }) => id === entry.rateId);
    if (!rate) throw new Error('Select an existing demo rate for this item.');
    if (!isCompatibleRate(entry.kind, rate.unit)) {
      throw new Error('Select a rate that matches the measurement type.');
    }
    parseRate(rate.amount);
    if (entry.materialId && !libraries.materials.some(({ id }) => id === entry.materialId)) {
      throw new Error('Select an existing material or choose None.');
    }
  }
}

export function catalogueIssue(libraries, entry) {
  if (libraries.brief) return '';
  try {
    validateLibraryEntry(libraries, 'items', entry);
    return '';
  } catch (error) {
    return `${entry.name} — ${error.userMessage ?? error.message} Update the link in Libraries before use. Saved BOQs are unchanged.`;
  }
}

// Read the current catalogue only when adding a line. Existing lines own their values.
export function createCatalogueItem(libraries, entryId, itemId, system) {
  const entry = libraries.items.find(({ id }) => id === entryId);
  if (!entry) throw new Error('Choose an available item.');
  if (libraries.brief) return setMeasurementKind({ id: itemId, label: entry.name }, entry.kind, system);
  validateLibraryEntry(libraries, 'items', entry);
  const rate = libraries.rates.find(({ id }) => id === entry.rateId);
  const material = libraries.materials.find(({ id }) => id === entry.materialId);
  const item = setMeasurementKind({ id: itemId, label: entry.name }, entry.kind, system);
  if (entry.trade !== undefined) item.trade = entry.trade;
  if (material) item.material = material.name;
  if (material?.specification !== undefined) item.specification = material.specification;
  if (material?.finish) item.finish = material.finish;
  if (entry.remarks) item.remarks = entry.remarks;
  item.rate = { amount: rate.amount, unit: rate.unit };
  return item;
}
