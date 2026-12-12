import { parseDecimal } from '../../src/estimation/decimal.js';
import { rateUnits } from '../../src/estimation/measurement.js';
import { measurementLabels } from './estimate-draft.js';
import { escapeHtml as h, selected } from './format.js';
import { rateUnitLabel } from './item-editor.js';
import { link } from './site-content.js';

const libraries = { items: 'Item library', materials: 'Material library', rates: 'Demo rate library' };
const select = (label, name, value, options) => `
  <label class="field"><span class="field-label">${label}</span><select name="${name}">
    ${options.map(([key, text]) => `<option value="${h(key)}"${selected(key, value)}>${h(text)}</option>`).join('')}
  </select></label>`;
const input = (label, name, value = '', mode = 'text') => `
  <label class="field"><span class="field-label">${label}</span><input name="${name}" value="${h(value)}" inputmode="${mode}" maxlength="150" required></label>`;

function fields(key, entry, data) {
  switch (key) {
    case 'materials':
      return input('Specification', 'specification', entry.specification);
    case 'rates':
      return input('Demo rate (₹)', 'amount', entry.amount, 'decimal')
        + select('Pricing unit', 'unit', entry.unit, [...new Set(Object.values(rateUnits).flat())].map((unit) => [unit, rateUnitLabel(unit)]));
    default:
      return input('Trade', 'trade', entry.trade)
        + select('Measurement', 'kind', entry.kind, Object.entries(measurementLabels))
        + select('Material', 'materialId', entry.materialId, [['', 'None'], ...data.materials.map(({ id, name }) => [id, name])])
        + select('Default demo rate', 'rateId', entry.rateId, [['', 'Select a rate'], ...data.rates.map(({ id, name, unit }) => [id, `${name} / ${rateUnitLabel(unit)}`])]);
  }
}

export function renderLibrary(root, store, key, entryId, refresh) {
  if (!Object.hasOwn(libraries, key)) key = 'items';
  const data = store.getLibraries();
  const entry = data[key].find(({ id }) => id === entryId) ?? {};
  const path = `/designflow/libraries?library=${key}`;
  root.innerHTML = `<div class="page-lead"><h1>Libraries</h1><p>Reusable synthetic items, materials and demonstration rates. Changes apply when adding items to a project.</p></div>
    <div class="actions">${Object.entries(libraries).map(([type, label]) => link(`/designflow/libraries?library=${type}`, label, 'secondary')).join('')}</div>
    <section class="site-section dashboard-grid">
      <div class="site-card"><h2>${libraries[key]}</h2><ul>
        ${data[key].map((record) => `<li>${link(`${path}&entry=${encodeURIComponent(record.id)}`, h(record.name))}</li>`).join('')}
      </ul>${link(path, 'Add entry', 'secondary')}</div>
      <form class="site-card form-layout">
        <h2>${entry.id ? 'Edit entry' : 'New entry'}</h2>
        ${input('Name', 'name', entry.name)}${fields(key, entry, data)}
        <div><button class="primary">Save library entry</button></div><p role="status"></p>
      </form>
    </section>`;
  const form = root.querySelector('form');
  if (key === 'items') {
    const kind = form.elements.namedItem('kind');
    const rate = form.elements.namedItem('rateId');
    function filterRates() {
      const current = rate.value;
      const options = data.rates.filter(({ unit }) => rateUnits[kind.value].includes(unit));
      rate.replaceChildren(new Option('Select a rate', ''),
        ...options.map(({ id, name, unit }) => new Option(`${name} / ${rateUnitLabel(unit)}`, id)));
      rate.value = options.some(({ id }) => id === current) ? current : '';
    }
    kind.addEventListener('change', filterRates);
    filterRates();
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const status = form.querySelector('[role="status"]');
    try {
      const values = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]));
      if (!values.name) throw new Error('Enter a name.');
      if (key === 'rates') parseDecimal(values.amount, 'Demo rate');
      store.saveLibraryEntry(key, { ...values, id: entry.id });
      if (location.hash !== `#${path}`) location.hash = path;
      else refresh();
      root.querySelector('[role="status"]')?.replaceChildren('Library entry saved.');
    } catch (error) {
      status.textContent = error.message;
    }
  });
}
