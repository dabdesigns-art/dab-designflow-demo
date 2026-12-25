import { filterList, feedback } from './interface.js';
import { isCompatibleRate, rateUnits } from '../../src/estimation/measurement.js';
import { catalogueIssue, validateRateUnit } from './catalogue.js';
import { measurementLabels } from './estimate-draft.js';
import { currencyFormatter, escapeHtml as h, selected } from './format.js';
import { rateUnitLabel } from './item-editor.js';
import { link } from './site-content.js';

const money = currencyFormatter();
const libraries = { items: 'Item library', materials: 'Material library', rates: 'Demo rate library', packages: 'Service packages' };
const select = (label, name, value, options) => `
  <label class="field"><span class="field-label">${label}</span><select name="${name}">
    ${options.map(([key, text]) => `<option value="${h(key)}"${selected(key, value)}>${h(text)}</option>`).join('')}
  </select></label>`;
const input = (label, name, value = '', mode = 'text') => `
  <label class="field"><span class="field-label">${label}</span><input name="${name}" value="${h(value)}" inputmode="${mode}" maxlength="150" required></label>`;

function fields(key, entry, data) {
  switch (key) {
    case 'packages':
      return `<fieldset class="stack"><legend>Included services</legend>${data.items.map((item) =>
        `<label><input type="checkbox" name="itemIds" value="${h(item.id)}"${entry.itemIds?.includes(item.id) ? ' checked' : ''}> ${h(item.name)}</label>`).join('')}
        <small>Each service keeps its own measurement and demo rate. Packages add no separate fee.</small></fieldset>`;
    case 'materials':
      return `<label class="field">Specification<textarea name="specification" required>${h(entry.specification)}</textarea></label>
        <label class="field">Finish<input name="finish" value="${h(entry.finish)}"></label>`;
    case 'rates':
      return input('Demo rate (₹)', 'amount', entry.amount, 'decimal')
        + select('Pricing unit', 'unit', entry.unit, [...new Set(Object.values(rateUnits).flat())].map((unit) => [unit, rateUnitLabel(unit)]));
    default:
      return input('Trade', 'trade', entry.trade)
        + `<label class="field">Remarks<textarea name="remarks">${h(entry.remarks)}</textarea></label>`
        + select('Measurement', 'kind', entry.kind, Object.entries(measurementLabels))
        + select('Material', 'materialId', entry.materialId, [['', 'None'], ...data.materials.map(({ id, name }) => [id, name])])
        + `<fieldset class="stack"><legend>Other client material choices</legend>${data.materials.map((material) =>
          `<label><input type="checkbox" name="materialOptions" value="${h(material.id)}"${entry.materialOptions?.includes(material.id) ? ' checked' : ''}> ${h(material.name)}</label>`).join('')}</fieldset>`
        + select('Default demo rate', 'rateId', entry.rateId, [['', 'Select a rate'], ...data.rates.map(({ id, name, unit }) => [id, `${name} / ${rateUnitLabel(unit)}`])]);
  }
}

export function renderLibrary(root, store, key, entryId, refresh) {
  if (!Object.hasOwn(libraries, key)) key = 'items';
  const data = store.getLibraries();
  const entry = data[key].find(({ id }) => id === entryId) ?? {};
  const path = `/designflow/libraries?library=${key}`;
  root.innerHTML = `<div class="page-lead"><h1>Libraries</h1><p>Reusable synthetic items, materials and demonstration rates. Changes apply when adding items to a project.</p></div>
    <nav class="actions" aria-label="Library categories">${Object.entries(libraries).map(([type, label]) =>
      `<a class="secondary" href="#/designflow/libraries?library=${type}" ${type === key ? 'aria-current="page"' : ''}>${label} (${data[type].length})</a>`).join('')}</nav>
    <p role="status" id="library-notice"></p>
    <section class="site-section project-grid library-grid">
      <div class="site-card stack"><h2>${libraries[key]}</h2><ul class="record-links">
        ${data[key].map((record) => `<li>${link(`${path}&entry=${encodeURIComponent(record.id)}`, h(record.name), record.id === entry.id ? 'selected-record' : 'text-link')}
          ${key === 'rates' ? `<small>${h(money(record.amount))} / ${h(rateUnitLabel(record.unit))}</small>` : ''}
          ${key === 'items' && catalogueIssue(data, record) ? `<div class="status-error">${h(catalogueIssue(data, record))}</div>` : ''}</li>`).join('')}
      </ul>${!data[key].length ? '<p class="empty-state">No entries yet. Add the first one here.</p>' : ''}<button type="button" id="new-entry" class="secondary">Add entry</button></div>
      <form class="site-card form-layout">
        <h2 tabindex="-1">${entry.id ? 'Edit entry' : 'New entry'}</h2>
        ${input('Name', 'name', entry.name)}${fields(key, entry, data)}
        <p role="status" class="status-error"></p>
        <div><button class="primary">Save library entry</button></div>
      </form>
    </section>`;
  filterList(root, '.record-links', 'Search this library');
  root.querySelector('#new-entry').onclick = () => {
    if (entry.id) location.hash = path + '&new=1';
    else root.querySelector('input[name=name]').focus();
  };
  const form = root.querySelector('form');
  const status = form.querySelector('[role="status"]');
  const save = form.querySelector('button');
  if (entry.id || new URLSearchParams(location.hash.split('?')[1]).has('new')) form.querySelector('h2').dataset.routeFocus = '';
  // An unmatched value must not fall back to the browser's first option on save.
  function retainUnknown(field, value) {
    const control = form.elements.namedItem(field);
    if (!entry.id || [...control.options].some((option) => option.value === value)) return;
    control.add(new Option(`Unsupported (${value || 'missing'}) — choose a replacement`, value ?? ''));
    control.value = value ?? '';
    status.textContent = 'Review the unsupported library value and choose a replacement before saving.';
  }
  if (key === 'rates') {
    retainUnknown('unit', entry.unit);
    const unit = form.elements.namedItem('unit');
    const amount = form.elements.namedItem('amount');
    unit.addEventListener('change', () => {
      amount.value = '';
      try {
        validateRateUnit(data, entry.id, unit.value);
        save.disabled = false;
        status.textContent = 'Enter the amount for the selected unit.';
      } catch (error) {
        save.disabled = true;
        status.textContent = error.message;
      }
    });
  }
  if (key === 'items') {
    retainUnknown('kind', entry.kind);
    const material = form.elements.namedItem('materialId');
    if (entry.materialId && !material.value) {
      material.add(new Option('Missing material — choose a replacement or None', entry.materialId));
      material.value = entry.materialId;
    }
    const kind = form.elements.namedItem('kind');
    const rate = form.elements.namedItem('rateId');
    function filterRates() {
      const current = rate.value;
      const options = data.rates.filter(({ unit }) => isCompatibleRate(kind.value, unit));
      rate.replaceChildren(new Option('Select a rate', ''),
        ...options.map(({ id, name, unit }) => new Option(`${name} / ${rateUnitLabel(unit)}`, id)));
      rate.value = options.some(({ id }) => id === current) ? current : '';
      const oldRate = data.rates.find(({ id }) => id === current);
      const previous = oldRate && !rate.value ? `Previous link — ${oldRate.name} / ${rateUnitLabel(oldRate.unit)}. ` : '';
      status.textContent = rate.value ? '' : previous + 'Choose a compatible rate before saving this item.';
    }
    kind.addEventListener('change', filterRates);
    rate.addEventListener('change', () => {
      status.textContent = rate.value ? '' : 'Choose a compatible rate before saving this item.';
    });
    filterRates();
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const values = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]));
      if (key === 'packages') values.itemIds = new FormData(form).getAll('itemIds');
      if (key === 'items') values.materialOptions = new FormData(form).getAll('materialOptions');
      await store.saveLibraryEntry(key, { ...values, id: entry.id });
      if (location.hash !== '#' + path) history.replaceState(null, '', '#' + path);
      await refresh();
      const notice = document.querySelector('#library-notice');
      feedback(notice, 'Library entry saved. Existing BOQ lines and revisions are unchanged.');
      notice.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      status.textContent = error.userMessage ?? error.message;
    }
  });
}
