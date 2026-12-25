import { calculateEstimateLine } from '../../src/estimation/estimate.js';
import { rateUnits } from '../../src/estimation/measurement.js';
import { formatDecimal, parseDecimal } from '../../src/estimation/decimal.js';
import { rateUnitLabel } from './item-editor.js';
import { projectRows } from './boq.js';

export const columns = ['Room', 'Trade', 'Description', 'Specification', 'Material', 'Finish',
  'Type', 'Length', 'Length unit', 'Length inches', 'Width', 'Width unit', 'Width inches',
  'Count', 'Additional measurements', 'Quantity', 'Unit', 'Rate', 'Amount', 'Remarks', 'Area', 'Area unit'];
const aliases = {
  room: ['space', 'roomname'], description: ['itemdescription', 'itemname', 'particulars', 'item'],
  specification: ['spec', 'specifications'], type: ['kind', 'measurementtype'], quantity: ['qty'],
  unit: ['uom', 'pricingunit', 'rateunit'], rate: ['price', 'unitrate', 'demorate'],
  remarks: ['notes'], trade: ['category'], length: ['lengthft', 'lengthfeet'], width: ['widthft', 'widthfeet'],
  lengthinches: ['lengthin'], widthinches: ['widthin'],
};
const simplify = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
export const autoMap = (headers) => Object.fromEntries(columns.map((name) => {
  const key = simplify(name);
  const names = [key, ...(aliases[key] ?? [])];
  const index = names.map((alias) => headers.findIndex((header) => simplify(header) === alias)).find((i) => i >= 0);
  return [name, index ?? -1];
}));

// RFC-style double quotes and embedded line breaks. Accept Excel clipboard TSV too.
export function readTable(text) {
  if (text.length > 5000000 || text.includes('\0')) throw new Error('Use a UTF-8 text table up to 5 MB.');
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/[\r\n]/, 1)[0];
  const separator = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const records = [];
  let row = [], field = '', quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw new Error('Close the quoted field before importing.');
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === separator || c === '\r' || c === '\n' || c === undefined) {
      row.push(field);
      if (row.length > 100) throw new Error('Use at most 100 columns.');
      field = '';
      closed = false;
      if (c !== separator) {
        if (row.some((cell) => cell.trim())) records.push(row);
        if (records.length > 10001) throw new Error('Import up to 10,000 items per batch.');
        row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (closed || c === '"') throw new Error('Check quotes and delimiters in the table.');
    else field += c;
  }
  if (records.length < 2) throw new Error('Include column headers and at least one item.');
  const [headers, ...rows] = records;
  return { headers, rows, mapping: autoMap(headers) };
}

const risky = /^(?:[\t\r\n]|\s*[=+\-@'])/;
function csvCell(value = '') {
  let text = String(value ?? '');
  if (risky.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
const encode = (rows) => '\uFEFF' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
export const blankCSV = () => encode([]);
const dimensionCells = (d) => [d?.value ?? d?.feet, d?.unit, d?.inches];

export function exportCSV(project) {
  return encode(projectRows(project).map(({ room, item }) => {
    if (!item.label?.trim()) throw new Error('Complete item descriptions before export.');
    const line = calculateEstimateLine(item, room.id);
    const part = item.measurement;
    return [room.name, item.trade, item.label, item.specification, item.material, item.finish, part.kind,
      ...dimensionCells(part.first ?? part.length), ...dimensionCells(part.second), part.count,
      item.additionalMeasurements?.length ? JSON.stringify(item.additionalMeasurements) : '',
      line.quantity, rateUnitLabel(line.rate.unit), item.rate.amount, line.amount, item.remarks,
      part.area?.value, part.area?.unit];
  }));
}

function parseDimension(get, name) {
  const value = get(name).trim();
  const inches = get(name + ' inches').trim();
  const unit = get(name + ' unit').trim().toLowerCase() || (inches ? 'ft-in' : '');
  if (unit === 'ft-in') return { unit, feet: value, inches };
  if (!unit || inches) throw new Error(`Choose a ${name.toLowerCase()} unit. Use ft-in for feet and inches.`);
  return { unit, value };
}

const allUnits = Object.values(rateUnits).flat();
function importItem(get) {
  const inputUnit = get('Unit').trim().toLowerCase();
  const unit = allUnits.find((u) => [u, rateUnitLabel(u).toLowerCase()].includes(inputUnit));
  if (!unit) throw new Error('Choose a pricing unit such as SFT, RFT, NOS, LS, m or m².');
  const kind = Object.keys(rateUnits).find((key) => rateUnits[key].includes(unit));
  const type = simplify(get('Type'));
  if (get('Type').trim() && type !== kind.toLowerCase()) throw new Error('Measurement type and pricing unit do not match.');
  const label = get('Description');
  if (!label.trim()) throw new Error('Enter an item description.');
  const quantity = get('Quantity').trim();
  const measurement = { kind };
  const used = (name) => [name, name + ' inches', name + ' unit'].some((field) => get(field).trim());
  if (get('Area') || get('Area unit')) {
    if (kind !== 'area' || used('Length') || used('Width')) throw new Error('Use a known area only in place of length and width.');
    const key = get('Area unit').trim().toLowerCase();
    measurement.area = { value: get('Area').trim(), unit: rateUnits.area.find((u) =>
      [u, rateUnitLabel(u).toLowerCase()].includes(key)) };
  } else if (kind === 'area') {
    measurement.first = parseDimension(get, 'Length');
    measurement.second = parseDimension(get, 'Width');
  } else if (used('Width')) throw new Error('Width is only valid for area items.');
  else if (kind === 'linear') measurement.length = parseDimension(get, 'Length');
  else if (used('Length')) throw new Error('Remove dimensions from NOS or LS items.');
  if (kind === 'count') measurement.count = get('Count').trim() || quantity;
  else if (get('Count').trim()) throw new Error('Count is only valid for NOS.');
  const item = { label, measurement, rate: { unit, amount: get('Rate').trim() } };
  for (const key of ['Trade', 'Material', 'Finish', 'Specification', 'Remarks']) {
    if (get(key)) item[key.toLowerCase()] = get(key);
  }
  if (get('Additional measurements').trim()) {
    try { item.additionalMeasurements = JSON.parse(get('Additional measurements')); }
    catch { throw new Error('Use a JSON list for additional measurements. See the example CSV.'); }
    if (!Array.isArray(item.additionalMeasurements)) throw new Error('Additional measurements must be a list.');
  }
  const line = calculateEstimateLine(item);
  for (const [key, expected] of [['Quantity', line.quantity], ['Amount', line.amount]]) {
    const value = get(key).trim();
    if (value && value !== expected && formatDecimal(parseDecimal(value, key)) !== expected) {
      throw new Error(`${key} should be ${expected}. Check the inputs or clear the derived field.`);
    }
  }
  return { item, line };
}

const normalize = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
// Equal quantities can describe different geometry. Keep entered units and part order.
const numeric = value => value?.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const dimensionKey = d => d.unit === 'ft-in'
  ? [d.unit, numeric(d.feet), numeric(d.inches)]
  : [d.unit, numeric(d.value)];
function measurementKey(part) {
  switch (part.kind) {
    case 'area': return part.area ? ['area', dimensionKey(part.area)]
      : ['area', dimensionKey(part.first), dimensionKey(part.second)];
    case 'linear': return ['linear', dimensionKey(part.length)];
    case 'count': return ['count', numeric(part.count)];
    default: return [part.kind];
  }
}
const signature = (room, item, line) => JSON.stringify([normalize(room), ...['label', 'trade', 'material', 'finish', 'specification', 'remarks']
  .map((key) => normalize(item[key] ?? '')), line.quantity, line.rate.unit, line.rate.amount,
  [item.measurement, ...(item.additionalMeasurements ?? [])].map(measurementKey)]);

export function previewTable(table, project) {
  const { mapping, headers } = table;
  const mapped = Object.values(mapping).filter((i) => i >= 0);
  if (new Set(mapped).size !== mapped.length) throw new Error('Map each source column only once.');
  for (const key of ['Room', 'Description', 'Unit', 'Rate']) {
    if (!(mapping[key] >= 0)) throw new Error(`Map the required ${key} column.`);
  }
  const known = new Set();
  for (const { room, item } of projectRows(project)) {
    try { known.add(signature(room.name, item, calculateEstimateLine(item))); }
    catch { /* Incomplete draft lines cannot be matched to priced imports. */ }
  }
  return table.rows.map((cells, index) => {
    const get = (key) => {
      const value = cells[mapping[key]] ?? '';
      return value.startsWith("'") && risky.test(value.slice(1)) ? value.slice(1) : value;
    };
    const room = get('Room').trim().replace(/\s+/g, ' ');
    const row = { number: index + 2, room, description: get('Description') };
    try {
      if (cells.length !== headers.length) throw new Error('Column count differs from the header.');
      if (!room || room.length > 60) throw new Error('Enter a room name up to 60 characters.');
      const { item, line } = importItem(get);
      const key = signature(room, item, line);
      const duplicate = known.has(key);
      known.add(key);
      return { ...row, item, line, duplicate };
    } catch (issue) {
      const error = issue.cause ?? issue;
      return { ...row, error: error.userMessage ?? error.message };
    }
  });
}

export function appendPreview(project, preview, includeDuplicates = false, id = () => crypto.randomUUID()) {
  if (preview.some((row) => row.error)) throw new Error('Resolve all invalid rows first.');
  const selected = preview.filter((row) => includeDuplicates || row.include || !row.duplicate);
  if (!selected.length) throw new Error('No new items to append.');
  const spaces = structuredClone(project.spaces);
  const rooms = new Map(spaces.map((room) => [normalize(room.name), room]));
  for (const { room, item } of selected) {
    const key = normalize(room);
    if (!rooms.has(key)) {
      const next = { id: id(), name: room, notes: '', items: [] };
      rooms.set(key, next);
      spaces.push(next);
    }
    rooms.get(key).items.push({ ...structuredClone(item), id: id() });
  }
  return spaces;
}
