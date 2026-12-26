import { displayDate, displayTime, escapeHtml as h } from './format.js';
import { clientReport } from './client-report.js';
import { projectPath } from './project-pages.js';
import { link } from './site-content.js';
import { channels, dashboard, enquiryStatuses } from './staff-store.js';
import { clientLink, activityText, dateField, clientSelect, contactFields, field, filters, go, money, note, onForm,
  options, quoteRows, route, staffLink, submit } from './staff-ui.js';
import { quotations } from './quotation-page.js';

const contactLine = c => [c?.email, c?.phone].filter(Boolean).join(' · ');
const nameOf = (data, lead) => data.clients.find(c => c.id === lead.clientId)?.name
  || lead.contact?.name || (lead.revisionId ? 'Estimate request' : 'Website enquiry');
const leadLink = e => staffLink('enquiries', e.topic, { id: e.id }, 'text-link');
const boqLink = id => link(projectPath('professional', id), 'Open professional draft', 'secondary');
const newLead = client => staffLink('enquiries', 'New enquiry', client ? { new: 1, client: client.id } : { new: 1 }, 'primary');

function leadRows(data, leads) {
  return leads.map(e => `<a class="staff-row" href="#${route('enquiries', { id: e.id })}">
    <span><strong>${h(e.topic)}</strong><small>${h(nameOf(data, e))} · ${h(displayDate(e.createdAt))}</small></span>
    <span>${e.followUp && e.status !== 'Closed' ? `${e.followUp < data.today ? 'Overdue' : 'Follow up'} · ${displayDate(e.followUp)}` : ''}</span>
    <span class="staff-tag">${h(e.status)}</span></a>`).join('') || '<p class="empty-state">No enquiries here yet. Add an enquiry or record a sample from Contact.</p>';
}

function overview(root, { data }) {
  const { open, due, review, issued, accepted } = dashboard(data);
  const values = totals => totals.map(t => money(t.currency, t.total)).join(' · ') || '—';
  const metric = (label, value, page, params) =>
    `<a class="site-card" href="#${route(page, params)}"><small>${label}</small><strong>${value}</strong></a>`;
  root.innerHTML = `<div class="staff-title"><div><small>Studio overview · ${displayDate(data.today)}</small><h1>Staff dashboard</h1></div>
    <div class="actions">${staffLink('clients', 'Add client', { new: 1 })}${newLead()}</div></div>
    <div class="actions staff-shortcuts">
      ${staffLink('enquiries', 'Follow-ups due (' + due.length + ')', { view: 'due' })}
      ${staffLink('quotations', 'Review drafts (' + review.length + ')', { status: 'Draft' })}
      ${staffLink('professional', 'Open BOQ projects')}
    </div>
    <div class="staff-metrics">
      ${metric('Open enquiries', open.length, 'enquiries', { view: 'open' })}
      ${metric('Follow-ups due', due.length, 'enquiries', { view: 'due' })}
      ${metric('Clients', data.clients.length, 'clients')}
      ${metric('Awaiting approval', review.length, 'quotations', { status: 'Draft' })}
      ${metric('Active issued value', values(issued), 'quotations', { status: 'Issued' })}
      ${metric('Accepted value', values(accepted), 'quotations', { status: 'Accepted' })}
    </div>
    <div class="staff-columns">
      <section class="site-card"><h2>Follow up today</h2>
        ${due.length ? leadRows(data, due.slice(0, 5)) : '<p>No pending or overdue follow-ups.</p>'}
      </section>
      <section class="site-card"><h2>Review quotations</h2>${review.length ? quoteRows(review.slice(0, 5), data.today) : '<p class="empty-state">No quotations awaiting review.</p>'}</section>
    </div>
    <section class="site-card"><div class="staff-title"><h2>Recent enquiries</h2>${staffLink('enquiries', 'View all')}</div>
      ${leadRows(data, data.leads.slice(0, 5))}</section>`;
}

function timeline(data, leads, client) {
  const entries = data.history.filter(a => (client && a.clientId === client.id) || leads.some(e => e.id === a.leadId));
  return `<section class="site-card stack"><h2>Communication &amp; activity</h2>
    <form class="stack" id="activity">
      ${field('Activity type', `<select name="channel">${options(channels)}</select>`)}
      ${note('text', 'Note or conversation summary')}<small>Internal log only. No message will be sent.</small>
      ${submit('Log activity')}
    </form>
    <div>${entries.map(a => {
      const enquiry = leads.find(e => e.id === a.leadId);
      return `<div class="staff-event"><strong>${h(a.channel)}</strong>
        <small>${h(displayTime(a.at))} · ${h(a.actor)}</small>
        ${client && enquiry ? leadLink(enquiry) : ''}
        ${a.quoteId ? staffLink('quotations', 'View quotation', { id: a.quoteId }, 'text-link') : ''}
        <p>${h(activityText(a))}</p></div>`;
    }).join('') || '<p>No activity recorded.</p>'}</div></section>`;
}

function clientForm(client) {
  return `<form id="client" class="stack">${contactFields(client)}${submit(client?.version ? 'Save client' : 'Create client')}</form>`;
}

function clients(root, { data, params, store, refresh }) {
  const client = data.clients.find(c => c.id === params.get('id'));
  if (params.has('new')) {
    root.innerHTML = `<h1>New client</h1><div class="site-card form-layout">${clientForm()}</div>`;
    onForm(root, '#client', values => {
      const saved = store.saveClient(values);
      if (params.has('source')) go('quotations', { source: params.get('source'), client: saved.id });
      else go('clients', { id: saved.id });
    });
  } else if (client) {
    const leads = data.leads.filter(e => e.clientId === client.id);
    root.innerHTML = `<div class="staff-title"><h1>${h(client.name)}</h1>${newLead(client)}</div>
      <div class="staff-columns"><div class="stack">
        <section class="site-card"><p>${h(contactLine(client))}</p><details><summary>Edit contact details</summary>${clientForm(client)}</details></section>
        <section class="site-card"><h2>Enquiries &amp; projects</h2>${leadRows(data, leads)}
          ${[...new Set(leads.map(e => e.professionalId).filter(Boolean))].map(id =>
            `<div class="actions">${h(store.getProject(id).name)} ${boqLink(id)}</div>`).join('')}</section>
        <section class="site-card"><h2>Quotations</h2>${quoteRows(data.quotes.filter(q => q.client.id === client.id), data.today)}</section>
      </div>${timeline(data, leads, client)}</div>`;
    onForm(root, '#client', values => { store.saveClient(values, client); refresh(); });
    onForm(root, '#activity', values => { store.addActivity({ ...values, clientId: client.id }); refresh(); });
  } else {
    root.innerHTML = `<div class="staff-title"><h1>Clients</h1>${staffLink('clients', 'Add client', { new: 1 }, 'primary')}</div><section class="site-card" id="directory"></section>`;
    filters(root, 'Search by name, email or phone', data.clients.map(c => ({ record: c, search: c.name + ' ' + contactLine(c) })),
      rows => rows.map(c => `<a class="staff-row" href="#${route('clients', { id: c.id })}"><span><strong>${h(c.name)}</strong>
        <small>${h(contactLine(c))}</small></span><span>${data.leads.filter(e => e.clientId === c.id).length} enquiries</span><span>View →</span></a>`).join(''));
  }
}

function leadDetail(root, lead, { data, store, refresh }) {
  const client = data.clients.find(c => c.id === lead.clientId);
  const project = lead.professionalId && store.getProject(lead.professionalId);
  const latest = project && store.listRevisions(project.id)[0];
  const quotes = data.quotes.filter(q => q.projectId === lead.professionalId);
  root.innerHTML = `<div class="staff-title"><h1>${h(lead.topic)}</h1>${staffLink('enquiries', 'All enquiries')}</div>
    <div class="staff-columns"><div class="stack">
      <section class="site-card stack">
        <small>${h(displayDate(lead.createdAt))} · ${h(lead.purpose || 'Enquiry')} · ${h(lead.status)}</small>
        <p>${h(lead.message)}</p>
        ${lead.contact ? `<p>${h(lead.contact.name)} ${h(contactLine(lead.contact))}</p>` : ''}
        ${lead.revisionId ? '<details id="snapshot"><summary>Review submitted estimate</summary><div></div></details>' : ''}
        <form id="progress" class="stack"><div class="staff-pair">
          ${field('Status', `<select name="status">${options(enquiryStatuses, lead.status)}</select>`)}
          ${dateField('Follow-up date', 'followUp', lead.followUp)}
        </div>${submit('Save follow-up & status')}</form>
      </section>
      <section class="site-card stack"><h2>Client</h2>
        ${client ? `<p>${clientLink(client)} · ${h(contactLine(client))}</p>` : `
          ${data.clients.length ? `<form id="link" class="stack">${clientSelect(data.clients, 'Existing client')}${submit('Link client')}</form>` : ''}
          <details ${data.clients.length ? '' : 'open'}><summary>Convert to new client</summary>${clientForm(lead.contact)}</details>`}
      </section>
      <section class="site-card stack"><h2>Professional BOQ</h2>
        ${project ? `<strong>${h(project.name)}</strong><div class="actions">${boqLink(project.id)}
          ${latest ? staffLink('quotations', 'Prepare quotation', { source: latest.id }) : '<small>Save a BOQ revision to prepare a quotation.</small>'}</div>
          ${quotes.length ? quoteRows(quotes, data.today) : ''}`
        : lead.revisionId || client ? `<form class="stack" id="convert">
          ${lead.revisionId ? '<small>Copy the submitted estimate for professional review.</small>' : field('Project name', '<input name="project" required maxlength="120">')}
          ${submit('Create professional draft')}</form>` : '<p>Link a client first to start a project.</p>'}
      </section>
    </div>${timeline(data, [lead])}</div>`;
  const snapshot = root.querySelector('#snapshot');
  if (snapshot) snapshot.ontoggle = () => {
    if (snapshot.open) snapshot.querySelector('div').innerHTML = clientReport(store.getEnquiryRevision(lead.id));
  };
  onForm(root, '#progress', v => {
    store.updateEnquiry(lead.id, v.status, { followUp: v.followUp, version: lead.version ?? 0 });
    refresh();
  });
  onForm(root, '#activity', v => { store.addActivity({ ...v, leadId: lead.id }); refresh(); });
  for (const selector of ['#client', '#link']) onForm(root, selector, v => { store.linkClient(lead.id, v); refresh(); });
  onForm(root, '#convert', v => { location.hash = projectPath('professional', store.convertEnquiry(lead.id, v.project).id); });
}

function enquiries(root, context) {
  const { params, data, store } = context;
  const lead = data.leads.find(e => e.id === params.get('id'));
  if (lead) return leadDetail(root, lead, context);
  if (params.has('new')) {
    const client = data.clients.find(c => c.id === params.get('client'));
    root.innerHTML = `<h1>New enquiry</h1><form id="lead" class="site-card form-layout">
      ${client ? clientLink(client) : contactFields({}, true)}
      ${field('Topic', '<input name="topic" required maxlength="100">')}${note('message', 'Project brief')}
      ${submit('Record enquiry')}</form>`;
    onForm(root, '#lead', v => {
      const result = store.recordEnquiry({ topic: v.topic, message: v.message, contact: v, clientId: client?.id });
      go('enquiries', { id: result.id });
    });
    return;
  }
  const view = params.get('view');
  const entries = view === 'due' ? dashboard(data).due : view === 'open' ? dashboard(data).open : data.leads;
  root.innerHTML = `<div class="staff-title"><h1>${view === 'due' ? 'Follow-ups due' : view === 'open' ? 'Open enquiries' : 'Enquiries'}</h1>
    <div class="actions">${view ? staffLink('enquiries', 'All enquiries') : ''}${newLead()}</div></div><section class="site-card" id="directory"></section>`;
  filters(root, 'Search enquiries', entries.map(e => ({ status: e.status, record: e,
    search: [e.topic, e.message, nameOf(data, e), contactLine(e.contact), e.contact?.name].join(' ') })), rows => leadRows(data, rows), enquiryStatuses);
}

const pages = { staff: overview, enquiries, clients, quotations };

export function renderStaff(root, store, page, params) {
  const data = store.staffData();
  root.innerHTML = `<div class="staff"><nav aria-label="Staff tools" class="actions no-print">
    ${Object.keys(pages).map(key => `<a href="#/designflow/${key}" ${page === key ? 'aria-current="page"' : ''}>${key === 'staff' ? 'Dashboard' : key[0].toUpperCase() + key.slice(1)}</a>`).join('')}
    <small>Local demo · Fictional data only</small></nav><div class="stack" id="staff-page"></div></div>`;
  // Independent forms share one page. Saving a note must not clear an unfinished contact or follow-up.
  const refresh = () => {
    const pending = [...root.querySelectorAll('form[id]:not([data-submitting])')].map(form => ({
      id: form.id, values: new FormData(form), expanded: form.closest('details')?.open,
    }));
    const updated = renderStaff(root, store, page, params);
    const matches = record => record.id === params.get('id');
    const oldLead = data.leads.find(matches);
    const newLead = updated.leads.find(matches);
    for (const { id, values, expanded } of pending) {
      const form = root.querySelector('#' + id);
      if (!form) continue;
      if (id === 'client' && data.clients.find(matches)?.version !== updated.clients.find(matches)?.version) continue;
      if (id === 'progress' && (oldLead.status !== newLead.status || oldLead.followUp !== newLead.followUp)) continue;
      if (expanded) form.closest('details').open = true;
      for (const [key, value] of values) form.elements.namedItem(key).value = value;
      form.querySelector('[data-indian-date]')?.dispatchEvent(new Event('input'));
    }
  };
  pages[page](root.querySelector('#staff-page'), { data, store, params, refresh });
  return data;
}
