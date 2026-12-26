import { evaluateRow } from '../../src/estimation/estimate.js';
import { isCompatibleRate } from '../../src/estimation/measurement.js';
import { setMeasurementKind } from './estimate-draft.js';
import { createItemEditor, rateUnitLabel } from './item-editor.js';
import { currencyFormatter, escapeHtml as h, selected } from './format.js';

export function editItem(dialog, project, source, roomId, libraries, apply) {
  const item = structuredClone(source);
  const money = currencyFormatter(project.currency);
  dialog.innerHTML = `<div class="line-scroll stack"><h2 id="edit-title">BOQ item details</h2>
    <div class="toolbar">
      <label class="field">Room<select id="line-room">${project.spaces.map((room) =>
        `<option value="${h(room.id)}"${selected(room.id, roomId)}>${h(room.name)}</option>`).join('')}</select></label>
      <label class="field">Copy material<select id="material-copy"><option value="">Choose a material</option>
        ${libraries.materials.map((material) => `<option value="${h(material.id)}">${h(material.name)}</option>`).join('')}</select></label>
      <label class="field">Copy demo rate<select id="rate-copy"></select></label>
    </div>
    <small>Material selection replaces material, finish and specification. A new measurement type resets dimensions and rate. Apply to save.</small>
    <div id="line-form"></div><p class="status-error" role="alert"></p></div>
    <div class="line-summary"></div>
    <div class="actions"><button class="primary" id="apply-line">Apply item</button><button class="secondary" id="cancel-line">Cancel</button></div>`;
  const $ = (selector) => dialog.querySelector(selector);
  const rates = $('#rate-copy');
  const error = $('[role="alert"]');
  let editor;
  function update() {
    const result = evaluateRow(item, roomId);
    if (!item.label?.trim()) result.error = 'Enter an item name.';
    error.textContent = '';
    editor.setResult(result);
    return !result.error;
  }
  function render() {
    const choices = libraries.rates.filter(({ unit }) => isCompatibleRate(item.measurement.kind, unit));
    rates.replaceChildren(new Option('Choose a compatible rate', ''), ...choices.map((rate) =>
      new Option(`${rate.name} · ${money(rate.amount)} / ${rateUnitLabel(rate.unit)}`, rate.id)));
    editor = createItemEditor(item, {
      update, money, expanded: true, system: project.measurementSystem,
      changeKind(kind) {
        setMeasurementKind(item, kind, project.measurementSystem);
        render();
        editor.typeSelect.focus();
      },
    });
    $('#line-form').replaceChildren(editor.card);
    // Keep the same live outputs outside the scrolling inputs, including after a unit change.
    $('.line-summary').replaceChildren(editor.card.querySelector('.item-results'));
    update();
  }
  $('#material-copy').onchange = (event) => {
    const material = libraries.materials.find(({ id }) => id === event.target.value);
    if (!material) return;
    Object.assign(item, { material: material.name, specification: material.specification, finish: material.finish ?? '' });
    event.target.value = '';
    render();
  };
  rates.onchange = () => {
    const rate = libraries.rates.find(({ id }) => id === rates.value);
    if (!rate) return;
    item.rate = { unit: rate.unit, amount: rate.amount };
    render();
  };
  $('#cancel-line').onclick = () => dialog.close();
  $('#apply-line').onclick = () => {
    if (!update()) {
      $('.item-error').scrollIntoView({ block: 'nearest' });
      return;
    }
    try {
      apply(item, $('#line-room').value);
      dialog.close();
    } catch (issue) {
      error.textContent = issue.message;
    }
  };
  render();
  dialog.showModal();
  editor.nameInput.focus();
}
