import { escapeHtml as h, selected, currencyFormatter, displayDate } from './format.js';
import { link } from './site-content.js';
import { quoteStatus, validateDate } from './staff-store.js';

export const route = (page, params = {}) => '/designflow/' + page + '?' + new URLSearchParams(params);
export const go = (page, params) => { location.hash = route(page, params); };
export const staffLink = (page, label, params, style = 'secondary') => link(route(page, params), h(label), style);
export const clientLink = client => staffLink('clients', client.name, { id: client.id }, 'text-link');
export const quoteName = q => `${q.number} · R${q.version}`;
export const money = (currency, amount) => `<span class="money-value">${h(currencyFormatter(currency)(amount))}</span>`;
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

export function activityText(entry) {
  return entry.channel === 'Enquiry'
    ? entry.text.replace(/( · Follow up )(\d{4}-\d{2}-\d{2})$/, (_, label, date) => label + displayDate(date))
    : entry.text;
}

export function dateField(label, name, value, min = '') {
  return `<div class="date-field">${field(label + ' (DD-MM-YYYY)',
    `<input name="${name}" data-indian-date value="${h(displayDate(value))}" placeholder="DD-MM-YYYY"
      maxlength="10" pattern="[0-9]{2}-[0-9]{2}-[0-9]{4}" title="Use DD-MM-YYYY" ${min ? 'required' : ''}>`)}
    <label class="date-picker">Pick<input type="date" aria-label="Choose ${label} from calendar"
      value="${h(value)}" min="${h(min)}"></label></div>`;
}

export function parseDate(text) {
  if (text === '') return '';
  if (!/^\d{2}-\d{2}-\d{4}$/.test(text)) throw new Error('Enter the date as DD-MM-YYYY.');
  const iso = text.split('-').reverse().join('-');
  validateDate(iso);
  return iso;
}

export function bindDates(form) {
  for (const input of form.querySelectorAll('[data-indian-date]')) {
    const picker = input.closest('.date-field').querySelector('[type=date]');
    picker.onchange = () => { input.value = displayDate(picker.value); };
    input.oninput = () => {
      try { picker.value = parseDate(input.value); }
      catch { picker.value = ''; }
    };
  }
}

export function staffValues(form) {
  const values = Object.fromEntries(new FormData(form));
  for (const input of form.querySelectorAll('[data-indian-date]')) values[input.name] = parseDate(input.value);
  return values;
}

export function onForm(root, selector, action) {
  const form = root.querySelector(selector);
  if (!form) return;
  bindDates(form);
  form.onsubmit = event => {
    event.preventDefault();
    try {
      form.dataset.submitting = 'true';
      action(staffValues(form), event.submitter?.value);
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
    <span><strong>${h(quoteName(q))} · ${h(q.client.name)}</strong><small>${h(q.projectName)} · Valid through ${displayDate(q.validUntil)}</small></span>
    ${money(q.currency, q.total)}<span class="staff-tag">${quoteStatus(q, today)}</span></a>`).join('') || '<p class="empty-state">No quotations here yet. Prepare one from a saved professional BOQ revision.</p>';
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
