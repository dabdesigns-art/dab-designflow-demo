import { appendPreview, blankCSV, columns, exportCSV, previewTable, readTable } from './boq-csv.js';
import { createSampleProject } from './estimate-draft.js';
import { counted, currencyFormatter, escapeHtml as h, selected } from './format.js';
import { validateBackup } from './portable.js';
import { quantityTrace, rateUnitLabel } from './item-editor.js';

export function downloadText(text, filename) {
  const type = filename.endsWith('.csv') ? 'text/csv' : 'application/json';
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const issueText = (issue) => issue.cause?.userMessage ?? issue.userMessage ?? issue.message;
export const sourceFields = (label, accept) => `<label class="field">${label}<input type="file" accept="${accept}"></label>
  <label class="field">Or paste ${label}<textarea rows="4" spellcheck="false"></textarea></label>
  <p role="alert" class="status-error"></p>`;

export function bindSource(root, invalidate, limit = 5000000) {
  const file = root.querySelector('[type=file]');
  const text = root.querySelector('textarea');
  const status = root.querySelector('[role=alert]');
  text.parentElement.insertAdjacentHTML('afterend', '<p role="status" data-source-state></p>');
  const progress = root.querySelector('[data-source-state]');
  let version = 0;
  function reset() {
    version++;
    progress.textContent = '';
    status.textContent = '';
    invalidate();
  }
  text.oninput = () => { file.value = ''; reset(); };
  file.onchange = async () => {
    reset();
    const request = version;
    text.value = '';
    const input = file.files[0];
    if (!input) return;
    try {
      if (!input.name.toLowerCase().endsWith(file.accept)) throw new Error(`Choose a ${file.accept} file. Native Excel workbooks are unsupported.`);
      if (input.size > limit) throw new Error(`Choose a file up to ${limit / 1000000} MB.`);
      progress.textContent = 'Reading file…';
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer());
      if (version === request) {
        reset();
        text.value = content;
        progress.textContent = 'File loaded. Review the contents before continuing.';
      }
    } catch (issue) {
      if (version === request) { progress.textContent = ''; status.textContent = issueText(issue); }
    }
  };
  return () => text.value;
}

function exampleCSV() {
  const sample = createSampleProject();
  const room = sample.spaces[0];
  room.name = 'Demo studio';
  room.items.forEach((item, i) => { item.trade = ['Flooring', 'Carpentry', 'Electrical'][i]; });
  room.items[1].additionalMeasurements = [{ kind: 'linear', length: { unit: 'm', value: '0.3048' } }];
  room.items.push({ id: 'ls', label: 'Setup', trade: 'Preliminaries', measurement: { kind: 'lumpSum' },
    rate: { unit: 'lot', amount: '500' } });
  return exportCSV(sample);
}

function previewRows(container, rows, onSelection) {
  const money = currencyFormatter();
  const pageSize = 50;
  const pages = Math.ceil(rows.length / pageSize);
  let page = 0;
  container.innerHTML = `<div class="actions" ${pages === 1 ? 'hidden' : ''}>
    <button class="secondary">Previous rows</button><span></span><button class="secondary">Next rows</button></div>
    <div class="table-scroll preview-rows"><table><thead><tr><th>Row</th><th>Room / trade</th><th>Description / details</th><th>Quantity</th><th>Demo rate</th><th>Amount</th><th>Check</th></tr></thead>
    <tbody></tbody></table></div>`;
  const [prev, next] = container.querySelectorAll('button');
  function show() {
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    container.querySelector('span').textContent = `Page ${page + 1} of ${pages}`;
    container.querySelector('.preview-rows').scrollTop = 0;
    container.querySelector('tbody').innerHTML = rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
      const item = row.item;
      const details = item ? [item.material, item.finish, item.specification, item.remarks, quantityTrace(item, row.line)] : [];
      return `<tr><td>${row.number}</td><td>${h(row.room)}<br>${h(item?.trade)}</td>
        <td>${h(row.description)}<br><small>${details.filter(Boolean).map(h).join(' · ')}</small></td>
        <td>${row.line ? h(row.line.quantity + ' ' + rateUnitLabel(row.line.rate.unit)) : '—'}</td>
        <td>${h(money(row.line?.rate.amount))}</td><td>${h(money(row.line?.amount))}</td>
        <td class="${row.error ? 'status-error' : ''}">${row.duplicate
          ? `<label><input type="checkbox" aria-label="Include repeat on row ${row.number}" data-repeat="${row.number}" ${row.include ? 'checked' : ''}> Include repeat</label>`
          : h(row.error ?? 'Ready')}</td></tr>`;
    }).join('');
  }
  prev.onclick = () => { page--; show(); };
  next.onclick = () => { page++; show(); };
  container.onchange = event => {
    const row = rows.find(r => r.number === Number(event.target.dataset.repeat));
    if (row?.duplicate) { row.include = event.target.checked; onSelection(); }
  };
  show();
  return show;
}

export function openImport(dialog, project, commit) {
  dialog.innerHTML = `<div class="actions"><h2 id="import-title">Append BOQ items</h2><button class="secondary" id="cancel-import">Cancel</button></div>
    <p>Use UTF-8 CSV or paste Excel cells including headers. Native .xlsx files are unsupported. Use synthetic data and demo rates only.</p>
    <div class="actions"><button class="secondary" id="blank">Blank CSV</button><button class="secondary" id="example">Example CSV</button></div>
    <small>Map Room, Description, Unit and Rate. For SFT or RFT include dimensions and units (ft-in with separate inches, ft, in, m, cm or mm). For NOS enter Count or Quantity. LS covers one lot. Leave calculated Quantity and Amount blank to derive them.</small>
    ${sourceFields('CSV or Excel rows', '.csv')}
    <button class="secondary" id="map">Map and preview</button>
    <div id="mapping" class="dashboard-grid"></div><div id="preview" class="stack"></div>`;
  const $ = (selector) => dialog.querySelector(selector);
  const status = $('[role=alert]');
  const preview = $('#preview');
  const mapping = $('#mapping');
  const source = bindSource(dialog, () => { mapping.replaceChildren(); preview.replaceChildren(); });
  $('#blank').onclick = () => downloadText(blankCSV(), 'boq-template.csv');
  $('#example').onclick = () => downloadText(exampleCSV(), 'boq-demo.csv');
  $('#cancel-import').onclick = () => dialog.close();
  function validate(table) {
    status.textContent = '';
    preview.replaceChildren();
    try {
      const rows = previewTable(table, project);
      const errors = rows.filter((row) => row.error);
      const duplicates = rows.filter((row) => row.duplicate).length;
      const count = rows.length - duplicates - errors.length;
      preview.innerHTML = `<strong>${rows.length} rows · ${errors.length} invalid · ${duplicates} possible duplicates</strong>
        ${errors.length ? `<p class="status-error">Fix all errors and preview again. Row ${errors[0].number} — ${h(errors[0].error)}</p>` : ''}
        <div id="preview-table" class="stack"></div>
        ${duplicates ? '<label><input type="checkbox" id="include-all"> Include all possible duplicates as new items</label>' : ''}
        <button class="primary">Append items</button><p class="status-error" role="status"></p>`;
      const redraw = previewRows($('#preview-table'), rows, update);
      const include = $('#include-all');
      const button = preview.querySelector('.primary');
      function update() {
        const selected = rows.filter(row => row.include).length;
        if (include) {
          include.checked = selected === duplicates;
          include.indeterminate = selected > 0 && selected < duplicates;
        }
        const size = count + selected;
        button.textContent = `Append ${counted(size, 'item')}` + (duplicates ? ` · Skip ${counted(duplicates - selected, 'repeat')}` : '');
        button.disabled = errors.length > 0 || !size;
      }
      if (include) include.onchange = () => {
        for (const row of rows) if (row.duplicate) row.include = include.checked;
        redraw();
        update();
      };
      update();
      button.onclick = () => {
        const selected = rows.filter(row => row.include).length;
        if (duplicates && !window.confirm(`Include ${selected} possible repeats and skip ${duplicates - selected}? Review the measurements before continuing.`)) return;
        try {
          commit(appendPreview(project, rows));
          dialog.close();
        } catch (issue) { preview.querySelector('[role=status]').textContent = issueText(issue); }
      };
    } catch (issue) { status.textContent = issueText(issue); }
  }
  $('#map').onclick = () => {
    try {
      const table = readTable(source());
      mapping.innerHTML = columns.map((key) => `<label class="field">${key}<select name="${key}"><option value="-1">Unmapped</option>
        ${table.headers.map((header, i) => `<option value="${i}"${selected(table.mapping[key], i)}>${i + 1} · ${h(header)}</option>`).join('')}</select></label>`).join('');
      mapping.onchange = (event) => {
        table.mapping[event.target.name] = Number(event.target.value);
        validate(table);
      };
      validate(table);
      (status.textContent ? status : preview).scrollIntoView({ block: 'nearest' });
    } catch (issue) { status.textContent = issueText(issue); }
  };
  dialog.showModal();
}

export function mountRestore(root, store, open) {
  root.innerHTML = `<details class="site-card"><summary>Restore project backup</summary><div class="stack">
    <p>Creates a separate project with its own library snapshot. Existing projects and shared libraries stay unchanged.</p>
    ${sourceFields('JSON backup', '.json')}
    <button class="secondary" id="validate-backup">Validate backup</button>
    <div id="restore-preview"></div></div></details>`;
  const preview = root.querySelector('#restore-preview');
  const status = root.querySelector('[role=alert]');
  const source = bindSource(root, () => preview.replaceChildren());
  root.querySelector('#validate-backup').onclick = () => {
    status.textContent = '';
    preview.replaceChildren();
    try {
      if (source().length > 5000000) throw new Error('Choose a backup up to 5 MB.');
      const data = validateBackup(JSON.parse(source()));
      const project = data.project;
      preview.innerHTML = `<div class="stack"><p>Version 1 · ${h(project.name)} · ${counted(project.spaces.length, 'room')} · ${counted(project.spaces.reduce((n, room) => n + room.items.length, 0), 'item')} · ${counted(data.revisions.length, 'revision')}</p>
        <label class="field">Restored project name<input maxlength="100" value="${h(project.name.slice(0, 88))} (restored)"></label>
        <button class="primary">Restore as new project</button></div>`;
      preview.querySelector('button').onclick = () => {
        try { open(store.restore(data, preview.querySelector('input').value)); }
        catch (issue) { status.textContent = issueText(issue); }
      };
    } catch (issue) {
      status.textContent = issue instanceof SyntaxError ? 'Choose a valid DesignFlow JSON backup.' : issueText(issue);
    }
  };
}
