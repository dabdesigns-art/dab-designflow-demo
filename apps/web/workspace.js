import { createItem, defaultMeasurementSystem, evaluateDraft, measurementSystems, setMeasurementKind } from './estimate-draft.js';
import { createItemEditor } from './item-editor.js';
import { currencyFormatter } from './format.js';

export function mountWorkspace(container, { project, requirementsOnly = false, clientMode = false, onChange, catalogue }) {
  container.replaceChildren(document.querySelector('#estimation-workspace').content.cloneNode(true));
  const $ = (selector) => container.querySelector(selector);
  const form = $('#items');
  const addButton = $('#add-item');
  const systemSelect = $('#measurement-system');
  const roomSelect = $('#active-room');
  const catalogueSelect = $('#catalogue-item');
  const editors = new Map();
  const money = currencyFormatter(project.currency);
  let room = project.spaces[0];
  for (const [key, system] of Object.entries(measurementSystems)) systemSelect.add(new Option(system.label, key));
  systemSelect.value = project.measurementSystem ?? defaultMeasurementSystem;
  systemSelect.addEventListener('change', () => {
    project.measurementSystem = systemSelect.value;
    onChange();
  });
  catalogueSelect.add(new Option(clientMode ? 'Select a requirement' : 'Custom item', ''));
  for (const entry of catalogue) catalogueSelect.add(new Option(entry.name, entry.id));
  if (clientMode) addButton.textContent = 'Add requirement';
  function updateAddButton() { addButton.disabled = clientMode && !catalogueSelect.value; }
  catalogueSelect.addEventListener('change', updateAddButton);
  updateAddButton();

  if (requirementsOnly) $('.embedded-workspace').classList.add('requirements-only');
  function updateTotals() {
    const count = room.items.length;
    $('#item-count').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    if (requirementsOnly) return;
    const { estimate, lines } = evaluateDraft(project);
    for (const [id, editor] of editors) editor.setResult(lines.get(id));
    const subtotal = estimate?.spaces.find(({ spaceId }) => spaceId === room.id)?.subtotal;
    $('#summary-count').textContent = String(project.spaces.reduce((sum, space) => sum + space.items.length, 0));
    $('#room-total').textContent = money(subtotal);
    $('#summary-room').textContent = money(subtotal);
    $('#project-total').textContent = money(estimate?.subtotal);
    $('#summary-status').textContent = estimate ? '' : 'Resolve item errors to see the subtotal.';
  }

  function changed() { onChange(); updateTotals(); }

  function buildEditor(item) {
    const editor = createItemEditor(item, {
      money, requirementsOnly, clientMode, update: changed,
      changeKind(kind) {
        setMeasurementKind(item, kind, systemSelect.value);
        const replacement = buildEditor(item);
        editor.card.replaceWith(replacement.card);
        replacement.typeSelect.focus();
        changed();
      },
      remove() {
        const index = room.items.indexOf(item);
        room.items.splice(index, 1);
        const next = room.items[index] ?? room.items[index - 1];
        if (!next) renderRoom();
        else {
          editors.delete(item.id);
          editor.card.remove();
          editors.get(next.id).nameInput.focus();
        }
        if (!next) (clientMode ? catalogueSelect : addButton).focus();
        changed();
      },
    });
    editors.set(item.id, editor);
    return editor;
  }

  function renderRoom() {
    $('#room-title').textContent = room.name;
    form.setAttribute('aria-label', `${room.name} estimate items`);
    editors.clear();
    form.replaceChildren(...room.items.map((item) => buildEditor(item).card));
    if (!room.items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-room muted';
      empty.textContent = clientMode ? 'Choose a requirement from the item library.' : 'Add an item to start this room’s BOQ.';
      form.append(empty);
    }
    updateTotals();
  }

  form.addEventListener('submit', (event) => event.preventDefault());
  for (const space of project.spaces) roomSelect.add(new Option(space.name, space.id));
  roomSelect.addEventListener('change', () => {
    room = project.spaces.find(({ id }) => id === roomSelect.value);
    renderRoom();
  });
  addButton.addEventListener('click', () => {
    const entry = catalogue.find(({ id }) => id === catalogueSelect.value);
    if (clientMode && !entry) return;
    const item = createItem(crypto.randomUUID(), entry?.name ?? '', systemSelect.value);
    if (entry) {
      setMeasurementKind(item, entry.kind, systemSelect.value);
      item.trade = entry.trade;
      item.material = entry.material;
      item.specification = entry.specification;
      if (entry.rate) item.rate = { amount: entry.rate.amount, unit: entry.rate.unit };
    }
    room.items.push(item);
    form.querySelector('.empty-room')?.remove();
    const editor = buildEditor(item);
    form.append(editor.card);
    editor.nameInput.focus();
    changed();
  });
  renderRoom();
}
