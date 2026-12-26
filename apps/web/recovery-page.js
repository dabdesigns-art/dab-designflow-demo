import { feedback } from './interface.js';
import { displayTime, escapeHtml as h } from './format.js';
import { backupLimit } from './business-backup.js';
import { schemaVersion } from './persistence.js';
import { bindSource, downloadText, sourceFields } from './transfer-ui.js';

const labels = { projects: 'Projects', revisions: 'Estimate revisions', enquiries: 'Leads & enquiries',
  clients: 'Clients', quotes: 'Quotation versions', activity: 'Activity entries', templates: 'Templates',
  projectLibraries: 'Project libraries', audit: 'Audit entries', items: 'Items', materials: 'Materials',
  rates: 'Rates', packages: 'Packages' };

function summary(counts) {
  return `<dl class="backup-counts">${Object.entries(labels).map(([key, label]) =>
    `<div><dt>${label}</dt><dd>${counts[key]}</dd></div>`).join('')}</dl>`;
}

export function renderRecovery(root, store, refresh) {
  const active = store.activeCopy();
  let info, issue;
  try { info = store.recoveryInfo(); }
  catch (error) { issue = error.message; }
  root.innerHTML = `<div class="staff stack">
    <div class="staff-title"><h1>Business backup</h1><small>Demo administrator · Schema ${schemaVersion}</small></div>
    <p>Local browser data only. This unencrypted file includes all account projects, client contacts and staff history. Keep it private. Sessions and unclaimed guest drafts stay out of the file.</p>
    <nav class="actions" aria-label="Backup tasks">
      <button class="secondary" data-section="import-business">Restore from file</button>
      <button class="secondary" data-section="copies">View datasets</button>
      ${info ? '<button class="secondary" data-section="audit-log">Recent activity</button>' : ''}
    </nav>
    <div class="staff-columns">
      <section class="site-card stack">
        <h2>${active ? 'Recovery copy · ' + h(active.slice(0, 12)) : 'Original dataset'}</h2>
        ${info ? summary(info.counts) + `<div class="actions"><button class="primary" id="export-business">Download business backup</button>
          <button class="secondary" id="preview-local">Test restore from current data</button></div>`
          : `<p class="status-error">${h(issue)} Original storage is unchanged.</p>`}
        <p role="status" id="export-result"></p>
      </section>
      <section class="site-card stack"><h2>Local datasets</h2>
        <p>Switching affects only this tab. New independent sessions start with the original. All copies share browser storage limits.</p>
        <div class="stack" id="copies"></div><p class="status-error" role="alert" id="copy-error"></p>
      </section>
    </div>
    <section id="import-business" class="site-card stack"><h2>Restore a separate copy</h2>
      <p>Use a trusted file. The checksum detects changes to data and cannot verify the author. We check records and totals before saving. No merging or replacement.</p>
      ${sourceFields('Business JSON', '.json')}
      <div><button class="secondary" id="verify-business">Validate & preview</button></div>
      <div id="validated"></div>
    </section>
    ${info ? `<section class="site-card" id="audit-log"><h2>Recent audit history</h2>
      <small>Latest 50 recorded actions in this dataset. Earlier prototype actions may have no audit entries.</small>
      ${info.audit.map(e => `<div class="staff-event"><strong>${h(e.action)}</strong><small>${displayTime(e.at)} · ${h(e.actor)} · ${h(e.target)}</small></div>`).join('') || '<p>No actions recorded yet.</p>'}
    </section>` : ''}
  </div>`;
  const $ = selector => root.querySelector(selector);
  const copies = $('#copies');
  for (const control of root.querySelectorAll('[data-section]')) control.onclick = () => {
    const target = $('#' + control.dataset.section);
    target.tabIndex = -1;
    target.focus();
    target.scrollIntoView({ block: 'start' });
  };
  function list() {
    copies.innerHTML = active ? '<button class="secondary" data-token="">Return to original dataset</button>' : '';
    try {
      const rows = store.listCopies();
      copies.innerHTML += rows.map(row => `<div><small>${displayTime(row.date)} · ${h(row.token.slice(0, 12))}</small>
        ${row.damaged ? 'Unreadable copy' : row.token === active ? 'Currently open' :
          `<button class="secondary" data-token="${h(row.token)}">Open copy · ${row.projects} projects</button>`}</div>`).join('')
        || '<p>No recovery copies yet.</p>';
    } catch (error) { $('#copy-error').textContent = error.message; }
  }
  list();
  copies.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    try { store.openCopy(button.dataset.token); refresh(); }
    catch (error) { $('#copy-error').textContent = error.message; }
  };
  const panel = $('#import-business');
  const error = panel.querySelector('[role=alert]');
  const preview = $('#validated');
  let generation = 0;
  const reset = () => { generation++; preview.replaceChildren(); error.textContent = ''; };
  const source = bindSource(panel, reset, backupLimit);
  async function validate() {
    reset();
    const request = generation;
    preview.innerHTML = '<p role="status" data-state="loading">Checking the backup and saved totals…</p>';
    try {
      const result = await store.previewBusiness(source());
      if (request !== generation || !root.isConnected) return;
      preview.innerHTML = `<div class="stack"><h2>Validated · Business backup v1</h2>
        <small>${displayTime(result.createdAt)} · SHA-256 ${h(result.token)}</small>${summary(result.counts)}
        <label><input type="checkbox"> I trust this source and want a separate local copy.</label>
        <div><button class="primary" disabled>Restore as separate copy</button></div>
        <p role="status"></p></div>`;
      preview.scrollIntoView({ block: 'nearest' });
      const button = preview.querySelector('button');
      const confirm = preview.querySelector('input');
      confirm.onchange = () => { button.disabled = !confirm.checked; };
      button.onclick = async () => {
        if (!confirm.checked) return;
        confirm.disabled = button.disabled = true;
        try {
          await store.restoreBusiness(source(), result.token);
          list();
          if (request === generation) {
            preview.innerHTML = '<p role="status">Copy saved. Choose Open copy under Local datasets to inspect it. The active dataset has not changed.</p>';
            copies.scrollIntoView({ block: 'center' });
          }
        } catch (issue) {
          if (request !== generation) return;
          preview.querySelector('[role=status]').textContent = issue.message;
          confirm.disabled = button.disabled = false;
        }
      };
    } catch (issue) { if (request === generation) { preview.replaceChildren(); error.textContent = issue.message; } }
  }
  $('#verify-business').onclick = validate;
  for (const button of root.querySelectorAll('#export-business, #preview-local')) {
    button.onclick = async () => {
      const status = $('#export-result');
      const controls = root.querySelectorAll('#export-business, #preview-local');
      controls.forEach(control => { control.disabled = true; });
      feedback(status, 'Preparing the local backup…', 'loading');
      const start = generation;
      try {
        const json = await store.exportBusiness();
        if (!root.isConnected) return;
        if (button.id === 'export-business') {
          downloadText(json, `designflow-business-v1-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
          feedback(status, 'Download requested. Keep the file outside browser storage and verify it before relying on it.');
        } else {
          if (start !== generation) return feedback(status, 'The input changed. Your selection was kept.');
          feedback(status, 'Test started. Review the validation result below.');
          panel.querySelector('[type=file]').value = '';
          const input = panel.querySelector('textarea');
          input.value = json;
          input.dispatchEvent(new Event('input'));
          await validate();
        }
      } catch (issue) { feedback(status, issue.message, 'error'); }
      finally { controls.forEach(control => { control.disabled = false; }); }
    };
  }
}
