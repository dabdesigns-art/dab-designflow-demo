import { measure } from '../../src/estimation/measurement.js';
import { parseDecimal } from '../../src/estimation/decimal.js';
import { evaluateRow, subtotalRows } from '../../src/estimation/estimate.js';
import { projectRows } from './boq.js';
import { createCatalogueItem } from './catalogue.js';
import { createItem, requirementError } from './estimate-draft.js';

export const properties = {
  Residential: ['Apartment', 'House', 'Other'],
  Commercial: ['Office', 'Retail', 'Other'],
};
export const workTypes = ['New interiors', 'Renovation', 'Selected work'];
export const stepNames = ['Project', 'Rooms', 'Services', 'Review'];

export function startGuide(project) {
  project.category ??= ['Office', 'Retail'].includes(project.propertyType) ? 'Commercial' : 'Residential';
  project.workType ??= workTypes[0];
  project.step ??= 0;
  return project;
}

export function roomSize(mode, system) {
  if (mode === 'area') return { kind: 'area', area: { unit: system === 'metric' ? 'm2' : 'ft2', value: '' } };
  if (mode === 'dimensions') {
    const measurement = createItem('', '', system).measurement;
    for (const d of [measurement.first, measurement.second]) if (d.unit === 'ft-in') d.inches = '0';
    return measurement;
  }
  return undefined;
}

export function syncSize(room) {
  for (const item of room.items) {
    if (!item.useRoomSize) continue;
    if (room.size) item.measurement = structuredClone(room.size);
    else delete item.useRoomSize;
  }
}

export function addServices(room, libraries, ids, system, id = () => crypto.randomUUID()) {
  const present = new Set(room.items.map((item) => item.serviceId));
  const entries = [...new Set(ids)].filter((key) => !present.has(key));
  if (!entries.length) throw new Error('These services are already selected for this room.');
  const additions = entries.map((key) => {
    const item = createCatalogueItem(libraries, key, id(), system);
    if (libraries.brief) delete item.rate;
    item.serviceId = key;
    if (item.measurement.kind === 'area' && room.size) {
      item.measurement = structuredClone(room.size);
      item.useRoomSize = true;
    }
    if (item.measurement.length?.unit === 'ft-in') item.measurement.length.inches = '0';
    return item;
  });
  room.items.push(...additions);
  return additions;
}

export function serviceError(item) {
  const issue = requirementError(item);
  return issue.startsWith('Count must be a positive integer')
    ? 'Enter a whole number greater than zero, for example 3.' : issue;
}

export function guideIssue(project, through = 3) {
  if (!project.name?.trim()) return { step: 0, message: 'Give your project a name so you can find it later.' };
  if (!Object.hasOwn(properties, project.category) || !properties[project.category].includes(project.propertyType)
    || !workTypes.includes(project.workType)) return { step: 0, message: 'Choose a project, property and work type.' };
  if (project.budget) {
    try { parseDecimal(project.budget, 'Budget'); }
    catch { return { step: 0, message: 'Enter a budget in rupees using digits, or leave it blank.' }; }
  }
  if (through < 1) return;
  if (!project.spaces.length) return { step: 1, message: 'Add at least one room.' };
  for (const room of project.spaces) {
    if (room.size) {
      try { measure(room.size, 'ft2'); }
      catch (issue) {
        return { step: 1, room, message: `${room.name} — ${issue.userMessage ?? issue.message} You can also choose “Not sure yet”.` };
      }
    }
  }
  if (through < 2) return;
  for (const room of project.spaces) {
    for (const item of room.items) {
      const error = serviceError(item);
      if (error) return { step: 2, room, item, message: `${room.name} · ${item.label} — ${error}` };
    }
  }
  if (!project.spaces.some((room) => room.items.length)) return { step: 2, message: 'Choose at least one service for your project.' };
}

export function serviceTotals(project) {
  return [...Map.groupBy(projectRows(project), ({ item }) => item.label)].map(([name, rows]) => ({
    name, subtotal: subtotalRows(rows.map(({ item, room }) => evaluateRow(item, room.id))),
  }));
}
