import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoStore } from '../apps/web/prototype-store.js';
import { createPersistence } from '../apps/web/persistence.js';
import { validateBusiness } from '../apps/web/business-backup.js';
import { createHash } from 'node:crypto';

const primary = 'dab-designflow-v01';
const admin = 'demo-admin', staff = 'demo-professional', designer = 'demo-designer', client = 'demo-client';
function memory() {
  const data = new Map();
  return { get length() { return data.size; }, key: i => [...data.keys()][i],
    getItem: k => data.get(k) ?? null, removeItem: k => data.delete(k), setItem: (k, v) => data.set(k, v) };
}
function setup() {
  const storage = memory(), session = memory();
  const reopen = (tab = session) => createDemoStore({ storage, session: tab, now: () => '2026-12-13T10:00:00.000Z' });
  return { storage, session, reopen, store: reopen() };
}
function example() {
  const ctx = setup(), { store } = ctx;
  const guest = store.getGuest();
  guest.notes = 'Private guest draft';
  store.saveGuest(guest);
  store.signIn(client);
  const owner = store.createProject('Client sample', 'client', true);
  const first = store.saveRevision(owner.id);
  const lead = store.recordEnquiry({ revisionId: first.id, topic: 'Estimate', message: 'Sample only' });
  store.signIn(staff);
  const recipient = store.linkClient(lead.id, { name: 'Synthetic client', email: 'synthetic@example.test' });
  const project = store.convertEnquiry(lead.id);
  store.addActivity({ leadId: lead.id, channel: 'Call', text: 'Sample call' });
  store.updateEnquiry(lead.id, 'In review', { followUp: '2026-12-20' });
  const revision = store.saveRevision(project.id);
  store.saveTemplate(project, 'Demo template');
  store.restore(store.backup(project.id), 'Project library copy');
  const fields = { clientId: recipient.id, revisionId: revision.id, validUntil: '2027-01-15', terms: 'Draft scope' };
  const q1 = store.createQuote(fields);
  const q2 = store.createQuote({ ...fields, previousId: q1.id, terms: 'Revised scope' });
  store.changeQuote(q2.id, 'Approved', true);
  store.changeQuote(q2.id, 'Issued');
  store.changeQuote(q2.id, 'Accepted');
  store.signIn(admin);
  return { ...ctx, project, revision, owner, recipient, fields, q2 };
}

test('complete business recovery retains linked records, exact amounts and historical ownership', async () => {
  const { store, reopen, storage, owner, revision, project, q2, fields } = example();
  const before = storage.getItem(primary);
  const exported = await store.exportBusiness();
  assert.doesNotMatch(exported, /Private guest draft|sessionKey/);
  const info = await store.previewBusiness(exported);
  assert.equal(info.counts.projects, 3);
  assert.equal(info.counts.revisions, 3);
  assert.equal(info.counts.quotes, 2);
  assert.equal(info.counts.templates, 1);
  assert.equal(info.counts.projectLibraries, 1);
  await store.restoreBusiness(exported, info.token);
  assert.equal(store.activeCopy(), '');
  assert.equal(store.listCopies().length, 1);
  store.openCopy(info.token);
  const restored = reopen();
  assert.equal(restored.activeCopy(), info.token);
  assert.deepEqual(restored.getRevision(revision.id), revision);
  assert.deepEqual(restored.getProject(project.id), project);
  assert.equal(restored.hasGuest(), false);
  const data = restored.staffData();
  assert.equal(data.leads[0].followUp, '2026-12-20');
  assert.ok(data.history.some(e => e.text === 'Sample call'));
  assert.equal(data.quotes[0].status, 'Accepted');
  assert.equal(data.quotes[0].total, revision.estimate.subtotal);
  assert.throws(() => restored.createQuote({ ...fields, previousId: q2.id, terms: 'Changed' }), /locked/);
  assert.throws(() => restored.changeQuote(q2.id, 'Withdrawn'), /unavailable/);
  assert.equal(restored.recoveryInfo().audit[0].action, 'Business backup restored');
  restored.signIn(staff);
  assert.equal(restored.listTemplates()[0].name, 'Demo template');
  restored.signIn(client);
  assert.deepEqual(restored.getProject(owner.id), owner);
  restored.signIn(admin);
  restored.createProject('Recovery only', 'professional');
  assert.equal(reopen(memory()).activeCopy(), '');
  restored.openCopy('');
  assert.equal(restored.hasGuest(), true);
  assert.equal(storage.getItem(primary), before);
});

test('role checks apply to the store with no route or UI dependency', async () => {
  const { store, owner, project, revision } = example();
  const file = await store.exportBusiness();
  const { token } = await store.previewBusiness(file);
  for (const user of [null, client, designer, staff]) {
    if (user) store.signIn(user);
    else store.signOut();
    await assert.rejects(store.exportBusiness(), /administrator/);
    await assert.rejects(store.previewBusiness(file), /administrator/);
    await assert.rejects(store.restoreBusiness(file, token), /administrator/);
    for (const fn of [store.listCopies, store.recoveryInfo, () => store.openCopy(token)]) assert.throws(fn, /administrator/);
    if (user !== staff) {
      assert.throws(() => store.getRevision(revision.id), /account/);
      assert.throws(() => store.staffData(), /account/);
    }
    if (user !== client) assert.throws(() => store.getProject(owner.id), /account/);
  }
  store.signIn(designer);
  const independent = store.createProject('Private BOQ', 'professional', true);
  const fileOne = store.backup(independent.id);
  store.saveTemplate(independent, 'Independent template');
  assert.throws(() => store.saveLibraryEntry('rates', {}), /staff/);
  store.signIn(client);
  assert.throws(() => store.createProject('Forbidden', 'professional'), /professional/);
  assert.throws(() => store.restore(fileOne, 'Forbidden'), /professional/);
  assert.throws(() => store.saveProject({ ...owner, mode: 'professional' }), /identity/);
  assert.throws(() => store.saveGuest({ ...project, ownerId: undefined }), /guest/);
  for (const role of [staff, admin]) {
    store.signIn(role);
    assert.throws(() => store.getProject(independent.id), /unavailable/);
    assert.deepEqual(store.getProject(project.id), project);
  }
});

test('a legacy snapshot migrates in memory and preserves all quotation numbers and accepted decisions', async () => {
  const { storage, reopen, revision, fields } = example();
  const legacy = JSON.parse(storage.getItem(primary));
  delete legacy.schemaVersion;
  delete legacy.audit;
  delete legacy.quoteSequence;
  delete legacy.libraries.packages;
  for (const q of legacy.quotes) q.number = 'Q-0088';
  for (const a of legacy.activity) if (a.quoteId) {
    delete a.status;
    a.text = a.text.replace('Q-0001', 'Q-0088');
  }
  const raw = JSON.stringify(legacy);
  storage.setItem(primary, raw);
  const store = reopen();
  assert.equal(store.staffData().quotes[0].status, 'Accepted');
  assert.equal(JSON.parse(await store.exportBusiness()).data.quoteSequence, 88);
  assert.equal(storage.getItem(primary), raw);
  const next = store.createProject('New', 'professional', true);
  const snapshot = store.saveRevision(next.id);
  assert.equal(store.createQuote({ ...fields, revisionId: snapshot.id }).number, 'Q-0089');
  assert.deepEqual(store.getRevision(revision.id), revision);
  assert.equal(JSON.parse(storage.getItem(primary)).schemaVersion, 1);
});

test('unfinished drafts with empty fields survive recovery without weakening saved revision checks', async () => {
  const { store, project } = example();
  project.spaces[0].items[0].rate.amount = '';
  project.spaces[0].items[0].measurement.first.feet = '';
  store.saveProject(project);
  const file = await store.exportBusiness();
  const { token } = await store.previewBusiness(file);
  await store.restoreBusiness(file, token);
  store.openCopy(token);
  assert.deepEqual(store.getProject(project.id), project);
  assert.throws(() => store.saveRevision(project.id));
});

test('unknown, damaged, altered and duplicate files cannot replace or partially restore data', async () => {
  const { storage, store } = example();
  const source = await store.exportBusiness();
  const { token } = await store.previewBusiness(source);
  const file = JSON.parse(source);
  const original = storage.getItem(primary);
  await assert.rejects(store.previewBusiness('not JSON'), /valid JSON/);
  await assert.rejects(store.previewBusiness(JSON.stringify({ ...file, version: 2 })), /version/);
  await assert.rejects(store.restoreBusiness(source, 'wrong'), /confirm/);
  file.data.quotes[1].total = '1';
  await assert.rejects(store.previewBusiness(JSON.stringify(file)), /Checksum/);
  file.checksum = createHash('sha256').update(JSON.stringify(file.data)).digest('hex');
  await assert.rejects(store.restoreBusiness(JSON.stringify(file), file.checksum), /differs/);
  assert.equal(storage.length, 1);
  await store.restoreBusiness(source, token);
  await assert.rejects(store.restoreBusiness(source, token), /already/);
  assert.equal(storage.length, 2);
  assert.equal(storage.getItem(primary), original);
});

test('cross-record integrity rejects orphan links, duplicate keys, malformed histories and broken library links', async () => {
  const { store } = example();
  const { data } = JSON.parse(await store.exportBusiness());
  for (const corrupt of [
    d => d.projects.push(d.projects[0]), d => d.revisions[0].estimate.subtotal = '1',
    d => d.quotes[1].status = 'Declined', d => d.quotes[1].approvedBy = 'Unknown',
    d => d.quotes[0].supersededBy = 'absent', d => d.quotes[1].client.id = 'missing',
    d => d.quotes[1].supersededBy = 'next', d => d.enquiries[0].professionalId = d.projects[0].id,
    d => d.libraries.items[0].rateId = 'unknown', d => d.templates[0].spaces[0].items[0].rate.amount = '',
    d => d.activity[0].clientId = 'absent', d => d.projectLibraries[0].projectId = 'missing',
    d => d.projects[0].ownerId = 'unknown', d => d.audit[0].at = 'invalid',
    d => d.quoteSequence = 0, d => d.schemaVersion = 99, d => d.session = 'forbidden',
  ]) {
    const broken = structuredClone(data);
    corrupt(broken);
    assert.throws(() => validateBusiness(broken));
  }
});

test('a corrupt or newer primary is never reset and a valid backup remains recoverable', async () => {
  const { store, storage } = example();
  const file = await store.exportBusiness();
  for (const raw of ['{', '{"schemaVersion":999}', '{}']) {
    storage.setItem(primary, raw);
    assert.throws(() => store.createProject('No', 'professional'), /data|version/);
    assert.equal(storage.getItem(primary), raw);
  }
  const { token } = await store.previewBusiness(file);
  await store.restoreBusiness(file, token);
  store.openCopy(token);
  assert.equal(store.staffData().quotes.length, 2);
  assert.equal(storage.getItem(primary), '{}');
});

test('quota and session failures leave no partial copy or unauthorized session', async () => {
  const { store, storage, session } = example();
  const source = await store.exportBusiness();
  const { token } = await store.previewBusiness(source);
  const raw = storage.getItem(primary);
  storage.setItem = () => { throw new Error('Quota'); };
  await assert.rejects(store.restoreBusiness(source, token), /storage/);
  assert.equal(storage.getItem(primary), raw);
  assert.equal(store.listCopies().length, 0);
  session.setItem = () => { throw new Error('Blocked'); };
  assert.throws(() => store.signIn(client), /storage/);
  assert.equal(store.account().id, admin);
  storage.getItem = () => { throw new Error('Blocked'); };
  assert.throws(() => store.listProjects(), /read browser storage/);
});

test('persistence rejects stale units of work and admin access is rechecked after async validation', async () => {
  const { store, storage, session } = example();
  const adapter = createPersistence({ storage, session, now: () => new Date().toISOString() });
  const stale = adapter.read();
  const source = await store.exportBusiness();
  const { token } = await store.previewBusiness(source);
  store.createProject('New data', 'professional');
  assert.throws(() => adapter.write(stale), /dataset changed/);
  const pending = store.restoreBusiness(source, token);
  store.signOut();
  await assert.rejects(pending, /administrator/);
  assert.equal(storage.length, 1);
});

test('a status mismatch cannot reopen an accepted quotation or authorize replacement', async () => {
  const { store, storage, q2, fields } = example();
  const state = JSON.parse(storage.getItem(primary));
  state.quotes[1].status = 'Draft';
  const damaged = JSON.stringify(state);
  storage.setItem(primary, damaged);
  assert.throws(() => store.changeQuote(q2.id, 'Approved', true), /recorded decisions/);
  assert.throws(() => store.createQuote({ ...fields, previousId: q2.id, terms: 'Changed' }), /recorded decisions/);
  await assert.rejects(store.exportBusiness(), /recorded decisions/);
  assert.equal(storage.getItem(primary), damaged);
});
