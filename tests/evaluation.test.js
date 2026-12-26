import test from 'node:test';
import assert from 'node:assert/strict';
import { demoAccounts, landingPage } from '../apps/web/access.js';
import { clientUnitLabel, measurementText } from '../apps/web/item-editor.js';
import { counted, printReference, currencyFormatter } from '../apps/web/format.js';
import { reportMarkup } from '../apps/web/report.js';
import { clientReport } from '../apps/web/client-report.js';
import { quotationMarkup } from '../apps/web/quotation-page.js';
import { createDemoStore } from '../apps/web/prototype-store.js';

const [client, pro, staff, admin] = demoAccounts;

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
  const store = createDemoStore({storage:memory(),session:memory(),now:()=> '2026-12-14T08:00:00.000Z'});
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
  }
  assert.equal(q.total,saved.estimate.subtotal);
});
