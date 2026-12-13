import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEstimate, calculateEstimateLine } from '../src/estimation/estimate.js';
import { createDemoStore } from '../apps/web/prototype-store.js';
import { addServices, guideIssue, roomSize, startGuide, syncSize } from '../apps/web/client-requirements.js';
import { reviewMarkup } from '../apps/web/client-guide.js';
import { clientReport } from '../apps/web/client-report.js';
import { reportMarkup } from '../apps/web/report.js';
import { appendPreview, exportCSV, previewTable, readTable } from '../apps/web/boq-csv.js';
import { addRoom } from '../apps/web/rooms.js';
import { validateBackup } from '../apps/web/portable.js';

function setup() {
  const memory = () => {
    const data = new Map();
    return {
      getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    };
  };
  const storage = memory(), session = memory();
  const reopen = () => createDemoStore({ storage, session });
  const store = reopen();
  const project = startGuide(store.getGuest());
  const [room] = project.spaces;
  const libraries = store.getLibraries();
  return { store, project, room, libraries, reopen, storage };
}

function example() {
  const setupData = setup();
  const { store, project, room, libraries } = setupData;
  Object.assign(project, { budget: '50000', workType: 'Renovation', notes: 'Quiet reading area', step: 3 });
  room.size = roomSize('area');
  room.size.area.value = '120';
  const [floor, light] = addServices(room, libraries, libraries.packages[0].itemIds);
  floor.finish = 'Natural satin';
  light.measurement.count = '4';
  project.spaces = addRoom(project.spaces, 'Bedroom', '', 'bed').spaces;
  const bedroom = project.spaces[1];
  bedroom.size = roomSize('dimensions');
  Object.assign(bedroom.size.first, { feet: '10', inches: '6' });
  bedroom.size.second.feet = '8';
  addServices(bedroom, libraries, ['floor']);
  project.spaces = addRoom(project.spaces, 'Bedroom 2', '', 'bed-2').spaces;
  addServices(project.spaces[2], libraries, ['setup']);
  store.saveGuest(project);
  return setupData;
}

function submit() {
  const data = example();
  const { store } = data;
  store.signIn('demo-client');
  const project = store.claimGuest();
  const revision = store.saveRevision(project.id);
  const request = { topic: 'Quotation review', message: 'Sample', revisionId: revision.id };
  const lead = store.recordEnquiry(request);
  return { ...data, project, revision, request, lead };
}

test('guest review preserves steps and chosen finishes without generating or disclosing an estimate', () => {
  const { store, project, reopen } = example();
  const draft = reopen().getGuest();
  assert.equal(draft.step, 3);
  assert.deepEqual(draft.spaces, project.spaces);
  assert.equal(guideIssue(draft), undefined);
  const html = reviewMarkup(draft);
  assert.match(html, /Natural satin/);
  assert.doesNotMatch(html, /31,440|135|Estimated total|19,600/);
  assert.throws(() => store.saveRevision(draft.id), /demo account/);
  store.signIn('demo-client');
  const saved = store.claimGuest();
  assert.deepEqual(saved.spaces, project.spaces);
  assert.equal(store.hasGuest(), false);
  assert.equal(store.claimGuest(), null);
  assert.equal(store.listProjects().length, 1);
});

test('guide pinpoints incomplete steps, unsupported combinations, invalid areas and missing counts', () => {
  const { project, room, libraries } = setup();
  project.category = 'Commercial';
  assert.equal(guideIssue(project).step, 0);
  project.propertyType = 'Office';
  project.budget = '-1';
  assert.match(guideIssue(project).message, /budget/);
  project.budget = '';
  assert.equal(guideIssue(project, 1), undefined);
  assert.equal(guideIssue(project).step, 2);
  room.size = roomSize('area', 'metric');
  room.size.area.value = '0';
  assert.equal(guideIssue(project).step, 1);
  room.size.area.value = '12';
  const [light] = addServices(room, libraries, ['light']);
  assert.equal(guideIssue(project).item, light);
  assert.match(guideIssue(project).message, /whole number/);
  light.measurement.count = '3';
  assert.equal(guideIssue(project), undefined);
});

test('a known area converts exactly, works with additional measurements, and survives a CSV round trip', () => {
  const { project, room, libraries } = setup();
  room.size = roomSize('area', 'metric');
  room.size.area.value = '0.09290304';
  const [floor] = addServices(room, libraries, ['floor']);
  floor.additionalMeasurements = [{ kind: 'area', area: { unit: 'ft2', value: '2.5' } }];
  assert.equal(calculateEstimateLine(floor).quantity, '3.5');
  assert.equal(calculateEstimateLine(floor).amount, '472.5');
  const empty = { spaces: [] };
  const preview = previewTable(readTable(exportCSV(project)), empty);
  const copy = appendPreview(empty, preview)[0].items[0];
  assert.deepEqual(copy.measurement, floor.measurement);
  assert.equal(calculateEstimateLine(copy).amount, '472.5');
  floor.measurement.area.unit = 'ft';
  assert.throws(() => calculateEstimateLine(floor), /Incompatible/);
  floor.measurement.first = { unit: 'm', value: '4' };
  assert.throws(() => calculateEstimateLine(floor), /either/);
});

test('linked areas follow room edits while manually measured items keep their own values', () => {
  const { room, libraries } = setup();
  room.size = roomSize('area');
  room.size.area.value = '100';
  const [floor] = addServices(room, libraries, ['floor']);
  room.size.area.value = '120';
  syncSize(room);
  assert.equal(floor.measurement.area.value, '120');
  floor.useRoomSize = false;
  room.size.area.value = '80';
  syncSize(room);
  assert.equal(floor.measurement.area.value, '120');
});

test('package application is atomic and skips individual services already added', () => {
  const { room, libraries } = setup();
  addServices(room, libraries, ['light']);
  assert.throws(() => addServices(room, libraries, ['floor', 'unknown']), /available/);
  assert.equal(room.items.length, 1);
  addServices(room, libraries, libraries.packages[0].itemIds);
  assert.deepEqual(room.items.map((item) => item.serviceId), ['light', 'floor']);
  assert.throws(() => addServices(room, libraries, ['light']), /already/);
});

test('only staff can configure package and material links and invalid links are rejected', () => {
  const { store, libraries } = setup();
  const entry = { name: 'Lighting and setup', itemIds: ['light', 'setup'] };
  store.signIn('demo-client');
  assert.throws(() => store.saveLibraryEntry('packages', entry), /staff/);
  store.signIn('demo-professional');
  for (const itemIds of [[], ['floor', 'floor'], ['unknown']]) {
    assert.throws(() => store.saveLibraryEntry('packages', { ...entry, itemIds }));
  }
  store.saveLibraryEntry('packages', entry);
  const saved = store.getLibraries().packages.at(-1);
  store.saveLibraryEntry('packages', { ...saved, itemIds: ['floor'] });
  assert.deepEqual(store.getLibraries().packages.at(-1).itemIds, ['floor']);
  const floor = libraries.items[0];
  assert.throws(() => store.saveLibraryEntry('items', { ...floor, materialOptions: ['unknown'] }), /material/);
  store.saveLibraryEntry('items', { ...floor, materialOptions: ['wood'] });
  assert.deepEqual(store.getLibraries().items[0].materialOptions, ['wood']);
});

test('client totals match the shared engine and the professional report, including after library changes', () => {
  const { store, revision, lead, project } = submit();
  assert.equal(revision.estimate.subtotal, '31440');
  assert.deepEqual(revision.estimate.spaces.map((room) => room.subtotal), ['19600', '11340', '500']);
  assert.deepEqual(revision.serviceTotals.map((line) => line.subtotal), ['27540', '3400', '500']);
  project.spaces[0].items[0].rate.amount = '1';
  store.saveProject(project);
  store.signIn('demo-professional');
  store.saveLibraryEntry('rates', { ...store.getLibraries().rates[0], amount: '200' });
  const snapshot = store.getEnquiryRevision(lead.id);
  assert.deepEqual(snapshot, revision);
  const draft = store.convertEnquiry(lead.id);
  assert.equal(draft.mode, 'professional');
  assert.equal(draft.spaces[0].items[0].rate.amount, '135');
  assert.equal(draft.spaces[0].items[0].finish, 'Natural satin');
  assert.equal(calculateEstimate(draft).subtotal, '31440');
  assert.match(reportMarkup(store.saveRevision(draft.id)), /31,440.00/);
  assert.deepEqual(store.getEnquiryRevision(lead.id), revision);
});

test('staff access is limited to submitted revisions and both request types share one draft', () => {
  const { store, project, revision, request, lead } = submit();
  assert.equal(store.recordEnquiry(request).duplicate, true);
  const consultation = store.recordEnquiry({ ...request, purpose: 'consultation' });
  assert.throws(() => store.convertEnquiry(lead.id), /staff/);
  store.signOut();
  assert.throws(() => store.getEnquiryRevision(lead.id), /demo account/);
  store.signIn('demo-professional');
  assert.throws(() => store.getRevision(revision.id), /unavailable/);
  assert.throws(() => store.getProject(project.id), /unavailable/);
  assert.throws(() => store.getEnquiryRevision('missing'), /no saved estimate/);
  store.updateEnquiry(lead.id, 'In review');
  assert.throws(() => store.updateEnquiry(lead.id, 'Official quotation issued'), /Unknown/);
  const first = store.convertEnquiry(lead.id);
  assert.equal(store.convertEnquiry(consultation.id).id, first.id);
  assert.equal(store.convertEnquiry(lead.id).id, first.id);
  assert.equal(store.listEnquiries().length, 2);
  assert.equal(store.listProjects().length, 1);
  assert.ok(store.listEnquiries().every((entry) => entry.status === 'BOQ in progress'));
});

test('failed conversion cannot leave a partial draft or advance an enquiry', () => {
  const { store, storage, lead } = submit();
  store.signIn('demo-professional');
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => store.convertEnquiry(lead.id), /storage/);
  assert.equal(store.listEnquiries()[0].status, 'New');
  assert.equal(store.listProjects().length, 0);
});

test('a consultation requested after conversion links to the original staff draft and stays visible as new', () => {
  const { store, lead, request } = submit();
  store.signIn('demo-professional');
  const draft = store.convertEnquiry(lead.id);
  store.signIn('demo-client');
  const followUp = store.recordEnquiry({ ...request, purpose: 'consultation' });
  store.signIn('demo-professional');
  const latest = store.listEnquiries().find((entry) => entry.id === followUp.id);
  assert.equal(latest.professionalId, draft.id);
  assert.equal(latest.status, 'New');
  assert.equal(store.convertEnquiry(latest.id).id, draft.id);
  assert.equal(store.listProjects().length, 1);
});

test('budget and preference changes leave copied rates unchanged and service subtotals remain exact', () => {
  const { store, project, room, libraries } = setup();
  const [trim] = addServices(room, libraries, ['trim']);
  trim.measurement.length = { unit: 'in', value: '4' };
  trim.rate.amount = '1';
  for (let i = 1; i < 3; i++) {
    project.spaces.push({ ...structuredClone(room), id: String(i), name: 'Space ' + i });
  }
  store.saveGuest(project);
  store.signIn('demo-client');
  const saved = store.claimGuest();
  const before = store.saveRevision(saved.id);
  saved.budget = '100000';
  saved.spaces[0].items[0].finish = 'Matte';
  store.saveProject(saved);
  const after = store.saveRevision(saved.id);
  assert.equal(after.serviceTotals[0].subtotal, '1');
  assert.deepEqual(before.estimate, after.estimate);
  assert.deepEqual(store.getRevision(before.id), before);
});

test('client backup retains linked quantities and rejects inconsistent service totals', () => {
  const { store, project } = submit();
  const backup = store.backup(project.id);
  const copy = store.restore(backup, 'Restored home');
  assert.deepEqual(copy.spaces, project.spaces);
  assert.equal(store.listRevisions(copy.id)[0].estimate.subtotal, '31440');
  backup.revisions[0].serviceTotals[0].subtotal = '1';
  assert.throws(() => validateBackup(backup), /differs/);
});

test('legacy client reports stay readable and render notes as plain text', () => {
  const { revision } = submit();
  delete revision.serviceTotals;
  revision.project.notes = '<script>example</script>';
  const html = clientReport(revision);
  assert.match(html, /31,440.00/);
  assert.match(html, /27,540.00/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /professional review/);
  assert.match(html, /Demonstration rates only/);
});
