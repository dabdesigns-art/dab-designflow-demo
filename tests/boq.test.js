import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEstimateLine, evaluateRow, subtotalRows } from '../src/estimation/estimate.js';
import { createSampleProject, requirementError, setMeasurementKind } from '../apps/web/estimate-draft.js';
import { tradeTotals, editRows, projectRows, groupRows, filterRows } from '../apps/web/boq.js';
import { catalogueIssue, createCatalogueItem } from '../apps/web/catalogue.js';
import { comparisonMarkup, reportMarkup } from '../apps/web/report.js';
import { combineAmounts, compareRevisions } from '../apps/web/revisions.js';
import { createDemoStore } from '../apps/web/prototype-store.js';

function setup() {
  const storage = () => {
    const data = new Map();
    return { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  };
  const store = createDemoStore({ storage: storage(), session: storage() });
  store.signIn('demo-professional');
  const project = store.createProject('Synthetic sample', 'professional', true);
  project.spaces.push({ id: 'study', name: 'Study', items: [] });
  return { store, project };
}

test('multi-part area combines imperial and metric measurements before pricing', () => {
  const item = createSampleProject().spaces[0].items[0];
  item.additionalMeasurements = [{ kind: 'area', first: { unit: 'm', value: '0.3048' }, second: { unit: 'mm', value: '609.6' } }];
  const line = calculateEstimateLine(item);
  assert.deepEqual(line.quantities, ['184.375', '2']);
  assert.equal(line.quantity, '186.375');
  assert.equal(line.amount, '25160.625');
  assert.equal(requirementError(item), '');
  item.additionalMeasurements[0].first.value = '';
  assert.match(requirementError(item), /Measurement 2.*required/);
  assert.match(evaluateRow(item).error, /Measurement 2/);
  item.additionalMeasurements[0] = { kind: 'count', count: '1' };
  assert.throws(() => calculateEstimateLine(item), /same measurement type/);
  setMeasurementKind(item, 'lumpSum');
  assert.equal(item.additionalMeasurements, undefined);
  item.rate.amount = '100';
  item.additionalMeasurements = [{ kind: 'lumpSum' }];
  assert.throws(() => calculateEstimateLine(item), /one lot/);
});

test('repeating conversions sum exactly across entries and filtered rows', () => {
  const part = { kind: 'linear', length: { unit: 'in', value: '1' } };
  const item = { measurement: part, additionalMeasurements: [part, part, part], rate: { unit: 'ft', amount: '1' } };
  const row = evaluateRow(item);
  assert.equal(subtotalRows([row, row, row]), '1');
  assert.equal(subtotalRows([row, evaluateRow({ ...item, rate: null })]), undefined);
  assert.equal(subtotalRows([]), '0');
});

test('a bad extra measurement blocks revision creation without changing the prior snapshot', () => {
  const { store, project } = setup();
  const original = store.saveRevision(project.id);
  const item = project.spaces[0].items[2];
  item.additionalMeasurements = [{ kind: 'count', count: '1.5' }];
  store.saveProject(project);
  assert.throws(() => store.saveRevision(project.id), /Measurement 2.*positive integer/);
  assert.deepEqual(store.listRevisions(project.id), [original]);
  assert.equal(subtotalRows(projectRows(project).map((row) => evaluateRow(row.item))), undefined);
});

test('an exact trade subtotal survives serialization and differs from adding truncated line strings', () => {
  const { store, project } = setup();
  const source = project.spaces[0].items[1];
  source.measurement.length = { unit: 'in', value: '4' };
  source.rate.amount = '1';
  project.spaces[0].items = [1, 2, 3].map((id) => ({ ...source, id: String(id) }));
  store.saveProject(project);
  const snapshot = store.getRevision(store.saveRevision(project.id).id);
  assert.equal(snapshot.tradeTotals[0].subtotal, '1');
  assert.equal(snapshot.estimate.subtotal, '1');
  assert.notEqual(combineAmounts(snapshot.estimate.spaces[0].lines.map((line) => line.amount)), '1');
  assert.match(reportMarkup(snapshot, 'trade'), /Carpentry subtotal<\/th><td>₹1.00/);
});

test('room and trade filters intersect with search and groups preserve item order', () => {
  const { project } = setup();
  project.spaces[0].items[1].finish = 'Satin gold';
  const rows = projectRows(project);
  assert.equal(filterRows(rows, { search: 'GOLD', trade: 'Carpentry', room: 'living-room' })[0].number, 2);
  assert.equal(filterRows(rows, { search: 'gold', room: 'study' }).length, 0);
  assert.deepEqual([...groupRows(rows, 'trade').keys()], ['Flooring', 'Carpentry', 'Electrical']);
  assert.equal(groupRows(rows, 'room').size, 1);
});

test('bulk edits reject empty, stale or mixed selections atomically and move in order', () => {
  const { project } = setup();
  const original = structuredClone(project);
  const keys = new Set(projectRows(project).map(({ key }) => key));
  assert.throws(() => editRows(project, keys, 'rate', { unit: 'ft2', amount: '8' }), /same compatible/);
  assert.throws(() => editRows(project, keys, 'rate', { unit: 'ft2', amount: '' }), /required/);
  assert.throws(() => editRows(project, keys, 'trade', ' '), /trade/);
  assert.throws(() => editRows(project, new Set(['missing']), 'delete'), /selected/);
  assert.throws(() => editRows(project, keys, 'room', 'missing'), /destination/);
  const moved = editRows(project, keys, 'room', 'study');
  assert.deepEqual(moved[1].items, project.spaces[0].items);
  assert.equal(moved[0].items.length, 0);
  assert.deepEqual(project, original);
  project.spaces[1].items.push(structuredClone(project.spaces[0].items[2]));
  assert.throws(() => editRows(project, keys, 'room', 'study'), /matching item ID/);
  assert.equal(project.spaces[0].items.length, 3);
});

test('deep duplication, bulk changes, reorder and delete preserve original identities', () => {
  const { project } = setup();
  const key = new Set([projectRows(project)[0].key]);
  assert.throws(() => editRows(project, key, 'up'), /within/);
  project.spaces = editRows(project, key, 'duplicate', null, () => 'copy');
  const items = project.spaces[0].items;
  items[1].measurement.first.feet = '8';
  assert.equal(items[0].measurement.first.feet, '14');
  const both = new Set(projectRows(project).slice(0, 2).map((row) => row.key));
  project.spaces = editRows(project, both, 'rate', { amount: '0', unit: 'ft2' });
  project.spaces = editRows(project, both, 'trade', ' Trim ');
  assert.equal(tradeTotals(project)[0].subtotal, '0');
  assert.equal(project.spaces[0].items[1].trade, 'Trim');
  project.spaces = editRows(project, key, 'down');
  assert.equal(project.spaces[0].items[0].id, 'copy');
  assert.equal(editRows(project, both, 'delete')[0].items.length, 2);
});

test('legacy catalogue entries fail visibly and new lines snapshot material and notes', () => {
  const { store } = setup();
  const data = store.getLibraries();
  const entry = data.items[0];
  entry.remarks = 'Test note';
  data.materials[0].finish = 'Satin';
  const item = createCatalogueItem(data, entry.id, 'new');
  data.materials[0].finish = 'Gloss';
  data.rates[0].unit = 'lot';
  const before = structuredClone(data);
  assert.match(catalogueIssue(data, entry), /Update the link/);
  assert.deepEqual(data, before);
  assert.equal(item.finish, 'Satin');
  assert.equal(item.remarks, 'Test note');
  assert.equal(item.rate.unit, 'ft2');
});

test('revision comparison captures moves, removals, additions, counts, rates and exact differences', () => {
  const { store, project } = setup();
  const original = store.saveRevision(project.id);
  const items = project.spaces[0].items;
  items.splice(1, 1);
  items[1].additionalMeasurements = [{ kind: 'count', count: '2' }];
  items[1].rate.amount = '800.125';
  project.spaces[1].items.push(items.shift(), createCatalogueItem(store.getLibraries(), 'setup', 'setup'));
  store.saveProject(project);
  const changed = store.saveRevision(project.id);
  const diff = compareRevisions(original, changed);
  assert.deepEqual(diff.changes.map((change) => change.status), ['Modified', 'Removed', 'Modified', 'Added']);
  assert.deepEqual(diff.changes[0].fields, ['Room']);
  assert.deepEqual(diff.changes[2].fields, ['Measurement', 'Quantity', 'Rate', 'Amount']);
  assert.equal(diff.changes[2].delta, '1301');
  assert.equal(diff.delta, '-2279');
  assert.match(comparisonMarkup(original, changed), /6 NOS → 8 NOS/);
  assert.deepEqual(store.getRevision(original.id), original);
  assert.equal(compareRevisions(changed, changed).changes.length, 0);
  assert.throws(() => compareRevisions(original, { project: { id: 'another' } }), /same project/);
});

test('saved comparisons handle repeated room-local IDs and sub-paisa differences', () => {
  const { store, project } = setup();
  project.spaces[1].items.push(structuredClone(project.spaces[0].items[0]));
  store.saveProject(project);
  const before = store.saveRevision(project.id);
  project.spaces[1].items[0].finish = 'Matte';
  store.saveProject(project);
  const { changes } = compareRevisions(before, store.saveRevision(project.id));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].to.room, 'Study');
  assert.equal(combineAmounts(['1.001', '1'], true), '-0.001');
  assert.equal(combineAmounts(['9'.repeat(300), '1']), '1' + '0'.repeat(300));
});

test('all report views use escaped snapshot details, totals and trace, including older snapshots', () => {
  const { store, project } = setup();
  const item = project.spaces[0].items[2];
  Object.assign(item, { remarks: '<script>', finish: 'Matte', additionalMeasurements: [{ kind: 'count', count: '2' }] });
  store.saveProject(project);
  const saved = store.saveRevision(project.id);
  for (const view of ['room', 'trade', 'consolidated']) {
    const html = reportMarkup(saved, view);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /Matte/);
    assert.match(html, /6 units = 6 NOS/);
    assert.equal(saved.estimate.subtotal,'35770.625');
    assert.match(html, /35,770\.63/);
    assert.match(html, /<thead>/);
    assert.equal(html.split('Ceiling downlights').length, 2);
  }
  delete saved.tradeTotals;
  assert.match(reportMarkup(saved, 'trade'), /Legacy trade subtotals/);
});
