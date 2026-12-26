import { dimensionUnits, isCompatibleRate, rateUnits } from '../../src/estimation/measurement.js';
import { emptyDimension, measurementLabels, setMeasurementKind } from './estimate-draft.js';
import { countNoun } from './format.js';

const measureUnitLabel = (unit) => ({ 'ft-in': 'ft + in' })[unit] ?? unit;
export const rateUnitLabel = (unit) => ({
  ft2: 'SFT', ft: 'RFT', each: 'NOS', lot: 'LS', m2: 'm²', cm2: 'cm²', mm2: 'mm²',
})[unit] ?? unit;

export const clientUnitLabel = (unit, count) =>
  ({ ft2: 'sq ft', ft: 'ft', each: countNoun(count, 'unit'), lot: 'lot' })[unit] ?? rateUnitLabel(unit);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function field(label, control) {
  const wrapper = element('label', 'field');
  wrapper.append(element('span', 'field-label', label), control);
  return wrapper;
}

function fieldInput(label, value, update, inputMode) {
  const input = element('input');
  input.value = value;
  if (inputMode) input.inputMode = inputMode;
  input.addEventListener('input', () => update(input.value));
  return field(label, input);
}

function fieldSelect(label, value, choices, update) {
  const select = element('select');
  for (const [key, name] of choices) {
    const option = element('option', '', name);
    option.value = key;
    select.append(option);
  }
  select.value = value;
  select.addEventListener('change', () => update(select.value));
  return field(label, select);
}

function dimensionControls(label, measurement, key, update) {
  const group = element('div', 'dimension');
  const dimension = () => measurement[key];
  const inputs = element('div', 'field-pair');
  function renderInputs() {
    const fields = dimension().unit === 'ft-in'
      ? [['feet', `${label} (ft)`, 'numeric'], ['inches', `${label} (in)`, 'decimal']]
      : [['value', label, 'decimal']];
    inputs.replaceChildren(...fields.map(([property, name, inputMode]) =>
      fieldInput(name, dimension()[property], (value) => {
        dimension()[property] = value;
        update();
      }, inputMode)));
  }
  const units = dimensionUnits.map((unit) => [unit, measureUnitLabel(unit)]);
  group.append(
    fieldSelect(`${label} unit`, dimension().unit, units, (unit) => {
      measurement[key] = emptyDimension(unit);
      renderInputs();
      inputs.querySelector('input').focus();
      update();
    }),
    inputs,
  );
  renderInputs();
  return group;
}

export function measurementControls(measurement, update, guided = false) {
  const controls = element('div', 'measurements');
  switch (measurement.kind) {
    case 'area':
      if (measurement.area) {
        const area = measurement.area;
        const value = fieldInput('Area', area.value, (next) => { area.value = next; update(); }, 'decimal');
        controls.append(value, fieldSelect('Area unit', area.unit, rateUnits.area.map((unit) =>
          [unit, unit === 'ft2' ? 'Square feet' : rateUnitLabel(unit)]), (unit) => {
          area.unit = unit;
          area.value = '';
          value.querySelector('input').value = '';
          update();
        }));
        break;
      }
      controls.append(dimensionControls('Length', measurement, 'first', update),
        dimensionControls('Width', measurement, 'second', update));
      break;
    case 'linear':
      controls.append(dimensionControls('Length', measurement, 'length', update));
      break;
    case 'count':
      controls.append(fieldInput(guided ? 'How many?' : 'Unit count', measurement.count, (count) => {
        measurement.count = count;
        update();
      }, 'numeric'));
      break;
    case 'lumpSum':
      controls.append(element('p', 'fixed-quantity', guided ? 'One fixed charge for this service.' : 'Fixed quantity of 1 LS'));
      break;
  }
  return controls;
}

export function measurementText(part) {
  const dimension = (d) => d.unit === 'ft-in' ? `${d.feet || '?'} ft ${d.inches || '?'} in` : `${d.value || '?'} ${d.unit}`;
  switch (part.kind) {
    case 'area': return part.area ? `${part.area.value || '?'} ${rateUnitLabel(part.area.unit)}`
      : `${dimension(part.first)} × ${dimension(part.second)}`;
    case 'linear': return dimension(part.length);
    case 'count': return `${part.count || '?'} ${countNoun(part.count, 'unit')}`;
    case 'lumpSum': return '1 lot';
  }
}

export function clientMeasurementText(part) {
  if (part.area) return `${part.area.value || '?'} ${clientUnitLabel(part.area.unit)}`;
  if (part.kind === 'lumpSum') return 'One fixed charge';
  return measurementText(part);
}

export function quantityTrace(item, line) {
  return [item.measurement, ...(item.additionalMeasurements ?? [])].map((part, index) => {
    const text = `${measurementText(part)} = ${line.quantities?.[index] ?? line.quantity} ${rateUnitLabel(line.rate.unit)}`;
    return line.quantities ? `(${text})` : text;
  }).join(' + ');
}

function measurementList(item, update, system, clientMode) {
  const list = element('div', 'measurement-list');
  function render() {
    const parts = [item.measurement, ...(item.additionalMeasurements ?? [])];
    list.replaceChildren();
    parts.forEach((part, index) => {
      if (parts.length > 1) {
        const heading = element('div', 'actions');
        heading.append(element('strong', 'field-label', `Measurement ${index + 1}`));
        if (!clientMode) {
          const remove = element('button', 'remove', 'Remove measurement');
          remove.type = 'button';
          remove.onclick = () => {
            if (!window.confirm(`Remove measurement ${index + 1}?`)) return;
            parts.splice(index, 1);
            [item.measurement, ...item.additionalMeasurements] = parts;
            render();
            update();
          };
          heading.append(remove);
        }
        list.append(heading);
      }
      list.append(measurementControls(part, update));
    });
    if (clientMode || item.measurement.kind === 'lumpSum') return;
    const add = element('button', 'secondary', '+ Measurement');
    add.type = 'button';
    add.onclick = () => {
      const next = setMeasurementKind({}, item.measurement.kind, system);
      (item.additionalMeasurements ??= []).push(next.measurement);
      render();
      list.querySelector('.measurements:last-of-type input').focus();
      update();
    };
    list.append(add);
  }
  render();
  return list;
}

export function createItemEditor(item, { update, changeKind, remove, money, requirementsOnly, clientMode, system, expanded }) {
  const card = element('fieldset', 'item');
  const legend = element('legend', 'visually-hidden', item.label || 'New estimate item');
  const title = element('div', 'item-title');
  const name = fieldInput('Item name', item.label, (value) => {
    item.label = value;
    legend.textContent = value || 'New estimate item';
    removeButton.setAttribute('aria-label', `Remove ${legend.textContent}`);
    update();
  });
  const removeButton = element('button', 'remove', 'Remove');
  removeButton.type = 'button';
  removeButton.setAttribute('aria-label', `Remove ${legend.textContent}`);
  removeButton.addEventListener('click', remove);
  title.append(name);
  if (remove) title.append(removeButton);

  const type = fieldSelect('Measurement', item.measurement.kind, Object.entries(measurementLabels), changeKind);
  const rates = element('div', 'field-pair');
  const rate = item.rate ?? { amount: '', unit: rateUnits[item.measurement.kind][0] };
  const units = rateUnits[item.measurement.kind].map((unit) => [unit, rateUnitLabel(unit)]);
  if (!isCompatibleRate(item.measurement.kind, rate.unit)) units.unshift([rate.unit, `Check unit (${rate.unit ?? 'missing'})`]);
  rates.append(
    fieldInput('Demo rate (₹)', rate.amount ?? '', (amount) => {
      item.rate = { ...(item.rate ?? rate), amount };
      update();
    }, 'decimal'),
    fieldSelect('Rate unit', rate.unit, units, (unit) => {
      item.rate = { unit, amount: '' };
      rates.querySelector('input').value = '';
      update();
    }),
  );

  const fields = element('div', 'item-fields');
  if (clientMode) {
    fields.classList.add('client-item-fields');
    fields.append(element('p', 'muted', measurementLabels[item.measurement.kind]), measurementList(item, update, system, true));
  } else {
    fields.append(type, measurementList(item, update, system, false), rates);
  }
  const rateText = element('p', 'muted');
  if (clientMode && !requirementsOnly) fields.append(rateText);
  const results = element('div', 'item-results');
  const quantity = element('output');
  const amount = element('output');
  for (const [label, output] of [['Quantity', quantity], ['Line amount', amount]]) {
    const group = element('div');
    group.append(element('span', 'field-label', label), output);
    results.append(group);
  }
  const error = element('p', 'item-error');
  error.id = `error-${item.id}`;
  error.hidden = true;
  card.setAttribute('aria-describedby', error.id);
  card.append(legend, title, fields);
  if (!clientMode) {
    const details = element('details', 'item-details');
    details.append(element('summary', '', 'Trade and specification'));
    const attributes = element('div', 'item-attributes');
    details.open = Boolean(expanded);
    for (const [key, label] of [['trade', 'Trade'], ['material', 'Material'], ['finish', 'Finish']]) {
      attributes.append(fieldInput(label, item[key] ?? '', (value) => { item[key] = value; update(); }));
    }
    details.append(attributes);
    for (const [key, label] of [['specification', 'Detailed specification'], ['remarks', 'Remarks']]) {
      const text = element('textarea');
      text.value = item[key] ?? '';
      text.oninput = () => { item[key] = text.value; update(); };
      details.append(field(label, text));
    }
    card.append(details);
  }
  const trace = element('p', 'measurement-trace');
  if (!requirementsOnly) card.append(trace, results);
  card.append(error);
  error.setAttribute('role', 'status');
  return {
    card,
    nameInput: name.querySelector('input'),
    typeSelect: type.querySelector('select'),
    setResult(result) {
      trace.textContent = result.line ? quantityTrace(item, result.line) : '';
      if (result.line && clientMode) {
        rateText.textContent = `Demo rate ${money(result.line.rate.amount)} / ${rateUnitLabel(result.line.rate.unit)}`;
      } else {
        rateText.textContent = '';
      }
      quantity.textContent = result.line ? `${result.line.quantity} ${rateUnitLabel(result.line.rate.unit)}` : '—';
      amount.textContent = money(result.line?.amount);
      error.textContent = result.error ?? '';
      error.hidden = !result.error;
      card.classList.toggle('has-error', Boolean(result.error));
    },
  };
}
