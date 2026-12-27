import { currencyFormatter, displayNote, displayDate, displayTime, escapeHtml as h, printHelp, printReference } from './format.js';
import { brandLogo } from './branding.js';
import { billTable, reportRows } from './report.js';
import { projectPath, reportPath } from './project-pages.js';
import { link } from './site-content.js';
import { quoteStatus, quoteActions } from './staff-store.js';
import { dateField, clientLink, clientSelect, field, filters, go, money, note, onForm, quoteName, quoteRows, staffLink, submit } from './staff-ui.js';

const labels = { Approved: 'Approve quotation', Issued: 'Mark issued', Accepted: 'Record acceptance',
  Declined: 'Record decline', Withdrawn: 'Withdraw' };
const statuses = ['Draft', 'Approved', 'Issued', 'Accepted', 'Declined', 'Withdrawn', 'Expired', 'Superseded'];
const sourceLink = revision => link(reportPath(revision.id), `BOQ revision ${revision.number}`, 'secondary');
const draftLink = id => link(projectPath('professional', id), 'Open BOQ editor', 'secondary');

export function quotationMarkup(q, revision, today) {
  if (revision.id !== q.revisionId || q.projectId !== revision.project.id || q.total !== revision.estimate.subtotal) {
    throw new Error('The quotation and BOQ revision do not match.');
  }
  const status = quoteStatus(q, today);
  const money = currencyFormatter(q.currency);
  const lines = reportRows(revision).flatMap(room => room.lines);
  return `<article class="report quotation">
    ${printReference(revision, quoteName(q))}
    <div class="page-lead">
      <div class="staff-title">${brandLogo('report')}<strong>${h(quoteName(q))} · ${h(status)}</strong></div>
      <h1>${q.approvedAt ? 'Professional quotation' : 'Quotation draft · Unapproved'}</h1>
      <p>Local demonstration only · Sample rates · No commercial offer</p>
    </div>
    <div class="staff-pair">
      <div><small>Prepared for</small><h2>${h(q.client.name)}</h2><p>${h([q.client.email, q.client.phone].filter(Boolean).join(' · '))}</p></div>
      <div><small>Project</small><h2>${h(q.projectName)}</h2><p>BOQ revision ${h(revision.number)} · ${h(q.currency)}</p></div>
    </div>
    <p>Prepared ${displayDate(q.createdAt)}${q.issuedAt ? ' · Issued ' + displayDate(q.issuedAt) : ''} · Valid through ${displayDate(q.validUntil)}</p>
    ${q.approvedAt ? `<p>Reviewed and approved by ${h(q.approvedBy)} · ${displayDate(q.approvedAt)}</p>` : '<p>Pending human review. Do not issue.</p>'}
    ${billTable(lines, money, '', undefined, false)}
    <p class="report-total">Quotation total ${h(money(q.total))}</p><small>${displayNote}</small>
    <h2>Scope &amp; terms</h2><p class="quote-terms">${h(q.terms)}</p>
  </article>`;
}

function compose(root, { data, store, params }, revision) {
  const project = revision.project;
  if (project.mode !== 'professional') throw new Error('Choose a saved professional BOQ.');
  const current = data.quotes.find(q => q.projectId === project.id && !q.supersededBy);
  const lead = data.leads.find(e => e.professionalId === project.id);
  const client = data.clients.find(c => c.id === (current?.client.id ?? lead?.clientId));
  const status = current && quoteStatus(current, data.today);
  const revisions = store.listRevisions(project.id);
  root.innerHTML = `<div class="staff-title"><h1>${current ? 'Revise quotation' : 'Prepare quotation'}</h1>${draftLink(project.id)}</div>
    <div class="site-card stack"><h2>${h(project.name)}</h2>
      <p>${money(project.currency, revision.estimate.subtotal)} · Demonstration rates only</p>
      <div class="actions">${field('Saved BOQ', `<select id="source">${revisions.map(r =>
        `<option value="${h(r.id)}" ${r.id === revision.id ? 'selected' : ''}>Revision ${r.number} · ${h(displayDate(r.createdAt))}</option>`).join('')}</select>`)}
        ${sourceLink(revision)}${lead ? staffLink('enquiries', 'Linked enquiry', { id: lead.id }) : ''}</div>
      ${current ? quoteRows([current], data.today) : ''}
    </div><div id="prepare"></div>`;
  root.querySelector('#source').onchange = e => go('quotations', { source: e.target.value });
  const panel = root.querySelector('#prepare');
  if (['Issued', 'Accepted'].includes(status)) {
    panel.innerHTML = status === 'Issued' ? 'Withdraw the issued quotation before revising it.' : 'Accepted quotations are locked.';
  } else if (lead && !client) {
    panel.innerHTML = `<p>Link the submitted enquiry to a client first.</p>${staffLink('enquiries', 'Open enquiry', { id: lead.id })}`;
  } else {
    panel.innerHTML = `<form class="site-card form-layout">
      ${client ? `<p>Prepared for ${clientLink(client)} · ${h(client.email || client.phone)}</p>`
        : clientSelect(data.clients) + staffLink('clients', 'Add client', { new: 1, source: revision.id }, 'text-link')}
      ${dateField('Valid through (inclusive)', 'validUntil', current?.validUntil, data.today)}
      ${note('terms', 'Client-facing scope, terms and exclusions', current?.terms)}
      <p>${current ? 'Saving will supersede the current version and require fresh approval.' : 'Save for human review before issue.'}</p>
      ${submit(current ? 'Save new revision' : 'Save quotation draft')}
    </form>`;
    const picker = panel.querySelector('[name=clientId]');
    if (picker && params.has('client')) picker.value = params.get('client');
    onForm(root, 'form', values => {
      const recipient = client ?? data.clients.find(c => c.id === values.clientId);
      const saved = store.createQuote({ ...values, revisionId: revision.id, clientId: recipient.id,
        clientVersion: recipient.version, previousId: current?.id });
      go('quotations', { id: saved.id });
    });
  }
}

function show(root, { data, store, refresh }, q) {
  const revision = store.getRevision(q.revisionId);
  const history = data.quotes.filter(row => row.projectId === q.projectId);
  const status = quoteStatus(q, data.today);
  const actions = quoteActions(q, data.today);
  const approved = ['Approved', 'Issued', 'Accepted'].includes(status);
  root.innerHTML = `<div class="actions no-print">
    ${staffLink('quotations', 'All quotations')}${sourceLink(revision)}${draftLink(q.projectId)}
    ${staffLink('clients', 'Client history', { id: q.client.id })}
    ${!q.supersededBy && !['Issued', 'Accepted'].includes(status) ? staffLink('quotations', 'New revision', { source: revision.id }) : ''}
    ${approved ? '<button class="primary" id="print-quote">Print / Save PDF</button>' + printHelp : ''}
    </div>
    <div class="review-strip no-print"><strong>${h(quoteName(q))} · ${h(status)}</strong>
      <span>${status === 'Draft' ? 'Review the full document before approval.' : status === 'Accepted' ? 'Accepted and locked.' : 'Valid through ' + displayDate(q.validUntil)}</span>
      <strong>${money(q.currency, q.total)}</strong></div>
    ${quotationMarkup(q, revision, data.today)}
    ${actions.length ? `<form class="site-card stack no-print">
      <h2>Review &amp; status</h2>
      ${status === 'Draft' ? '<label><input type="checkbox" name="reviewed"> I reviewed the client, scope, measurements, specifications, rates, total, validity and terms.</label>' : ''}
      <small>Record decisions locally. No emails or documents are sent.</small>
      <div class="actions">${actions.map(s => `<button class="${s === actions[0] ? 'primary' : 'secondary'}" value="${s}">${labels[s]}</button>`).join('')}</div>
      <p role="alert" class="status-error"></p></form>` : ''}
    <section class="site-card no-print"><h2>Quotation history</h2>${quoteRows(history, data.today)}
      ${data.history.filter(a => a.quoteId === q.id).map(a => `<p>${h(a.text)} · ${h(a.actor)} · ${h(displayTime(a.at))}</p>`).join('')}
    </section>`;
  root.querySelector('#print-quote')?.addEventListener('click', () => {
    const latest = store.staffData();
    const current = latest.quotes.find(row => row.id === q.id);
    if (!current || quoteStatus(current, latest.today) !== status) return refresh();
    window.print();
  });
  onForm(root, 'form', (values, next) => {
    if (next === 'Approved' && !values.reviewed) throw new Error('Review the details and tick the confirmation before approving.');
    if (!window.confirm(`${labels[next]} · ${quoteName(q)} for ${q.client.name}? This records a local decision only.`)) return;
    store.changeQuote(q.id, next, values.reviewed === 'on', q.status);
    refresh();
  });
}

export function quotations(root, context) {
  const { params, data, store } = context;
  if (params.has('source')) return compose(root, context, store.getRevision(params.get('source')));
  if (params.has('id')) {
    const q = data.quotes.find(row => row.id === params.get('id'));
    if (!q) throw new Error('Quotation unavailable.');
    return show(root, context, q);
  }
  const sources = store.listProjects().filter(p => p.mode === 'professional');
  root.innerHTML = `<div class="staff-title"><h1>Quotations</h1>${staffLink('professional', 'Professional Workspace')}</div>
    <form class="site-card stack">${field('Prepare from a professional project', `<select required name="project">
      <option value="">Choose a project</option>${sources.map(p => `<option value="${h(p.id)}">${h(p.name)}</option>`).join('')}</select>`)}
      ${submit('Use latest saved BOQ')}</form>
    <section class="site-card" id="directory"></section>`;
  onForm(root, 'form', values => {
    const revision = store.listRevisions(values.project)[0];
    if (!revision) throw new Error('Open the project in Professional Workspace and save a BOQ revision first.');
    go('quotations', { source: revision.id });
  });
  filters(root, 'Search by quotation, project or client', data.quotes.map(q => ({
    record: q, search: [quoteName(q), q.projectName, q.client.name].join(' '), status: quoteStatus(q, data.today),
  })), rows => quoteRows(rows, data.today), statuses, params.get('status'));
}
