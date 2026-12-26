import { evaluateRow, subtotalRows } from '../../src/estimation/estimate.js';
import { rateUnits } from '../../src/estimation/measurement.js';
import { catalogueIssue, createCatalogueItem } from './catalogue.js';
import { createItem, defaultMeasurementSystem, measurementSystems } from './estimate-draft.js';
import { counted, currencyFormatter, escapeHtml as h, selected } from './format.js';
import { measurementText, rateUnitLabel } from './item-editor.js';
import { editRows, filterRows, groupRows, projectRows, rowKey, tradeName } from './boq.js';
import { editItem } from './boq-dialog.js';
import { sheetHistory } from './sheet-history.js';
import { openImport, downloadText } from './transfer-ui.js';
import { exportCSV } from './boq-csv.js';
import { changeDimension, dimensionsFor, entryField, hasDimension, reuseItem } from './boq-entry.js';

const option = (id, name, current) => `<option value="${h(id)}"${selected(current, id)}>${h(name)}</option>`;
const rooms = (project, current) => project.spaces.map(({ id, name }) => option(id, name, current)).join('');
const headings = ['No.', 'Room', 'Trade', 'Description', 'Specification', 'Measurement', 'Qty', 'Unit', 'Demo rate', 'Amount', 'Remarks', 'Actions'];

export function rowMarkup({ item, room, number, index }, project, ordered) {
  const { measurement, rate } = item;
  const extra = item.additionalMeasurements?.length;
  const units = rateUnits[measurement.kind];
  const label = (field, name) => `data-field="${field}" aria-label="${h(name)} ${number}"`;
  const input = (field, name, value, mode = 'text') =>
    `<input ${label(field, name)} inputmode="${mode}" value="${h(value)}" aria-describedby="line-error-${number}">`;
  const dimensions = dimensionsFor(item).map(([key, name]) => {
    const d = measurement[key];
    const component = (property, unit, mode) =>
      `<span>${input(key + '.' + property, name + ' (' + unit + ')', d[property], mode)}<small>${h(unit)}</small></span>`;
    return `<div class="quick-size"><b aria-hidden="true">${name[0]}</b>${d.unit === 'ft-in'
      ? component('feet','ft','numeric') + component('inches','in','decimal')
      : component('value', key === 'area' ? rateUnitLabel(d.unit) : d.unit,'decimal')}</div>`;
  }).join('');
  const text = (field, name) => `<textarea rows="2" ${label(field, name)}>${h(item[field])}</textarea>`;
  const button = (action, name, title, disabled = false) =>
    `<button class="secondary" data-act="${action}" aria-label="${name} ${number}" title="${name}"${disabled ? ' disabled' : ''}>${title}</button>`;
  const cells = [
    `<label><input type="checkbox" aria-label="Select item ${number}"> ${number}</label>`,
    `<select ${label('room', 'Room')}>${rooms(project, room.id)}</select>`,
    input('trade', 'Trade', item.trade),
    `${text('label', 'Description')}<small class="row-context">${h([room.name,item.trade].filter(Boolean).join(' · '))}</small>
      <div class="item-error" id="line-error-${number}" aria-live="polite"></div>`,
    `${text('specification', 'Specification')}<small>${h([item.material, item.finish].filter(Boolean).join(' · '))}</small>`,
    dimensions || (extra || item.useRoomSize
      ? button('edit', 'Edit measurements', h(extra ? `${extra + 1} entries` : measurementText(measurement)))
      : `<small>${measurement.kind === 'count' ? 'Count' : 'Lump sum'}</small>`),
    entryField(item) === 'count' ? input('count', 'Quantity', measurement.count, 'numeric') : '<output class="qty"></output>',
    `<select ${label('unit', 'Unit')}>${units.includes(rate?.unit) ? '' : `<option selected disabled>Check ${h(rate?.unit ?? 'unit')}</option>`}
      ${units.map((u) => option(u, rateUnitLabel(u), rate?.unit)).join('')}</select>`,
    input('rate', 'Demo rate', rate?.amount, 'decimal'),
    '<output class="amount"></output>', text('remarks', 'Remarks'),
    `<div class="line-actions">${button('edit', 'Edit item', 'Edit')}${button('duplicate', 'Duplicate item', 'Copy')}</div>
     <div class="line-actions">${button('up', 'Move up', '↑', !ordered || !index)}${button('down', 'Move down', '↓', !ordered || index === room.items.length - 1)}
     ${button('delete', 'Delete item', 'Delete')}</div>`,
  ];
  return `<tr data-row="${number}">${cells.map((value, i) => `<td data-title="${headings[i]}">${value}</td>`).join('')}</tr>`;
}

export function mountSheet(container, { project, getLibraries, persist, onChange }) {
  const history = sheetHistory(project, persist);
  const money = currencyFormatter(project.currency);
  const libraries = getLibraries();
  const $ = (selector) => container.querySelector(selector);
  const warnings = libraries.items.map((entry) => catalogueIssue(libraries, entry)).filter(Boolean);
  container.innerHTML = `<section class="boq stack">
    <div class="sheet-overview"><div class="sheet-total actions"><span id="visible"></span><strong id="grand"></strong></div>
      <details><summary>Keyboard shortcuts</summary>
        <p>Tab / Shift+Tab across · Enter / Shift+Enter down or up · Ctrl+Enter copy row · Alt+↑ / ↓ reorder · Ctrl+Z / Ctrl+Shift+Z undo or redo in this sheet session.</p>
        <p>Enter length (L) and width (W) directly. Edit opens all fields, measurement units and additional entries.
        Copy repeats a whole row. Reuse from this BOQ starts a fresh measurement with the selected specification and price.</p>
      </details></div>
    <div class="toolbar sheet-entry">
      <label class="field">Item library<select id="source"><option value="">Custom item</option>
        ${libraries.items.map((entry) => option(entry.id, entry.name)).join('')}
        <optgroup label="Reuse from this BOQ"></optgroup></select></label>
      <label class="field">New dimensions<select id="system">${Object.entries(measurementSystems).map(([id, system]) =>
        option(id, id === 'imperial' ? 'Feet & inches' : system.label, project.measurementSystem ?? defaultMeasurementSystem)).join('')}</select></label>
      <button id="add-line" class="primary">+ Add item</button>
      <button id="undo" class="secondary" title="Ctrl+Z">Undo</button>
      <button id="redo" class="secondary" title="Ctrl+Shift+Z">Redo</button>
      <button id="import-csv" class="secondary">Import / paste</button>
      <button id="export-csv" class="secondary">Export CSV</button>
      <button id="filter-toggle" class="secondary" aria-expanded="false" aria-controls="sheet-filters">Filters</button>
      <span class="muted">Demonstration rates only · ${h(project.currency)}</span>
    </div>
    ${warnings.length ? `<p class="status-error">${h(warnings.join(' '))}</p>` : ''}
    <div class="toolbar sheet-filters" id="sheet-filters">
      <input aria-label="Search BOQ" id="search" type="search" placeholder="Search BOQ">
      <select aria-label="Filter room" id="room-filter"><option value="">All rooms</option>${rooms(project)}</select>
      <select aria-label="Filter trade" id="trade-filter"></select>
      <select aria-label="Group items" id="group"><option value="">Sheet order</option><option value="room">By room</option><option value="trade">By trade</option></select>
      <button class="secondary" id="reset-view">Reset view</button>
      <button class="secondary" id="bulk-toggle" aria-expanded="false" aria-controls="bulk-tools">Bulk edit</button>
      <label class="column-switch"><input type="checkbox" id="all-columns"> All columns</label>
    </div>
    <div class="toolbar" id="bulk-tools" hidden>
      <label><input id="all" type="checkbox"> All visible</label>
      <select id="action" aria-label="Bulk action"><option value="trade">Set trade</option><option value="room">Move to room</option>
        <option value="rate">Set demo rate</option><option value="delete">Delete items</option></select>
      <span id="bulk-entry"></span><button id="apply" class="secondary">Apply to selected</button>
    </div>
    <small>Edit opens all fields and units. Changing pricing units clears the rate.</small>
    <p class="status-error" role="alert" id="sheet-error"></p>
    <div id="pager" class="actions" hidden><button class="secondary" id="prev">Previous</button>
      <span id="page-count"></span><button class="secondary" id="next">Next</button></div>
    <div class="sheet-scroll" tabindex="0" role="region" aria-label="Scrollable BOQ editor"><table aria-label="Bill of quantities"><thead><tr>${headings.map((name) => `<th>${name}</th>`).join('')}</tr></thead></table></div>
    <div id="end-total" class="report-total" aria-hidden="true"></div>
    <dialog class="panel stack" aria-label="BOQ item details"></dialog>
    <dialog class="panel stack transfer" id="import-dialog" aria-label="Append BOQ items"></dialog>
  </section>`;
  const table = $('table');
  const chosen = new Set();
  let rows, visible, groups, pageRows, orderedRows;
  let page = 0;
  const pageSize = 50;
  const results = new WeakMap();
  const filter = () => ({ room: $('#room-filter').value, trade: $('#trade-filter').value, search: $('#search').value });
  const error = (issue) => { $('#sheet-error').textContent = issue?.userMessage ?? issue?.message ?? ''; };
  function totals() {
    for (const [name, members] of groups) {
      const member = members.find((row) => row.node);
      if (member) member.node.parentNode.querySelector('.subtotal').textContent = `${name} · ${money(subtotalRows(members))}`;
    }
    $('#visible').textContent = `${visible.length} of ${counted(rows.length, 'item')} · Visible subtotal ${money(subtotalRows(visible))}`;
    $('#grand').textContent = `Grand total ${money(subtotalRows(rows))}`;
    if (rows.some((row) => row.error)) $('#grand').textContent += ' · Check incomplete items';
    $('#end-total').textContent = $('#grand').textContent;
  }
  function refresh(row, changed = false) {
    const result = (!changed && results.get(row.item)) || evaluateRow(row.item, row.room.id);
    results.set(row.item, result);
    row.amount = result.amount;
    row.error = row.item.label?.trim() ? result.error : 'Enter an item name.';
    if (!row.node) return;
    const qty = row.node.querySelector('.qty');
    if (qty) qty.textContent = result.line?.quantity ?? '—';
    row.node.querySelector('.amount').textContent = money(result.line?.amount);
    row.node.querySelector('.item-error').textContent = row.error ?? '';
  }
  function bulkTools(open) {
    $('#bulk-tools').hidden = !open;
    $('#bulk-toggle').setAttribute('aria-expanded', String(open));
  }
  $('#bulk-toggle').onclick = () => bulkTools($('#bulk-tools').hidden);
  $('#filter-toggle').onclick = event => {
    const open = $('#sheet-filters').classList.toggle('expanded');
    event.currentTarget.setAttribute('aria-expanded', String(open));
  };
  function selection() {
    if (chosen.size) bulkTools(true);
    $('#apply').disabled = !chosen.size;
    $('#apply').textContent = `Apply to selected (${chosen.size})`;
    $('#all').checked = pageRows.length > 0 && chosen.size === pageRows.length;
    $('#all').indeterminate = chosen.size > 0 && chosen.size < pageRows.length;
    for (const row of pageRows) row.node.querySelector('input[type=checkbox]').checked = chosen.has(row.key);
  }
  function refreshTrades() {
    const trade = $('#trade-filter').value;
    $('#trade-filter').innerHTML = option('', 'All trades') + [...new Set(rows.map(({ item }) => tradeName(item)))].sort()
      .map((name) => option(name, name, trade)).join('');
  }
  function refreshSources() {
    const current = $('#source').value;
    const group = $('#source optgroup');
    const candidates = rows.filter(row => row.item.label?.trim());
    group.hidden = !candidates.length;
    group.replaceChildren(...candidates.map(({number,item,room,key}) =>
      new Option(`${number}. ${room.name} · ${item.label}`, key)));
    if (current) $('#source').value = [...$('#source').options].some(o => o.value === current) ? current : '';
  }
  function render(focusKey, field = 'label') {
    error();
    syncHistory();
    chosen.clear();
    rows = projectRows(project);
    refreshSources();
    const roomFilter = $('#room-filter');
    roomFilter.innerHTML = option('', 'All rooms') + rooms(project, roomFilter.value);
    if ($('#action').value === 'room') $('#action').onchange();
    refreshTrades();
    const filters = filter();
    visible = filterRows(rows, filters);
    $('#filter-toggle').textContent = Object.values(filters).some(Boolean) || $('#group').value ? 'Filters •' : 'Filters';
    groups = groupRows(visible, $('#group').value);
    orderedRows = [...groups.values()].flat();
    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    const focusIndex = orderedRows.findIndex((row) => row.key === focusKey);
    page = focusIndex >= 0 ? Math.floor(focusIndex / pageSize) : Math.min(page, pages - 1);
    pageRows = orderedRows.slice(page * pageSize, (page + 1) * pageSize);
    $('#pager').hidden = pages === 1;
    $('#prev').disabled = page === 0;
    $('#next').disabled = page + 1 === pages;
    $('#page-count').textContent = `Page ${page + 1} of ${pages} · Selection applies to this page. Totals include all matching rows.`;
    const ordered = !filters.trade && !filters.search && $('#group').value !== 'trade';
    for (const body of [...table.tBodies]) body.remove();
    for (const members of groupRows(pageRows, $('#group').value).values()) {
      const body = table.createTBody();
      body.innerHTML = `<tr class="group-row"><th colspan="${headings.length}" class="subtotal"></th></tr>`
        + members.map((row) => rowMarkup(row, project, ordered)).join('');
      members.forEach((row, i) => { row.node = body.rows[i + 1]; });
    }
    if (!visible.length) table.createTBody().innerHTML = `<tr class="group-row"><td colspan="${headings.length}">${rows.length ? 'No matching items. Reset view to see all.' : 'Add a custom or library item to begin.'}</td></tr>`;
    for (const row of rows) refresh(row);
    totals();
    selection();
    const target = pageRows.find(({ key }) => key === focusKey)?.node;
    if (target) focusCell(target.querySelector(`[data-field="${field}"]`) ?? target.querySelector('[data-field=label]'));
  }
  function reset() {
    page = 0;
    for (const id of ['search', 'room-filter', 'trade-filter', 'group']) $('#' + id).value = '';
  }
  function commit(spaces, focusKey, clear = false, field) {
    history.commit(spaces);
    if (clear) reset();
    render(focusKey,field);
  }
  function syncHistory() {
    $('#undo').disabled = !history.canUndo;
    $('#redo').disabled = !history.canRedo;
  }
  function travel(action, control) {
    if ($('#' + action).disabled) return;
    const row = control && targetRow({ target: control });
    try {
      history[action]();
      reset();
      render(row?.key, control?.dataset.field);
      if (!container.contains(document.activeElement)) $(action === 'undo' ? '#redo' : '#undo').focus();
    } catch (issue) { error(issue); }
  }
  $('#undo').onclick = () => travel('undo');
  $('#redo').onclick = () => travel('redo');
  container.onkeydown = (event) => {
    if (!container.querySelector('.boq') || container.querySelector('dialog[open]') || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (!['z', 'y'].includes(key) || (!table.contains(event.target) && event.target.matches('input,textarea'))) return;
    event.preventDefault();
    travel(key === 'y' || event.shiftKey ? 'redo' : 'undo', event.target);
  };
  $('#prev').onclick = () => { page--; render(); $('.sheet-scroll').scrollTop = 0; };
  $('#next').onclick = () => { page++; render(); $('.sheet-scroll').scrollTop = 0; };
  $('#import-csv').onclick = () => openImport($('#import-dialog'), project, (spaces) => commit(spaces, null, true));
  $('#export-csv').onclick = () => {
    try { downloadText(exportCSV(project), 'designflow-boq.csv'); }
    catch (issue) { error(issue); }
  };
  function open(row) {
    const source = $('#source').value;
    const system = $('#system').value;
    const reuse = rows.find(candidate => candidate.key === source);
    const item = row?.item ?? (reuse ? reuseItem(reuse.item,crypto.randomUUID(),system) : source
      ? createCatalogueItem(getLibraries(), source, crypto.randomUUID(), system)
      : createItem(crypto.randomUUID(), '', system));
    editItem($('dialog'), project, item, row?.room.id ?? (filter().room || project.spaces[0].id), getLibraries(), (draft, id) => {
      const spaces = structuredClone(project.spaces);
      const room = spaces.find((space) => space.id === id);
      if (row) spaces.find((space) => space.id === row.room.id).items[row.index] = draft;
      else room.items.push(draft);
      const next = row && id !== row.room.id ? editRows({ spaces }, new Set([row.key]), 'room', id) : spaces;
      commit(next, rowKey(room, draft), true);
    });
  }
  function single(row, action, value) {
    if (action === 'edit') return open(row);
    if (action === 'delete' && !window.confirm(`Delete item ${row.number} “${row.item.label}” from this draft?`)) return;
    const spaces = editRows(project, new Set([row.key]), action, value);
    const copy = action === 'duplicate' && spaces.find(room => room.id === row.room.id).items[row.index + 1];
    commit(spaces, copy ? rowKey(row.room,copy) : row.key, false, copy ? entryField(copy) : undefined);
  }
  $('#add-line').onclick = () => {
    try { open(); } catch (issue) { error(new Error(`Check the item in Libraries. ${issue.userMessage ?? issue.message}`)); }
  };
  $('#system').onchange = (event) => { project.measurementSystem = event.target.value; onChange(); };
  $('#search').oninput = () => { page = 0; render(); };
  for (const id of ['room-filter', 'trade-filter', 'group']) $('#' + id).onchange = () => { page = 0; render(); };
  $('#reset-view').onclick = () => { reset(); render(); };
  $('#all').onchange = (event) => {
    for (const row of pageRows) event.target.checked ? chosen.add(row.key) : chosen.delete(row.key);
    selection();
  };
  $('#action').onchange = () => {
    const action = $('#action').value;
    $('#bulk-entry').innerHTML = action === 'delete' ? '' : action === 'room'
      ? `<select aria-label="Destination room">${rooms(project)}</select>`
      : `<input aria-label="Bulk value" placeholder="${action === 'trade' ? 'New trade' : 'Rate · same unit only'}">`;
  };
  $('#action').onchange();
  $('#apply').onclick = () => {
    const action = $('#action').value;
    const value = $('#bulk-entry').firstElementChild?.value;
    const unit = visible.find((row) => chosen.has(row.key))?.item.rate?.unit;
    try {
      const spaces = editRows(project, chosen, action, action === 'rate' ? { amount: value, unit } : value);
      const detail = action === 'room' ? $('#bulk-entry select').selectedOptions[0].text : action === 'rate' ? `${value} / ${rateUnitLabel(unit)}` : value;
      if (window.confirm(`${$('#action').selectedOptions[0].text}${detail ? ' · ' + detail : ''} for ${chosen.size} selected item(s)? This updates the draft only.`)) commit(spaces);
    } catch (issue) { error(issue); }
  };
  const targetRow = (event) => rows[Number(event.target.closest('tr')?.dataset.row) - 1];
  table.onclick = (event) => {
    const row = targetRow(event);
    if (!row) return;
    if (event.target.type === 'checkbox') {
      event.target.checked ? chosen.add(row.key) : chosen.delete(row.key);
      selection();
    }
    if (event.target.dataset.act) {
      try { single(row, event.target.dataset.act); } catch (issue) { error(issue); }
    }
  };
  table.onfocusout = () => history.end();
  function focusCell(control) {
    control.focus();
    control.select?.();
  }
  // Keep the native Tab order (including buttons). Entering a numeric input
  // from the keyboard selects its contents so the next digit replaces them.
  let tabbing = false;
  table.onfocusin = ({target}) => {
    if (tabbing && target.inputMode && target.inputMode !== 'text') target.select?.();
    tabbing = false;
  };
  table.onpointerdown = () => { tabbing = false; };
  table.oninput = (event) => {
    const { value, dataset: { field } } = event.target;
    if (!field || event.target.tagName === 'SELECT') return;
    history.begin(event.target);
    syncHistory();
    const row = targetRow(event);
    if (field === 'rate') (row.item.rate ??= { unit: '' }).amount = value;
    else if (field === 'count') row.item.measurement.count = value;
    else if (field.includes('.')) changeDimension(row.item,field,value);
    else row.item[field] = value;
    onChange();
    refresh(row, true);
    totals();
  };
  table.onchange = (event) => {
    const row = targetRow(event);
    const field = event.target.dataset.field;
    if (field === 'label') refreshSources();
    if (field === 'trade') row.node.querySelector('.row-context').textContent = [row.room.name,row.item.trade].filter(Boolean).join(' · ');
    if (field === 'room') {
      try { single(row, 'room', event.target.value); }
      catch (issue) { event.target.value = row.room.id; error(issue); }
    } else if (field === 'unit') {
      if (String(row.item.rate?.amount ?? '').trim() && !window.confirm('Change pricing unit and clear the current rate?')) {
        event.target.value = row.item.rate.unit;
        return;
      }
      history.begin(event.target);
      history.end();
      row.item.rate = { amount: '', unit: event.target.value };
      results.delete(row.item);
      onChange();
      render(row.key, 'rate');
    } else if (field === 'trade' || (field && filter().search)) {
      const filters = filter();
      refreshTrades();
      const regroup = field === 'trade' && $('#group').value === 'trade';
      if (!regroup && filterRows([row], filters).length) return;
      // Let the native focus transfer finish before rebuilding a changed view.
      requestAnimationFrame(() => {
        if (!row.node.isConnected) return;
        const active = document.activeElement;
        const next = targetRow({ target: active });
        render(next?.key, active.dataset.field);
      });
    }
  };
  table.onkeydown = (event) => {
    const row = targetRow(event);
    if (!row || event.isComposing) return;
    tabbing = event.key === 'Tab';
    const field = event.target.dataset.field;
    if (event.altKey && event.target.tagName !== 'SELECT' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const action = event.key === 'ArrowUp' ? 'up' : 'down';
      const button = row.node.querySelector(`[data-act="${action}"]`);
      if (!button.disabled) button.click();
    } else if (event.key === 'Enter' && field && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!event.repeat) {
        try { single(row, 'duplicate'); } catch (issue) { error(issue); }
      }
    } else if (event.key === 'Enter' && field && event.target.tagName !== 'SELECT' && !event.altKey) {
      event.preventDefault();
      const step = event.shiftKey ? -1 : 1;
      for (let index = orderedRows.indexOf(row) + step; orderedRows[index]; index += step) {
        const next = orderedRows[index];
        if (field === 'count' && entryField(next.item) !== field) continue;
        if (field.includes('.') && !hasDimension(next.item,field)) continue;
        if (!next.node) render(next.key,field);
        else focusCell(next.node.querySelector(`[data-field="${field}"]`));
        break;
      }
    }
  };
  render();
  return { showIssue(roomId, itemId) { reset(); render(rowKey({ id: roomId }, { id: itemId })); } };
}
