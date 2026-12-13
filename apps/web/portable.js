import { calculateEstimate, calculateEstimateLine } from '../../src/estimation/estimate.js';
import { dimensionUnits, rateUnits } from '../../src/estimation/measurement.js';
import { validateLibraryEntry } from './catalogue.js';
import { tradeName, tradeTotals } from './boq.js';
import { guideIssue, serviceTotals } from './client-requirements.js';
import { measure } from '../../src/estimation/measurement.js';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function unique(records, name) {
  check(Array.isArray(records), `Missing ${name} list.`);
  const seen = new Set();
  for (const entry of records) {
    check(typeof entry?.id === 'string' && entry.id.trim() && !seen.has(entry.id), `Invalid or repeated ${name} ID.`);
    seen.add(entry.id);
  }
}

function strings(record, fields) {
  for (const key of fields) {
    check(record[key] === undefined || typeof record[key] === 'string', `Invalid ${key} field.`);
  }
}

function validateProject(project) {
  strings(project, ['name', 'notes', 'propertyType', 'id', 'ownerId', 'category', 'budget', 'workType', 'location']);
  check(project.step === undefined || [0, 1, 2, 3].includes(project.step), 'Invalid guide step.');
  check(project.id && project.name?.trim() && ['professional', 'client'].includes(project.mode)
    && project.currency === 'INR' && [undefined, 'metric', 'imperial'].includes(project.measurementSystem),
  'Invalid project information or unsupported currency.');
  unique(project.spaces, 'room');
  const names = new Set();
  for (const room of project.spaces) {
    if (room.size !== undefined) {
      check(room.size?.kind === 'area', 'Invalid room size.');
      measure(room.size, 'ft2');
    }
    strings(room, ['name', 'notes']);
    const key = room.name?.trim().replace(/\s+/g, ' ').toLowerCase();
    check(key && !names.has(key), 'Missing or repeated room name.');
    names.add(key);
    unique(room.items, 'item');
    for (const item of room.items) {
      strings(item, ['label', 'trade', 'material', 'finish', 'specification', 'remarks', 'serviceId']);
      if (item.useRoomSize) check(room.size && equal(room.size, item.measurement), 'Review the linked room size.');
      check(item.label?.trim(), 'Complete every item description first.');
      check(item.additionalMeasurements === undefined || Array.isArray(item.additionalMeasurements), 'Invalid measurement list.');
      for (const part of [item.measurement, ...(item.additionalMeasurements ?? [])]) {
        check(typeof part?.kind === 'string' && Object.hasOwn(rateUnits, part.kind), 'Unknown measurement.');
        const dimensions = part.kind === 'area' && !part.area ? [part.first, part.second] : part.kind === 'linear' ? [part.length] : [];
        for (const d of dimensions) check(dimensionUnits.includes(d?.unit), 'Invalid dimension unit.');
      }
    }
  }
  if (project.category && project.mode === 'client' && project.spaces.some((room) => room.items.length)) {
    const issue = guideIssue(project);
    if (issue) throw new Error(issue.message);
  }
  return calculateEstimate(project);
}

export function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

export function validateBackup(data) {
  check(data?.format === 'dab-designflow-project' && data.version === 1, 'Unsupported project backup or version.');
  const { project, libraries, revisions } = data;
  check(project && libraries, 'Missing project or libraries.');
  validateProject(project);
  for (const key of ['materials', 'rates', 'items', 'packages']) {
    if (key === 'packages' && libraries.packages === undefined) continue;
    unique(libraries[key], key);
    for (const entry of libraries[key]) {
      strings(entry, ['name', 'trade', 'specification', 'finish', 'remarks', 'materialId', 'rateId', 'unit', 'kind']);
      validateLibraryEntry(libraries, key, entry);
    }
  }
  unique(revisions, 'revision');
  revisions.forEach((revision, index) => {
    const snapshot = revision.project;
    check(revision.number === index + 1 && typeof revision.createdAt === 'string' && Number.isFinite(Date.parse(revision.createdAt))
      && snapshot?.id === project.id && snapshot.ownerId === project.ownerId && snapshot.mode === project.mode,
    'Invalid revision order, date or ownership.');
    const estimate = validateProject(snapshot);
    check(estimate.spaces.some((room) => room.lines.length) && equal(estimate, revision.estimate)
      && (revision.serviceTotals === undefined || equal(serviceTotals(snapshot), revision.serviceTotals))
      && (revision.tradeTotals === undefined || equal(tradeTotals(snapshot), revision.tradeTotals)),
    `Revision ${revision.number} differs from its saved measurements or totals. Restore cancelled.`);
  });
  return data;
}

export function projectBackup(project, libraries, revisions) {
  return validateBackup(structuredClone({ format: 'dab-designflow-project', version: 1, project, libraries,
    revisions: [...revisions].sort((a, b) => a.number - b.number) }));
}

export function restoreCopy(data, name, ownerId, id) {
  validateBackup(data);
  check(name.trim() && name.length <= 100, 'Enter a new project name up to 100 characters.');
  const { project, libraries, revisions } = structuredClone(data);
  const projectId = id();
  Object.assign(project, { id: projectId, ownerId, name: name.trim(), draftVersion: 0 });
  for (const revision of revisions) {
    revision.id = id();
    // Only remap identity references. All historical values remain as supplied.
    Object.assign(revision.project, { id: projectId, ownerId });
    revision.estimate.projectId = projectId;
  }
  return { project, libraries, revisions };
}

export function templateFrom(project, name, scope = 'project', target) {
  check(name.trim() && name.length <= 100, 'Enter a template name up to 100 characters.');
  check(['project', 'room', 'trade'].includes(scope), 'Unknown template scope.');
  const spaces = structuredClone(project.spaces)
    .filter((room) => scope !== 'room' || room.id === target);
  if (scope === 'trade') {
    for (const room of spaces) room.items = room.items.filter((item) => tradeName(item) === target);
  }
  const selected = spaces.filter((room) => scope !== 'trade' || room.items.length);
  check(selected.some((room) => room.items.length), 'Choose a BOQ with at least one item.');
  for (const room of selected) {
    for (const item of room.items) {
      check(item.label?.trim(), 'Enter a description for each template item.');
      calculateEstimateLine(item, room.id);
    }
  }
  return { name: name.trim(), scope, measurementSystem: project.measurementSystem ?? 'imperial',
    currency: project.currency, spaces: selected };
}

export function instantiate(template, id) {
  const spaces = structuredClone(template.spaces);
  for (const room of spaces) {
    room.id = id();
    for (const item of room.items) item.id = id();
  }
  return { spaces, currency: template.currency, measurementSystem: template.measurementSystem };
}
