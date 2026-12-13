import { createItem, defaultMeasurementSystem, evaluateDraft, measurementSystems, requirementError, setMeasurementKind } from './estimate-draft.js';
import { createCatalogueItem } from './catalogue.js';
import { openRoomDialog } from './rooms.js';
import { createItemEditor } from './item-editor.js';
import { currencyFormatter } from './format.js';

export function mountWorkspace(container, { project, requirementsOnly, clientMode, onChange, persist, getLibraries }) {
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
    renderRoom();
    onChange();
  });
  catalogueSelect.add(new Option(clientMode ? 'Select a requirement' : 'Custom item', ''));
  for (const entry of getLibraries().items) catalogueSelect.add(new Option(entry.name, entry.id));
  if (clientMode) addButton.textContent = 'Add requirement';
  function updateAddButton() {
    addButton.disabled = clientMode && !catalogueSelect.value;
    $('#catalogue-error').textContent = '';
  }
  catalogueSelect.addEventListener('change', updateAddButton);
  updateAddButton();

  if (requirementsOnly) $('.embedded-workspace').classList.add('requirements-only');
  function updateTotals() {
    const count = room.items.length;
    $('#item-count').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    if (requirementsOnly) {
      for (const item of room.items) editors.get(item.id).setResult({ error: requirementError(item) });
      return;
    }
    const { estimate, lines, issue } = evaluateDraft(project, room.id);
    for (const item of room.items) {
      const result = lines.get(item.id);
      editors.get(item.id).setResult(item.label?.trim() ? result : { ...result, error: 'Enter an item name.' });
    }
    const subtotal = estimate?.spaces.find(({ spaceId }) => spaceId === room.id)?.subtotal;
    $('#summary-count').textContent = String(project.spaces.reduce((sum, space) => sum + space.items.length, 0));
    $('#room-total').textContent = money(subtotal);
    $('#summary-room').textContent = money(subtotal);
    $('#project-total').textContent = money(estimate?.subtotal);
    $('#summary-status').textContent = issue ?? '';
  }

  function changed() { onChange(); updateTotals(); }

  function buildEditor(item) {
    const editor = createItemEditor(item, {
      money, requirementsOnly, clientMode, update: changed, system: systemSelect.value,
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
    $('#room-notes').textContent = room.notes ?? '';
    $('#catalogue-error').textContent = '';
    $('[data-room="delete"]').disabled = project.spaces.length === 1;
    roomSelect.replaceChildren(...project.spaces.map((space) => new Option(space.name, space.id)));
    roomSelect.value = room.id;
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
  for (const button of container.querySelectorAll('[data-room]')) {
    button.addEventListener('click', () => {
      openRoomDialog($('#room-dialog'), button.dataset.room, project, room, ({ spaces, activeId }) => {
        const previous = project.spaces;
        project.spaces = spaces;
        try {
          persist();
        } catch (error) {
          project.spaces = previous;
          throw error;
        }
        room = spaces.find((space) => space.id === activeId);
        renderRoom();
      });
    });
  }
  roomSelect.addEventListener('change', () => {
    room = project.spaces.find(({ id }) => id === roomSelect.value);
    renderRoom();
  });
  addButton.addEventListener('click', () => {
    if (clientMode && !catalogueSelect.value) return;
    const id = crypto.randomUUID();
    let item;
    try {
      item = catalogueSelect.value
        ? createCatalogueItem(getLibraries(), catalogueSelect.value, id, systemSelect.value)
        : createItem(id, '', systemSelect.value);
      $('#catalogue-error').textContent = '';
    } catch (error) {
      $('#catalogue-error').textContent = `Check the item library. ${error.userMessage ?? error.message}`;
      return;
    }
    room.items.push(item);
    form.querySelector('.empty-room')?.remove();
    const editor = buildEditor(item);
    form.append(editor.card);
    editor.nameInput.focus();
    changed();
  });
  renderRoom();
  return {
    showIssue(spaceId, itemId) {
      room = project.spaces.find((space) => space.id === spaceId);
      renderRoom();
      const card = editors.get(itemId).card;
      card.tabIndex = -1;
      card.focus();
    },
  };
}
