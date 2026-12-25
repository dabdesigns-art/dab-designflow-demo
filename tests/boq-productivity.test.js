import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleProject } from '../apps/web/estimate-draft.js';
import { projectRows, editRows } from '../apps/web/boq.js';
import { rowMarkup } from '../apps/web/boq-sheet.js';
import { changeDimension, dimensionsFor, entryField, reuseItem } from '../apps/web/boq-entry.js';
import { calculateEstimateLine, evaluateRow } from '../src/estimation/estimate.js';

const sample = () => createSampleProject().spaces[0].items;

test('inline feet and inches preserve fractional inputs and reject invalid quantities', () => {
  const [item] = sample();
  assert.equal(entryField(item), 'first.feet');
  for (const [key, value] of Object.entries({
    'first.feet': '6', 'first.inches': '6', 'second.feet': '4', 'second.inches': '0',
  })) assert.ok(changeDimension(item, key, value));
  assert.equal(calculateEstimateLine(item).amount, '3510');
  changeDimension(item, 'first.inches', '6.5');
  assert.equal(calculateEstimateLine(item).amount, '3532.5');
  for (const invalid of ['12', '-1', 'abc']) {
    changeDimension(item, 'first.inches', invalid);
    assert.ok(evaluateRow(item).error);
    assert.equal(evaluateRow(item).amount, undefined);
  }
  assert.equal(changeDimension(item, 'first.value', '123'), false);
  assert.equal(item.measurement.first.unit, 'ft-in');
});

test('metric input, single area and linear values retain their pricing units', () => {
  const [area, linear, count] = sample();
  assert.equal(entryField(linear), 'length.feet');
  assert.equal(entryField(count), 'count');
  linear.measurement.length = { unit: 'mm', value: '' };
  assert.equal(entryField(linear), 'length.value');
  assert.ok(changeDimension(linear, 'length.value', '3048'));
  assert.equal(calculateEstimateLine(linear).quantity, '10');
  assert.equal(calculateEstimateLine(linear).amount, '850');
  area.measurement = { kind: 'area', area: { unit: 'm2', value: '' } };
  assert.equal(entryField(area), 'area.value');
  assert.ok(changeDimension(area, 'area.value', '0.09290304'));
  assert.equal(calculateEstimateLine(area).amount, '135');
  assert.equal(changeDimension(area, 'area.feet', '1'), false);
});

test('linked and multi-part items cannot be overwritten by single inline inputs', () => {
  const [linked, multi] = sample();
  linked.useRoomSize = true;
  multi.additionalMeasurements = [structuredClone(multi.measurement)];
  for (const item of [linked, multi]) {
    const original = structuredClone(item);
    assert.deepEqual(dimensionsFor(item), []);
    assert.equal(entryField(item), 'label');
    assert.equal(changeDimension(item, item === linked ? 'first.feet' : 'length.feet', '9'), false);
    assert.deepEqual(item, original);
  }
  assert.equal(calculateEstimateLine(multi).quantity, '96');
});

test('reuse copies only specifications and compatible pricing into fresh measurements', () => {
  const [source] = sample();
  Object.assign(source, { trade: 'Flooring', specification: 'Sample finish', material: 'Wood',
    finish: 'Matt', serviceId: 'old', remarks: 'Room only', useRoomSize: true });
  const fresh = reuseItem(source, 'fresh', 'metric');
  assert.equal(fresh.id, 'fresh');
  for (const key of ['trade','specification','label','material','finish','rate']) {
    assert.deepEqual(fresh[key], source[key]);
  }
  for (const key of ['remarks','serviceId','useRoomSize']) assert.equal(fresh[key], undefined);
  assert.deepEqual(fresh.measurement.first, {unit: 'm', value: ''});
  fresh.rate.amount = '10';
  assert.equal(source.rate.amount, '135');
  for (const rate of [undefined, {unit:'ft', amount:'1'}, {unit:'ft2', amount:''}]) {
    const copy = reuseItem({...source, rate}, 'new', 'imperial');
    assert.deepEqual(copy.rate, {unit:'ft2', amount:''});
    assert.ok(evaluateRow(copy).error);
  }
});

test('editing a duplicated takeoff leaves the original and historical snapshot unchanged', () => {
  const project = createSampleProject();
  const [row] = projectRows(project);
  const original = structuredClone(project);
  const [room] = editRows(project, new Set([row.key]), 'duplicate', undefined, () => 'second');
  changeDimension(room.items[1], 'first.feet', '16');
  assert.equal(room.items[1].id, 'second');
  assert.equal(room.items[0].measurement.first.feet, '14');
  assert.deepEqual(project, original);
});

test('inline controls expose unit and row labels, escape content and reference validation', () => {
  const project = createSampleProject();
  const [row] = projectRows(project);
  const markup = rowMarkup(row, project, true);
  assert.match(markup, /aria-label="Length \(ft\) 1"/);
  assert.match(markup, /aria-label="Width \(in\) 1"/);
  assert.match(markup, /aria-describedby="line-error-1"/);
  row.item.measurement.first = {unit:'bad" data-extra="x', value:'" <b>'};
  assert.doesNotMatch(rowMarkup(row, project, true), / data-extra="x|<b>"/);
});
