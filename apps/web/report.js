import { feedback } from './interface.js';
import { currencyFormatter, displayNote, displayDate, escapeHtml as h, selected, printHelp, printReference } from './format.js';
import { quantityTrace, rateUnitLabel } from './item-editor.js';
import { projectPath, reportPath } from './project-pages.js';
import { link } from './site-content.js';
import { combineAmounts, compareRevisions, reportRows } from './revisions.js';
import { clientReport } from './client-report.js';
import { can } from './access.js';
import { brandLogo } from './branding.js';

export { reportRows };
// Use the page margin, never an overlay on the bill. Read the current snapshot
// at print time so Ctrl+P and the print buttons follow the same selection.
export function prepareReportPrint() {
  const ref = document.querySelector('.report .print-reference');
  const style = document.documentElement.style;
  style.removeProperty('--report-reference');
  if (!ref) return;
  const name = Array.from(ref.querySelector('span').textContent.trim().replace(/\s+/g, ' '));
  const title = name.length > 48 ? name.slice(0, 47).join('') + '…' : name.join('');
  const label = title + ' · ' + ref.querySelector('strong').textContent;
  style.setProperty('--report-reference', '"' + CSS.escape(label) + '"');
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', prepareReportPrint);
  window.addEventListener('afterprint', () => document.documentElement.style.removeProperty('--report-reference'));
}
const views = { room: 'By room', trade: 'By trade', consolidated: 'Consolidated' };

export function billTable(lines, money, name, subtotal, showRemarks = true) {
  return `<div class="table-scroll" role="region" aria-label="Bill details" tabindex="0"><table class="bill">
    <colgroup>${[5, 16, 36, 12, 7, 11, 13].map((width) => `<col style="width:${width}%">`).join('')}</colgroup>
    <thead><tr><th>No.</th><th>Room / trade</th><th>Description &amp; specification</th><th>Quantity</th><th>Unit</th><th>Demo rate</th><th>Amount</th></tr></thead>
    <tbody>${lines.map((line) => `<tr>
      <td>${line.number}</td><td>${h(line.room)}<br>${h(line.trade)}</td>
      <td><strong>${h(line.name)}</strong>${[line.material, line.finish, line.specification, showRemarks && line.remarks && 'Remarks — ' + line.remarks]
        .filter(Boolean).map((value) => `<div>${h(value)}</div>`).join('')}
        <small>${h(quantityTrace(line.item, line))}</small></td>
      <td>${h(line.quantity)}</td><td>${h(rateUnitLabel(line.rate.unit))}</td>
      <td>${h(money(line.rate.amount))}</td><td>${h(money(line.amount))}</td>
    </tr>`).join('')}
    ${subtotal !== undefined ? `<tr class="bill-subtotal"><th colspan="6">${h(name)} subtotal</th><td>${h(money(subtotal))}</td></tr>` : ''}
    </tbody></table></div>`;
}

export function reportMarkup(revision, view = 'room') {
  const { project, estimate } = revision;
  const money = currencyFormatter(project.currency);
  const rooms = reportRows(revision);
  const lines = rooms.flatMap((room) => room.lines);
  let sections = rooms;
  if (view === 'trade') {
    const totals = new Map(revision.tradeTotals?.map(({ trade, subtotal }) => [trade, subtotal]));
    sections = [...Map.groupBy(lines, (line) => line.trade)].map(([name, group]) => ({
      name, lines: group, subtotal: totals.get(name) ?? combineAmounts(group.map((line) => line.amount)),
    }));
  }
  if (view === 'consolidated') sections = [{ name: 'All items', lines }];
  return `${printReference(revision)}<div class="page-lead">${brandLogo('report')}<p>DAB Designs · DesignFlow / Bill of quantities · ${views[view]}</p>
      <h1>${h(project.name || 'Untitled project')}</h1>
      <p>Indicative estimate · Revision ${revision.number} · ${h(displayDate(revision.createdAt))} · ${h(project.propertyType)} · ${h(project.currency)}</p>
      <p>Demonstration rates only. Official quotations require DAB Designs review.</p>
      ${project.notes ? `<p>${h(project.notes)}</p>` : ''}
    </div>
    ${sections.map(({ name, notes, lines, subtotal }) => `<section><h2>${h(name)}</h2>
      ${notes ? `<p>${h(notes)}</p>` : ''}
      ${lines.length ? billTable(lines, money, name, subtotal) : '<p>No items.</p>'}</section>`).join('')}
    ${view === 'trade' && !revision.tradeTotals ? '<small>Legacy trade subtotals sum saved line amounts. The saved project total is authoritative.</small>' : ''}
    <p class="report-total">Grand total ${h(money(estimate.subtotal))}</p><small>${displayNote}</small>`;
}

export function comparisonMarkup(before, after) {
  const { changes, delta } = compareRevisions(before, after);
  const money = currencyFormatter(before.project.currency);
  const signed = (value) => value.startsWith('-') ? '−' + money(value.slice(1)) : (value === '0' ? '' : '+') + money(value);
  const pair = (change, format) => [change.from, change.to].map((line) => line ? h(format(line)) : '—').join(' → ');
  return `<h2>Revision ${before.number} → ${after.number}</h2>
    <p>Grand total ${h(money(before.estimate.subtotal))} → ${h(money(after.estimate.subtotal))} · Difference <strong>${h(signed(delta))}</strong></p>
    ${changes.length ? `<div class="table-scroll"><table><thead><tr><th>Change</th><th>Room / item</th><th>Quantity</th><th>Demo rate</th><th>Amount</th><th>Difference</th></tr></thead>
    <tbody>${changes.map((change) => `<tr>
      <td><strong>${change.status}</strong><br>${change.fields.join(', ')}</td>
      <td>${pair(change, (line) => `${line.room} / ${line.name}`)}</td>
      <td>${pair(change, (line) => `${line.quantity} ${rateUnitLabel(line.rate.unit)}`)}</td>
      <td>${pair(change, (line) => `${money(line.rate.amount)} / ${rateUnitLabel(line.rate.unit)}`)}</td>
      <td>${pair(change, (line) => money(line.amount))}</td><td>${h(signed(change.delta))}</td>
    </tr>`).join('')}</tbody></table></div>` : '<p>No BOQ item changes.</p>'}`;
}

export function renderReport(root, store, revisionId) {
  const revision = store.getRevision(revisionId);
  const { project } = revision;
  const revisions = store.listRevisions(project.id);
  const client = project.mode === 'client';
  const other = revisions.filter(({ id }) => id !== revision.id);
  const $ = (selector) => root.querySelector(selector);
  root.innerHTML = `<article class="report">
    ${store.connected ? `<div class="actions no-print">
      <label class="field">Follow-up phone (optional)<input type="tel" id="reply-phone" autocomplete="tel" maxlength="25"></label>
      <small>Requesting follow-up shares this revision, your account name, verified email and any phone entered with studio staff.${client ? ' We link or create your client record using the verified email.' : ''}</small>
    </div>` : ''}
    <div class="actions no-print">
      <button class="primary" id="print-estimate">Print / Save PDF</button>
      ${printHelp}
      ${link(projectPath(project.mode, project.id), 'Back to project', 'secondary')}
      ${!client && can(store.account(), 'business') ? link(`/designflow/quotations?source=${encodeURIComponent(revision.id)}`, 'Prepare quotation', 'secondary') : ''}
      ${client ? '<button class="secondary" id="consult">Request consultation</button>' : ''}
      <button class="secondary" id="request-quote">${client ? 'Request detailed quotation' : 'Request quotation review'}</button>
      ${!store.connected && client ? '<small>Requests share this saved version with demo staff in this browser. No email is sent.</small>' : ''}
      <p id="report-status" role="status"></p>
    </div>
    <div class="actions no-print report-view" aria-label="BOQ grouping">
      ${client ? '<button type="button" class="secondary" data-view="summary">My estimate</button>' : ''}
      ${Object.entries(views).map(([view, title]) => `<button type="button" class="secondary" data-view="${view}">${title}</button>`).join('')}
      <label>Viewing<select id="revision">${revisions.map(({ id, number }) =>
        `<option value="${h(id)}"${selected(id, revision.id)}>Revision ${number}</option>`).join('')}</select></label>
    </div>
    ${other.length ? `<details class="no-print comparison"><summary>Compare saved revisions</summary>
      <label>Compare this report against<select id="baseline">${other.map(({ id, number }) =>
        `<option value="${h(id)}"${selected(number, revision.number - 1)}>Revision ${number}</option>`).join('')}</select></label>
      <div id="comparison"></div></details>` : ''}
    <div id="document"></div>
  </article>`;
  $('#revision').onchange = (event) => { location.hash = reportPath(event.target.value); };
  if (other.length) {
    const compare = async () => {
      const id = $('#baseline').value;
      try {
        const before = await store.getRevision(id);
        if ($('#baseline').value === id) $('#comparison').innerHTML = comparisonMarkup(before, revision);
      } catch (error) { $('#comparison').textContent = error.message; }
    };
    $('#baseline').onchange = compare;
    $('.comparison').ontoggle = () => { if ($('.comparison').open) compare(); };
  }
  $('#print-estimate').onclick = () => window.print();
  async function submitRequest(button, purpose, topic) {
    button.disabled = true;
    try {
      const result = await store.recordEnquiry({
        ...(store.connected ? {contact:{phone:$('#reply-phone').value.trim()}} : {}),
        topic, purpose, message: `${project.name || 'Untitled project'} · revision ${revision.number}`, revisionId,
      });
      feedback($('#report-status'), result.duplicate ? 'This request is already recorded for this version.'
        : `${topic} request recorded for staff review.`);
    } catch (issue) { button.disabled = false; feedback($('#report-status'), issue.message, 'error'); }
  }
  $('#request-quote').onclick = (event) => submitRequest(event.currentTarget, 'quotation', 'Quotation review');
  if (client) $('#consult').onclick = (event) => submitRequest(event.currentTarget, 'consultation', 'Consultation');
  function show(view) {
    for (const button of root.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    $('#document').innerHTML = view === 'summary' ? clientReport(revision) : reportMarkup(revision, view);
  }
  for (const button of root.querySelectorAll('[data-view]')) button.onclick = () => show(button.dataset.view);
  show(client ? 'summary' : 'room');
}
