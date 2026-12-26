import test from 'node:test';
import assert from 'node:assert/strict';
import { demoAccounts, landingPage } from '../apps/web/access.js';
import { clientUnitLabel, measurementText } from '../apps/web/item-editor.js';
import { counted, printReference, currencyFormatter, displayDate, displayTime } from '../apps/web/format.js';
import { activityText, parseDate } from '../apps/web/staff-ui.js';
import { localDay, quoteStatus } from '../apps/web/staff-store.js';
import { reportMarkup } from '../apps/web/report.js';
import { clientReport } from '../apps/web/client-report.js';
import { quotationMarkup } from '../apps/web/quotation-page.js';
import { createDemoStore } from '../apps/web/prototype-store.js';

const [client, pro, staff, admin] = demoAccounts;

test('India midnight controls display, dashboard day and inclusive quotation validity', () => {
  const before = '2026-12-26T18:29:59.999Z';
  const after = '2026-12-26T18:30:00.000Z';
  assert.equal(displayDate(before), '26-12-2026');
  assert.equal(displayTime(after), '27-12-2026 00:00:00 IST');
  assert.equal(displayDate(new Date(after)), '27-12-2026');
  const q = { status: 'Issued', validUntil: '2026-12-26' };
  assert.equal(quoteStatus(q, localDay(before)), 'Issued');
  assert.equal(quoteStatus(q, localDay(after)), 'Expired');
  assert.equal(displayDate(q.validUntil), '26-12-2026');
});

test('Indian inputs retain ISO storage and reject ambiguous or impossible dates', () => {
  assert.equal(parseDate('29-02-2028'), '2028-02-29');
  assert.equal(parseDate(''), '');
  for (const value of ['2026-12-31','29-02-2026','26/12/2026','12-31-2026']) assert.throws(() => parseDate(value));
  const text = 'New · Follow up 2027-01-04';
  assert.equal(activityText({channel:'Enquiry', text}), 'New · Follow up 04-01-2027');
  assert.equal(activityText({channel:'Call', text}), text);
});

test('each environment has an explicit landing for all four roles', () => {
  for (const connected of [false, true]) {
    assert.deepEqual(demoAccounts.map(user => landingPage(user, null, connected)),
      ['client', 'professional', 'staff', connected ? 'users' : 'backup']);
  }
});

test('authorized destinations survive login without accepting arbitrary return addresses or other roles', () => {
  for (const connected of [false, true]) {
    assert.equal(landingPage(admin, 'professional', connected), 'professional');
    assert.equal(landingPage(staff, 'client', connected), 'client');
    assert.equal(landingPage(pro, 'staff', connected), 'professional');
    assert.equal(landingPage(staff, 'users', connected), 'staff');
    assert.equal(landingPage(client, 'professional', connected), 'client');
    assert.equal(landingPage(admin, '//example.test', connected), connected ? 'users' : 'backup');
    assert.equal(landingPage(staff, 'backup', connected), 'staff');
  }
  assert.equal(landingPage(staff, 'enquiries'), 'enquiries');
  assert.equal(landingPage(staff, 'enquiries', true), 'staff');
});

test('count labels follow the exact quantity and keep priced units unchanged', () => {
  assert.equal(measurementText({kind:'count', count:'1'}), '1 unit');
  assert.equal(clientUnitLabel('each', '1.00'), 'unit');
  assert.equal(clientUnitLabel('each', '2'), 'units');
  assert.equal(clientUnitLabel('ft2', '1'), 'sq ft');
  assert.equal(counted(1, 'item'), '1 item');
  assert.equal(counted(0, 'item'), '0 items');
  assert.equal(currencyFormatter()('26510.625'), '₹26,510.63');
});

test('printed reference escapes project and quotation text and retains the saved revision', () => {
  const ref = printReference({project:{name:'<Studio> & Co'},number:3},'Q<1>');
  assert.match(ref, /&lt;Studio&gt; &amp; Co/);
  assert.match(ref, /Q&lt;1&gt; · Revision 3/);
});

test('all report types keep the original project and revision independent of later edits', () => {
  const memory = () => {
    const data = new Map();
    return {getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  };
  const store = createDemoStore({storage:memory(),session:memory(),now:()=> '2026-12-13T18:30:00.000Z'});
  store.signIn('demo-professional');
  const recipient = store.saveClient({name:'Example',email:'sample@example.test'});
  const project = store.createProject('Synthetic plan','professional',true);
  const revision = store.saveRevision(project.id);
  const q = store.createQuote({clientId:recipient.id,revisionId:revision.id,validUntil:'2026-12-31',terms:'Test only'});
  project.name = 'Later draft';
  store.saveProject(project);
  const saved = store.getRevision(revision.id);
  for (const html of [reportMarkup(saved),clientReport(saved),quotationMarkup(q,saved,'2026-12-14')]) {
    assert.match(html,/print-reference[^>]*><span>Synthetic plan<\/span>\s*<strong>[^<]*Revision 1<\/strong>/);
    assert.doesNotMatch(html,/Later draft/);
    assert.match(html,/14-12-2026/);
  }
  assert.equal(q.total,saved.estimate.subtotal);
});
