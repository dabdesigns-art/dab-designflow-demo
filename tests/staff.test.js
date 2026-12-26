import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoStore } from '../apps/web/prototype-store.js';
import { dashboard, quoteStatus, localDay } from '../apps/web/staff-store.js';
import { quotationMarkup } from '../apps/web/quotation-page.js';

const person = { name: 'Sample Studio', email: 'studio@example.test', phone: '+91 00000 00000' };
const request = { topic: 'Flooring', message: 'Sample scope' };
function setup() {
  const memory = () => {
    const map = new Map();
    return { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  };
  const storage = memory(), session = memory();
  let day = '2026-12-13';
  const reopen = () => createDemoStore({ storage, session, now: () => new Date(day + 'T12:00:00+05:30').toISOString() });
  const store = reopen();
  store.signIn('demo-professional');
  return { storage, store, reopen, setDay: date => { day = date; } };
}

function example() {
  const ctx = setup();
  const { store } = ctx;
  const client = store.saveClient(person);
  const project = store.createProject('Studio', 'professional', true);
  project.notes = 'PRIVATE project';
  project.spaces[0].items[0].remarks = 'PRIVATE line';
  store.saveProject(project);
  const revision = store.saveRevision(project.id);
  const fields = { clientId: client.id, revisionId: revision.id, terms: 'Demo <terms>', validUntil: '2026-12-17' };
  return { ...ctx, client, project, revision, fields };
}

test('staff data and workflow actions deny guest and client roles', () => {
  const { store, fields } = example();
  const q = store.createQuote(fields);
  for (const role of [null, 'demo-client']) {
    if (role) store.signIn(role);
    else store.signOut();
    for (const operation of [() => store.staffData(), () => store.saveClient(person),
      () => store.linkClient('lead', person), () => store.addActivity({}), () => store.createQuote(fields),
      () => store.changeQuote(q.id, 'Approved', true), () => store.recordEnquiry({ ...request, clientId: fields.clientId })]) {
      assert.throws(operation, /demo|staff/);
    }
  }
});

test('normalized email, phone, lead duplicates and stale client updates are blocked', () => {
  const { store } = setup();
  const first = store.recordEnquiry({ ...request, contact: person });
  assert.equal(store.recordEnquiry({ ...request, topic: ' FLOORING ', contact: { email: 'STUDIO@example.test' } }).id, first.id);
  const client = store.linkClient(first.id, person);
  assert.throws(() => store.saveClient({ ...person, phone: '', email: 'STUDIO@example.test' }), /already/);
  assert.throws(() => store.saveClient({ ...person, email: '', phone: '910000000000' }), /already/);
  assert.throws(() => store.saveClient({ name: 'No contact' }), /fictional/);
  store.saveClient({ ...person, name: 'New name' }, client);
  assert.throws(() => store.saveClient(person, client), /changed/);
  assert.equal(store.staffData().clients.length, 1);
  store.updateEnquiry(first.id, 'Closed');
  assert.notEqual(store.recordEnquiry({ ...request, contact: person }).id, first.id);
});

test('website leads convert once and log progress, dates and communication after reload', () => {
  const { store, reopen } = setup();
  const lead = store.recordEnquiry(request);
  assert.throws(() => store.convertEnquiry(lead.id, 'Demo'), /Link/);
  const client = store.linkClient(lead.id, person);
  assert.throws(() => store.linkClient(lead.id, { name: 'Other', email: 'x@example.test' }), /already/);
  assert.throws(() => store.updateEnquiry(lead.id, 'New', { followUp: '2026-02-30' }), /valid/);
  store.updateEnquiry(lead.id, 'In review', { followUp: '2026-12-13', version: 1 });
  assert.throws(() => store.updateEnquiry(lead.id, 'Closed', { version: 1 }), /changed/);
  store.addActivity({ leadId: lead.id, channel: 'Call', text: 'Reviewed brief' });
  store.addActivity({ clientId: client.id, channel: 'Internal note', text: 'Schedule meeting' });
  assert.throws(() => store.addActivity({ clientId: client.id, channel: 'Email', text: '  ' }), /summary/);
  const draft = store.convertEnquiry(lead.id, 'Demo');
  assert.equal(store.convertEnquiry(lead.id, 'Other').id, draft.id);
  assert.equal(draft.spaces[0].items.length, 0);
  const data = reopen().staffData();
  assert.equal(data.clients.length, 1);
  assert.equal(dashboard(data).due.length, 1);
  assert.ok(data.history.some(a => a.text === 'Reviewed brief'));
  assert.ok(data.history.some(a => a.text === 'Schedule meeting'));
  store.updateEnquiry(lead.id, 'Closed');
  assert.equal(dashboard(store.staffData()).due.length, 0);
});

test('client estimate remains separate and both requests share the same linked client and BOQ', () => {
  const { store } = setup();
  store.signIn('demo-client');
  const p = store.createProject('Demo', 'client', true);
  const revision = store.saveRevision(p.id);
  const first = store.recordEnquiry({ ...request, revisionId: revision.id });
  store.signIn('demo-professional');
  const project = store.convertEnquiry(first.id);
  const saved = store.saveRevision(project.id);
  const client = store.saveClient(person);
  const fields = { clientId: client.id, revisionId: saved.id, validUntil: '2026-12-13', terms: 'Example' };
  assert.throws(() => store.createQuote(fields), /Link/);
  store.linkClient(first.id, fields);
  store.signIn('demo-client');
  store.recordEnquiry({ ...request, purpose: 'consultation', revisionId: revision.id });
  store.signIn('demo-professional');
  assert.ok(store.staffData().leads.every(e => e.clientId === client.id && e.professionalId === project.id));
  assert.throws(() => store.createQuote({ ...fields, clientId: store.saveClient({ name: 'Other', email: 'other@example.test' }).id }), /linked/);
  assert.equal(store.createQuote(fields).total, revision.estimate.subtotal);
  assert.deepEqual(store.getEnquiryRevision(first.id), revision);
});

test('only professional snapshots can be quoted and terms and valid future or same-day dates are mandatory', () => {
  const { store, fields } = example();
  const client = store.createProject('Client', 'client', true);
  assert.throws(() => store.createQuote({ ...fields, revisionId: store.saveRevision(client.id).id }), /professional/);
  for (const validUntil of ['', '2026-11-31', '2026-12-12']) assert.throws(() => store.createQuote({ ...fields, validUntil }), /valid|past/);
  assert.throws(() => store.createQuote({ ...fields, terms: '  ' }), /terms/);
  assert.equal(store.createQuote({ ...fields, validUntil: '2026-12-13' }).status, 'Draft');
});

test('approval requires human review and issued, accepted totals reflect only valid transitions', () => {
  const { store, fields, revision } = example();
  const q = store.createQuote(fields);
  assert.equal(q.total, '34070.625');
  assert.equal(dashboard(store.staffData()).review.length, 1);
  assert.throws(() => store.changeQuote(q.id, 'Issued'), /unavailable/);
  assert.throws(() => store.changeQuote(q.id, 'Approved'), /review/);
  const approved = store.changeQuote(q.id, 'Approved', true);
  assert.equal(approved.approvedBy, 'Demo professional and staff');
  assert.throws(() => store.changeQuote(q.id, 'Accepted'), /unavailable/);
  store.changeQuote(q.id, 'Issued');
  assert.equal(dashboard(store.staffData()).issued[0].total, revision.estimate.subtotal);
  assert.throws(() => store.createQuote({ ...fields, previousId: q.id, terms: 'New' }), /Withdraw/);
  store.changeQuote(q.id, 'Accepted');
  const metrics = dashboard(store.staffData());
  assert.equal(metrics.issued.length, 0);
  assert.equal(metrics.accepted[0].total, q.total);
  assert.throws(() => store.changeQuote(q.id, 'Withdrawn'), /unavailable/);
  assert.throws(() => store.createQuote({ ...fields, previousId: q.id, terms: 'New' }), /locked/);
});

test('validity uses local calendar days, includes expiry day and blocks late acceptance', () => {
  const { store, fields, setDay } = example();
  const q = store.createQuote(fields);
  store.changeQuote(q.id, 'Approved', true);
  const issued = store.changeQuote(q.id, 'Issued');
  assert.equal(quoteStatus(issued, fields.validUntil), 'Issued');
  setDay('2026-12-18');
  assert.equal(dashboard(store.staffData()).issued.length, 0);
  assert.throws(() => store.changeQuote(q.id, 'Accepted'), /unavailable/);
  assert.equal(localDay(new Date('2026-12-13T00:01:00+05:30')), '2026-12-13');
});

test('new revisions preserve exact snapshots and approval, reject stale, duplicate or mismatched changes', () => {
  const { store, reopen, fields, project, client, revision } = example();
  const q = store.createQuote(fields);
  store.changeQuote(q.id, 'Approved', true);
  assert.throws(() => store.createQuote(fields), /changed/);
  assert.throws(() => store.createQuote({ ...fields, previousId: q.id }), /already/);
  store.saveClient({ ...person, name: 'Updated studio' }, client);
  assert.throws(() => store.changeQuote(q.id, 'Issued'), /changed/);
  project.spaces[0].items[0].rate.amount = '100';
  store.saveProject(project);
  const updated = store.saveRevision(project.id);
  const next = store.createQuote({ ...fields, previousId: q.id, revisionId: updated.id });
  assert.equal(next.number, q.number);
  assert.equal(next.version, 2);
  assert.equal(next.status, 'Draft');
  assert.notEqual(next.total, q.total);
  assert.throws(() => store.changeQuote(q.id, 'Issued'), /unavailable/);
  const [latest, old] = reopen().staffData().quotes;
  assert.equal(old.client.name, person.name);
  assert.equal(old.total, revision.estimate.subtotal);
  assert.equal(old.status, 'Approved');
  assert.equal(latest.client.name, 'Updated studio');
  assert.deepEqual(store.getRevision(revision.id), revision);
});

test('print markup identifies approval, omits private notes, escapes terms and matches the source', () => {
  const { store, fields, revision } = example();
  const draft = store.createQuote(fields);
  const render = q => quotationMarkup(q, revision, '2026-12-13');
  assert.match(render(draft), /Unapproved/);
  const html = render(store.changeQuote(draft.id, 'Approved', true));
  assert.match(html, /Professional quotation/);
  assert.match(html, /₹34,070\.63/);
  assert.match(html, /&lt;terms&gt;/);
  assert.doesNotMatch(html, /PRIVATE|<terms>|Indicative estimate/);
  assert.throws(() => render({ ...draft, total: '1' }), /match/);
});

test('a failed revision write leaves the previous quotation intact and active', () => {
  const { store, storage, fields } = example();
  const q = store.createQuote(fields);
  const before = store.staffData();
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => store.createQuote({ ...fields, previousId: q.id, terms: 'New' }), /storage/);
  assert.deepEqual(store.staffData(), before);
});

test('stale decisions cannot withdraw a newly issued quote and a decline keeps its original record', () => {
  const { store, fields } = example();
  const q = store.createQuote(fields);
  store.changeQuote(q.id, 'Approved', true);
  store.changeQuote(q.id, 'Issued');
  assert.throws(() => store.changeQuote(q.id, 'Withdrawn', false, 'Approved'), /changed/);
  store.changeQuote(q.id, 'Declined');
  const newer = store.createQuote({ ...fields, previousId: q.id, terms: 'Changed scope' });
  store.changeQuote(newer.id, 'Withdrawn');
  const data = store.staffData();
  assert.deepEqual(data.quotes.map(row => row.status), ['Withdrawn', 'Declined']);
  assert.equal(dashboard(data).review.length, 0);
  assert.equal(dashboard(data).issued.length, 0);
});

test('legacy contact records without phone fields stay readable and a changed BOQ blocks approval', () => {
  const { store, fields, storage } = example();
  store.recordEnquiry(request);
  const quote = store.createQuote(fields);
  const key = 'dab-designflow-v01';
  const data = JSON.parse(storage.getItem(key));
  delete data.enquiries[0].contact;
  data.revisions[0].estimate.spaces[0].lines[0].amount = '0';
  storage.setItem(key, JSON.stringify(data));
  assert.equal(store.recordEnquiry({ ...request, contact: person }).duplicate, false);
  assert.throws(() => store.changeQuote(quote.id, 'Approved', true), /calculation/);
  assert.equal(store.staffData().quotes[0].status, 'Draft');
});
