import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoStore } from '../apps/web/prototype-store.js';
import { calculateEstimate } from '../src/estimation/estimate.js';
import { projectRows } from '../apps/web/boq.js';
import { appendPreview, autoMap, blankCSV, exportCSV, previewTable, readTable } from '../apps/web/boq-csv.js';
import { sheetHistory } from '../apps/web/sheet-history.js';
import { validateBackup } from '../apps/web/portable.js';
import { reportMarkup } from '../apps/web/report.js';
import { currencyFormatter } from '../apps/web/format.js';

function setup() {
  const storage = () => {
    const data = new Map();
    return { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  };
  const local = storage();
  const store = createDemoStore({ storage: local, session: storage() });
  store.signIn('demo-professional');
  const project = store.createProject('Synthetic study', 'professional', true);
  return { local, store, project };
}
const empty = { spaces: [], currency: 'INR' };
const parse = (text) => previewTable(readTable(text), empty);
const wire = (data) => JSON.parse(JSON.stringify(data));

const areaRows = 'Room,Description,Length,Length unit,Width,Width unit,Unit,Rate\n'
  + 'Hall,Panel,2,ft,6,ft,SFT,1\nHall,Panel,3,ft,4,ft,SFT,1';

test('equal areas retain distinct dimensions through CSV, revision and all report views', () => {
  const rows = parse(areaRows);
  assert.deepEqual(rows.map(r => [r.duplicate, r.line.amount]), [[false,'12'],[false,'12']]);
  const {store,project} = setup();
  project.spaces = appendPreview(empty,rows);
  store.saveProject(project);
  const saved = store.saveRevision(project.id);
  assert.equal(saved.estimate.subtotal,'24');
  assert.equal(calculateEstimate({...empty,spaces:appendPreview(empty,parse(exportCSV(project)))}).subtotal,'24');
  for (const view of ['room','trade','consolidated']) {
    assert.match(reportMarkup(store.getRevision(saved.id),view),/Grand total ₹24\.00/);
  }
});

test('CSV distinguishes units, rooms and additional measurements while reconciling individual repeats', () => {
  const rows = parse(areaRows + '\nHall,Panel,24,in,6,ft,SFT,1\nOffice,Panel,2,ft,6,ft,SFT,1'
    + '\nHall,Panel,02.00,ft,6,ft,SFT,1\nHall,Panel,3,ft,4,ft,SFT,1');
  assert.deepEqual(rows.map(r => r.duplicate), [false,false,false,false,true,true]);
  rows[4].include = true;
  assert.equal(calculateEstimate({...empty,spaces:appendPreview(empty,rows)}).subtotal,'60');
  const part = value => ({kind:'linear', length:{unit:'ft',value}});
  const items = ['1','2','1'].map((v,i)=>({label:'Trim',id:String(i),measurement:part(v),
    additionalMeasurements:[part(v==='1'?'3':'2')], rate:{amount:'1',unit:'ft'}}));
  assert.deepEqual(parse(exportCSV({spaces:[{name:'Hall',items}]})).map(r=>r.duplicate),[false,false,true]);
});

test('currency display bounds repeating fractions and carries paise without losing large integer precision', () => {
  const money = currencyFormatter();
  assert.equal(money('0.333333333333333333333333'),'₹0.33');
  assert.equal(money('0.999999999999999999999999'),'₹1.00');
  assert.equal(money('9007199254740993.005'),'₹9,00,71,99,25,47,40,993.01');
  assert.equal(money('0'),'₹0.00');
  assert.equal(money('0.0001'),'<₹0.01');
  assert.equal(money(undefined),'—');
});

test('CSV round trip preserves quoted text, inches, metric extras, NOS, LS, exact totals and formula-like notes', () => {
  const { project } = setup();
  const room = project.spaces[0];
  Object.assign(room.items[0], { label: 'Wall 6\' 2", detail', specification: 'पहली\nSecond "line"', material: 'Teak',
    finish: 'Matte', remarks: '=1+1', rate: { unit: 'm2', amount: '0.000000000000005' } });
  room.items[1].additionalMeasurements = [{ kind: 'linear', length: { unit: 'mm', value: '304.8' } }];
  room.items[2].additionalMeasurements = [{ kind: 'count', count: '2' }];
  project.spaces.push({ id: 'b', name: 'Study', items: [{ id: 'lot', label: "'+Setup", trade: 'Site', remarks: '  @test',
    measurement: { kind: 'lumpSum' }, rate: { amount: '0', unit: 'lot' } }] });
  const csv = exportCSV(project);
  assert.ok(csv.startsWith(blankCSV()));
  assert.ok(csv.includes('"' + "'=1+1" + '"'));
  const rows = parse(csv);
  const restored = { ...empty, spaces: appendPreview(empty, rows) };
  const comparable = (p) => projectRows(p).map(({ room, item: { id, ...item } }) => [room.name, item]);
  assert.deepEqual(comparable(restored), comparable(project));
  assert.equal(calculateEstimate(restored).subtotal, calculateEstimate(project).subtotal);
});

test('Excel clipboard rows and custom source columns map by heading or explicit position', () => {
  const table = readTable('Space\tCustom\tUOM\tQty\tPrice\nStudy\tSpotlight\tNOS\t4\t0.125');
  assert.throws(() => previewTable(table, empty), /Description/);
  table.mapping.Description = 1;
  assert.equal(previewTable(table, empty)[0].line.amount, '0.5');
  table.mapping.Rate = 1;
  assert.throws(() => previewTable(table, empty), /only once/);
  assert.equal(autoMap(['Room', 'Qty']).Quantity, 1);
  assert.equal(autoMap(['Item #', 'Description']).Description, 1);
  assert.equal(parse('Room;Item;Unit;Rate\nStudy;Setup;LS;30')[0].line.amount, '30');
});

test('invalid and mismatched CSV rows block the entire batch', () => {
  const rows = parse('Room,Description,Unit,Rate,Quantity,Length,Length unit,Length inches,Amount\n' +
    ['A,Good,RFT,8,6.5,6,ft-in,6,52', 'A,Panel,SFT,4,,3,m,,', 'A,Trim,RFT,1,,3,ft-in,12,',
      'A,Spot,NOS,2,1.5,,,,', 'A,Test,LS,,1,,,,', 'A,Test,UNK,1,2,,,,', 'A,Test,LS,4,2,,,,',
      ',Test,LS,2,,,,,', 'A,,NOS,1,1,,,,', 'A,Test,LS,2,1,,,,9', 'A,Test,LS,-2,1,,,,', 'A,short'].join('\n'));
  assert.equal(rows[0].line.amount, '52');
  for (const row of rows.slice(1)) assert.ok(row.error, String(row.number));
  assert.throws(() => appendPreview(empty, rows), /invalid/);
  assert.throws(() => readTable('a,b\n"no end'), /quoted/);
  assert.throws(() => readTable('a,b\nb"ad'), /quotes/);
});

test('repeat imports and duplicates inside a file skip by default and never overwrite', () => {
  const { project } = setup();
  const original = structuredClone(project);
  const table = readTable(exportCSV(project));
  const duplicates = previewTable(table, project);
  assert.ok(duplicates.every((entry) => entry.duplicate));
  assert.throws(() => appendPreview(project, duplicates), /No new/);
  const copies = appendPreview(project, duplicates, true);
  assert.equal(new Set(copies[0].items.map((item) => item.id)).size, 6);
  table.rows.push(table.rows[0]);
  assert.equal(appendPreview(empty, previewTable(table, empty))[0].items.length, 3);
  assert.deepEqual(project, original);
});

test('sheet edit sessions coalesce, redo clears on a new branch and failed persistence preserves undo', () => {
  const { project } = setup();
  let blocked = false;
  const history = sheetHistory(project, () => { if (blocked) throw new Error('Storage full'); });
  const input = {};
  for (const amount of ['2', '25']) {
    history.begin(input);
    project.spaces[0].items[0].rate.amount = amount;
  }
  history.end();
  history.undo();
  assert.equal(project.spaces[0].items[0].rate.amount, '135');
  assert.equal(history.canUndo, false);
  history.redo();
  assert.equal(project.spaces[0].items[0].rate.amount, '25');
  blocked = true;
  assert.throws(() => history.undo(), /Storage/);
  assert.equal(history.canUndo, true);
  assert.equal(project.spaces[0].items[0].rate.amount, '25');
  blocked = false;
  history.undo();
  history.commit(appendPreview(project, parse('Room,Description,Unit,Rate\nStudy,Setup,LS,20')));
  assert.equal(history.canRedo, false);
  assert.equal(project.spaces.length, 2);
  history.undo();
  assert.equal(project.spaces.length, 1);
});

test('project, room and trade templates are independent, editable and reusable with fresh IDs', () => {
  const { store, project } = setup();
  const original = store.saveRevision(project.id);
  project.spaces.push({ id: 'study', name: 'Study', items: [structuredClone(project.spaces[0].items[1])] });
  const whole = store.saveTemplate(project, 'All');
  const room = store.saveTemplate(project, 'Office', { scope: 'room', target: 'study' });
  const trade = store.saveTemplate(project, 'Trim', { scope: 'trade', target: 'Carpentry' });
  assert.equal(projectRows(whole).length, 4);
  assert.equal(projectRows(room).length, 1);
  assert.equal(projectRows(trade).length, 2);
  const duplicate = store.saveTemplate(trade, 'Copy');
  const next = store.createFromTemplate(duplicate.id, 'Second study');
  assert.notEqual(next.spaces[0].id, trade.spaces[0].id);
  assert.equal(store.listRevisions(next.id).length, 0);
  duplicate.spaces[0].items[0].rate.amount = '700';
  store.saveTemplate(duplicate, 'Revised copy', { existing: duplicate });
  assert.throws(() => store.saveTemplate(duplicate, 'Stale', { existing: duplicate }), /changed/);
  assert.equal(store.getProject(next.id).spaces[0].items[0].rate.amount, '85');
  assert.equal(store.getTemplate(trade.id).spaces[0].items[0].rate.amount, '85');
  assert.deepEqual(store.getRevision(original.id), original);
  store.signIn('demo-client');
  assert.deepEqual(store.listTemplates(), []);
  assert.throws(() => store.createFromTemplate(whole.id, 'Other'), /unavailable/);
});

function fixture() {
  const result = setup();
  const { store, project } = result;
  store.saveRevision(project.id);
  project.spaces[0].items[1].additionalMeasurements = [{ kind: 'linear', length: { unit: 'm', value: '1.25' } }];
  store.saveProject(project);
  store.saveRevision(project.id);
  return { ...result, backup: wire(store.backup(project.id)) };
}

test('portable JSON restores to an isolated copy with historical totals, measurements and library data', () => {
  const { store, project, backup } = fixture();
  const initial = structuredClone(backup);
  const rate = store.getLibraries().rates[0];
  store.saveLibraryEntry('rates', { ...rate, amount: '999' });
  const copy = store.restore(backup, 'Restored');
  assert.notEqual(copy.id, project.id);
  assert.deepEqual(copy.spaces, project.spaces);
  const restored = store.backup(copy.id);
  for (const [i, rev] of restored.revisions.entries()) {
    assert.notEqual(rev.id, initial.revisions[i].id);
    assert.deepEqual(rev.estimate, { ...initial.revisions[i].estimate, projectId: copy.id });
    assert.deepEqual(rev.project.spaces, initial.revisions[i].project.spaces);
    assert.deepEqual(rev.tradeTotals, initial.revisions[i].tradeTotals);
  }
  assert.deepEqual(backup, initial);
  assert.equal(store.getLibraries().rates[0].amount, '999');
  assert.deepEqual(store.getLibraries(copy.id), initial.libraries);
  assert.equal(store.saveRevision(copy.id).number, 3);
  assert.equal(store.listRevisions(project.id).length, 2);
  assert.throws(() => store.restore(backup, 'Restored'), /in use/);
});

test('backup validation rejects tampering, malformed data, stale IDs and partial storage writes', () => {
  const { store, local, backup } = fixture();
  for (const mutate of [
    (data) => { data.version++; },
    (data) => { data.revisions[0].estimate.subtotal = '0'; },
    (data) => { data.revisions[1].tradeTotals[0].subtotal = '0'; },
    (data) => { data.revisions[1].number = 1; },
    (data) => { data.revisions[0].project.id = 'other'; },
    (data) => { data.revisions[0].project.spaces[0].items[0].rate.amount = '44'; },
    (data) => { data.project.spaces[0].items[0].measurement.first.inches = '12'; },
    (data) => { data.project.spaces.push(data.project.spaces[0]); },
    (data) => { data.libraries.rates[0].unit = 'lot'; },
  ]) {
    const invalid = structuredClone(backup);
    mutate(invalid);
    assert.throws(() => store.restore(invalid, 'New copy'));
  }
  delete backup.revisions[0].tradeTotals;
  assert.ok(validateBackup(backup));
  local.setItem = () => { throw new Error('quota'); };
  assert.throws(() => store.restore(backup, 'New copy'), /storage/);
  assert.equal(store.listProjects().length, 1);
});
