import { escapeHtml as h, selected, currencyFormatter } from './format.js';
import { link } from './site-content.js';
import { quoteStatus } from './staff-store.js';

export const route = (page, params = {}) => '/designflow/' + page + '?' + new URLSearchParams(params);
export const go = (page, params) => { location.hash = route(page, params); };
export const staffLink = (page, label, params, style = 'secondary') => link(route(page, params), h(label), style);
export const clientLink = client => staffLink('clients', client.name, { id: client.id }, 'text-link');
export const quoteName = q => `${q.number} · R${q.version}`;
export const money = (currency, amount) => h(currencyFormatter(currency)(amount));
export const field = (title, control) => `<label class="field"><span class="field-label">${title}</span>${control}</label>`;
export const options = (list, value) => list.map(item =>
  `<option${selected(item, value)}>${h(item)}</option>`).join('');
export const submit = title => `<div><button class="primary">${title}</button></div><p class="status-error" role="alert"></p>`;
export const note = (name, title, value = '') => field(title,
  `<textarea name="${name}" required rows="4" maxlength="4000">${h(value)}</textarea>`);

export function contactFields(person = {}, optional = false, publicForm = false) {
  return `${field('Client name' + (optional ? ' (optional)' : ''), `<input name="name" maxlength="100" value="${h(person.name)}" ${optional ? '' : 'required'}>`)}
    <div class="staff-pair">
      ${field(publicForm ? 'Email' : 'Demo email', `<input name="email" type="email" maxlength="180" value="${h(person.email)}">`)}
      ${field(publicForm ? 'Phone' : 'Demo phone', `<input name="phone" type="tel" maxlength="25" value="${h(person.phone)}">`)}
    </div><small>${optional ? 'Contact details are optional.' : 'Provide an email or phone.'} Use fictional details only.</small>`;
}

export function clientSelect(clients, label = 'Client') {
  return field(label, `<select required name="clientId"><option value="">Choose a client</option>${clients.map(c =>
    `<option value="${h(c.id)}">${h(c.name)} · ${h(c.email || c.phone)}</option>`).join('')}</select>`);
}

export function onForm(root, selector, action) {
  const form = root.querySelector(selector);
  if (form) form.onsubmit = event => {
    event.preventDefault();
    try {
      form.dataset.submitting = 'true';
      action(Object.fromEntries(new FormData(form)), event.submitter?.value);
    }
    catch (error) {
      const alert = form.querySelector('[role=alert]');
      alert.textContent = error.message;
      alert.scrollIntoView({ block: 'nearest' });
    } finally { delete form.dataset.submitting; }
  };
}

export function quoteRows(quotes, today) {
  return quotes.map(q => `<a class="staff-row" href="#${route('quotations', { id: q.id })}">
    <span><strong>${h(quoteName(q))} · ${h(q.client.name)}</strong><small>${h(q.projectName)} · Valid through ${h(q.validUntil)}</small></span>
    <span>${money(q.currency, q.total)}</span><span class="staff-tag">${quoteStatus(q, today)}</span></a>`).join('') || '<p class="empty-state">No quotations here yet. Prepare one from a saved professional BOQ revision.</p>';
}

export function filters(root, label, records, draw, statuses = [], active = '') {
  const panel = root.querySelector('#directory');
  panel.innerHTML = `<div class="staff-filter">${field(label, '<input type="search" placeholder="Search…">')}
    ${statuses.length ? field('Filter by status', `<select><option value="">All statuses</option>${options(statuses, active)}</select>`) : ''}</div>
    <small role="status"></small><div class="staff-results"></div>`;
  function refresh() {
    const search = panel.querySelector('input').value.trim().toLowerCase();
    const status = panel.querySelector('select')?.value;
    const rows = records.filter(r => (!status || status === r.status) && r.search.toLowerCase().includes(search));
    panel.querySelector('[role=status]').textContent = `${rows.length} of ${records.length} records`;
    panel.querySelector('.staff-results').innerHTML = rows.length ? draw(rows.map(r => r.record)) : records.length ? '<p class="empty-state">No matches. Clear your search or change the status filter.</p>' : '<p class="empty-state">No records in this view yet.</p>';
  }
  panel.oninput = refresh;
  refresh();
}
