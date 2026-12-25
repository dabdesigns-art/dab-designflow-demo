import { currencyFormatter, escapeHtml as h, selected } from './format.js';
import { measurementControls, clientMeasurementText as measurementText } from './item-editor.js';
import { addRoom, editRoom, deleteRoom } from './rooms.js';
import { addServices, guideIssue, properties, roomSize, serviceError, startGuide, stepNames, syncSize, workTypes } from './client-requirements.js';

const option = (key, label, current) => `<option value="${h(key)}"${selected(key, current)}>${h(label)}</option>`;
const field = (name, body) => `<label class="field"><span>${name}</span>${body}</label>`;
const input = (key, label, value, extra = '') => field(label, `<input data-edit="${key}" value="${h(value)}" ${extra}>`);
const choices = (key, label, values, current) => field(label, `<select data-edit="${key}">${values.map((v) => option(v, v, current)).join('')}</select>`);
const sizeText = (room) => room.size ? measurementText(room.size) : 'Size to confirm';
const button = (key, label) => `<button type="button" class="secondary" id="${key}">${label}</button>`;

export function projectDescription(project) {
  return [project.category, project.propertyType, project.workType, project.location,
    project.budget && `Budget preference ${currencyFormatter()(project.budget)}`].filter(Boolean).join(' · ');
}

export function reviewMarkup(project) {
  return `<div class="stack review"><strong>${h(project.name)}</strong><p>${h(projectDescription(project))}</p>
    ${project.notes ? `<p>${h(project.notes)}</p>` : ''}
    ${project.spaces.map((room) => `<article class="site-card"><h3>${h(room.name)} · ${h(sizeText(room))}</h3>
      <p>${h(room.notes)}</p>${room.items.length ? `<ul>${room.items.map((item) =>
        `<li><strong>${h(item.label)}</strong> · ${h([item.measurement, ...(item.additionalMeasurements ?? [])].map(measurementText).join(' + '))}
        <div>${h([item.material, item.finish, item.specification, item.remarks].filter(Boolean).join(' · '))}</div></li>`).join('')}</ul>` : '<p>No services selected. This room adds no cost.</p>'}</article>`).join('')}
    <p>Only selected services are included. Material and finish preferences need professional confirmation. Demo prices are illustrative.</p></div>`;
}

export function mountGuide(container, { project, account, getLibraries, persist, finish, saveDraft }) {
  startGuide(project);
  const library = getLibraries();
  let room = project.spaces.find((space) => space.id === project.activeSpace) ?? project.spaces[0];
  const $ = (selector) => container.querySelector(selector);
  container.innerHTML = `<section class="guide stack">
    <div class="actions"><span class="project-label">Client Workspace</span><span id="draft-status" role="status"></span></div>
    <nav class="guide-steps" aria-label="Requirement steps">${stepNames.map((label, i) =>
      `<button data-step="${i}"><span>${i + 1}</span> ${label}</button>`).join('')}</nav>
    <div id="stage" class="stack"></div>
    <p id="guide-error" class="item-error" role="alert" tabindex="-1"></p>
    <div class="actions guide-footer">${button('back-step', 'Back')}${button('save-step', 'Save draft')}
      <button class="primary" id="continue-step"></button></div>
    <small>${library.brief ? (account ? 'Use fictional details only. Save your draft before leaving. This does not create an estimate.' :
      'Use fictional details only. Sign in to save a draft or estimate. Reloading loses this guest brief.') :
      'Local demo · Use fictional details only. Drafts stay in this browser.'}</small>
  </section>`;
  const stage = $('#stage');
  const error = (message) => {
    $('#guide-error').textContent = message;
    $('#guide-error').focus();
  };
  function save() {
    try {
      project.activeSpace = room.id;
      persist();
      $('#draft-status').textContent = library.brief ? (account ? 'Unsaved changes' : 'Guest brief in this tab only') : 'Draft saved in this browser';
      $('#guide-error').textContent = '';
      return true;
    } catch (issue) {
      $('#draft-status').textContent = 'Unsaved changes';
      error(issue.message);
      return false;
    }
  }
  function bind(parent, model) {
    for (const control of parent.querySelectorAll('[data-edit]')) {
      control.oninput = () => { model[control.dataset.edit] = control.value; save(); };
    }
  }
  function projectStep() {
    stage.insertAdjacentHTML('beforeend', `<div class="site-card stack">
      <div class="guide-grid">${input('name', 'Project name', project.name, 'maxlength="100"')}
        ${input('location', 'City or area (optional)', project.location, 'maxlength="100"')}</div>
      <div class="guide-grid">${choices('category', 'Project type', Object.keys(properties), project.category)}
        ${choices('propertyType', 'Property type', properties[project.category], project.propertyType)}</div>
      <div class="guide-grid">${choices('workType', 'What do you need?', workTypes, project.workType)}
        ${input('budget', 'Approximate budget in ₹ (optional)', project.budget, 'inputmode="decimal" maxlength="30" placeholder="For planning only"')}</div>
      ${field('Additional requirements (optional)', `<textarea data-edit="notes" maxlength="1000" placeholder="Priorities, timing or special requests">${h(project.notes)}</textarea>`)}
      <small>Your budget does not change the calculation.</small></div>`);
    bind(stage, project);
    $('[data-edit=category]').oninput = (event) => {
      const initialRoom = project.category === 'Residential' ? 'Living room' : 'Reception';
      project.category = event.target.value;
      if (room.name === initialRoom && !room.size && !room.items.length && !room.notes && project.spaces.length === 1) {
        room.name = project.category === 'Residential' ? 'Living room' : 'Reception';
      }
      const types = properties[project.category];
      project.propertyType = types[0];
      $('[data-edit=propertyType]').innerHTML = types.map((value) => option(value, value)).join('');
      save();
    };
  }
  function tabs() {
    stage.insertAdjacentHTML('beforeend', `<div class="actions room-tabs">${project.spaces.map((space, i) =>
      `<button class="secondary" data-space="${i}" aria-pressed="${room === space}">${h(space.name)} (${space.items.length})</button>`).join('')}</div>`);
    for (const tab of stage.querySelectorAll('[data-space]')) tab.onclick = () => {
      room = project.spaces[Number(tab.dataset.space)];
      render();
      save();
    };
  }
  function changeRooms(update) {
    try {
      const { spaces, activeId } = update();
      project.spaces = spaces;
      room = spaces.find((entry) => entry.id === activeId);
      render();
      save();
    } catch (issue) { error(issue.message); }
  }
  function roomStep() {
    tabs();
    const presets = project.category === 'Residential'
      ? ['Bedroom', 'Living room', 'Kitchen', 'Dining room', 'Bathroom', 'Study']
      : ['Reception', 'Work area', 'Meeting room', 'Showroom', 'Pantry'];
    stage.insertAdjacentHTML('beforeend', `<div class="toolbar">
      ${field('Add another space', `<select id="preset">${[...presets, 'Custom room'].map((name) => option(name, name)).join('')}</select>`)}
      <input aria-label="Custom room name" id="custom-room" maxlength="60" hidden>
      ${button('add-space', '+ Add room')}</div>
      <div class="site-card stack">
        <div class="guide-grid">${field('Room name', `<input id="room-name" maxlength="60" value="${h(room.name)}">`)}
        ${field('How do you know the size?', `<select id="size-mode">${[['later','Not sure yet'],['dimensions','Length and width'],['area','Known floor area']]
          .map(([id, label]) => option(id, label, room.size?.area ? 'area' : room.size ? 'dimensions' : 'later')).join('')}</select>`)}</div>
        <div id="dimensions"></div>
        <small>Choose feet and inches or metric units. Enter 0 for no extra inches. If the size is unknown, you can specify individual services later.</small>
        ${input('notes', 'Room notes (optional)', room.notes, 'maxlength="500"')}
        ${project.spaces.length > 1 ? `<div class="toolbar">${room.items.length ? field('Move services before removal', `<select id="move-to">${project.spaces.filter((s) => s !== room).map((s) => option(s.id, s.name)).join('')}</select>`) : ''}
        ${button('remove-room', 'Remove room')}</div>` : ''}
      </div>`);
    bind(stage, room);
    $('#preset').onchange = () => { $('#custom-room').hidden = $('#preset').value !== 'Custom room'; };
    $('#add-space').onclick = () => changeRooms(() => {
      const preset = $('#preset').value;
      const custom = preset === 'Custom room';
      let name = custom ? $('#custom-room').value : preset;
      let suffix = 2;
      while (!custom && project.spaces.some((s) => s.name.toLowerCase() === name.toLowerCase())) name = `${preset} ${suffix++}`;
      return addRoom(project.spaces, name, '', crypto.randomUUID());
    });
    $('#room-name').onchange = (event) => {
      try {
        const next = editRoom(project.spaces, room.id, event.target.value, room.notes ?? '');
        room.name = next.spaces.find((s) => s.id === room.id).name;
        $('[aria-pressed=true]').textContent = `${room.name} (${room.items.length})`;
        save();
      } catch (issue) { event.target.value = room.name; error(issue.message); }
    };
    function dimensions() {
      $('#dimensions').replaceChildren();
      if (room.size) $('#dimensions').append(measurementControls(room.size, () => { syncSize(room); save(); }, true));
    }
    $('#size-mode').onchange = (event) => {
      const mode = event.target.value;
      if (room.size && !window.confirm('Replace this room size? Linked services follow the new size. Choosing “Not sure yet” keeps their last measurements.')) {
        event.target.value = room.size.area ? 'area' : 'dimensions';
        return;
      }
      if (mode === 'later') delete room.size;
      else room.size = roomSize(mode, project.measurementSystem);
      syncSize(room);
      dimensions();
      save();
    };
    dimensions();
    if ($('#remove-room')) $('#remove-room').onclick = () => {
      if (!window.confirm(`Remove ${room.name} and its notes? Any moved services will keep their measurements.`)) return;
      changeRooms(() => {
        const next = deleteRoom(project.spaces, room.id, $('#move-to')?.value);
        for (const item of room.items) delete item.useRoomSize;
        return next;
      });
    };
  }
  function serviceStep() {
    tabs();
    const selectedIds = new Set(room.items.map((item) => item.serviceId));
    const packages = library.packages ?? [];
    const buttons = (entries, group) => entries.map((entry, i) => {
      const ids = group ? entry.itemIds : [entry.id];
      const names = ids.map((id) => library.items.find((service) => service.id === id)?.name ?? 'Unavailable');
      const added = ids.every((key) => selectedIds.has(key));
      return `<button class="secondary" data-add="${group ? 'bundle' : 'single'}" data-index="${i}" ${added ? 'disabled' : ''}>
        ${added ? '✓' : '+'} ${h(entry.name)}${group ? `<small>${h(names.join(' + '))}</small>` : ''}</button>`;
    }).join('');
    stage.insertAdjacentHTML('beforeend', `<div class="site-card stack">
      <h3>${h(room.name)} · ${h(sizeText(room))}</h3>
      ${packages.length ? `<p>Start with a package (optional)</p><div class="actions">${buttons(packages, true)}</div>` : ''}
      <p>Choose individual services</p><div class="actions">${buttons(library.items, false)}</div>
      <small>Packages group individual services without extra charges. You can remove any service. Preferences do not change the demo rates.</small></div>
      <div id="service-list" class="stack"></div>`);
    for (const control of stage.querySelectorAll('[data-add]')) control.onclick = () => {
      const i = Number(control.dataset.index);
      const ids = control.dataset.add === 'bundle' ? packages[i].itemIds : [library.items[i].id];
      try {
        addServices(room, library, ids, project.measurementSystem);
        render();
        save();
      } catch { error('This service is unavailable. Choose another service or ask the team to review its settings.'); }
    };
    for (const item of room.items) serviceCard(item);
  }
  function serviceCard(item) {
    const card = document.createElement('article');
    card.className = 'site-card stack';
    const entry = library.items.find((service) => service.id === item.serviceId);
    const materials = library.materials.filter((m) => entry && [entry.materialId, ...(entry.materialOptions ?? [])].includes(m.id));
    const linkable = room.size && item.measurement.kind === 'area' && !item.additionalMeasurements?.length;
    card.innerHTML = `<div class="actions"><h3>${h(item.label)}</h3><button class="remove" aria-label="Remove ${h(item.label)}">Remove</button></div>
      ${linkable ? `<label><input type="checkbox" ${item.useRoomSize ? 'checked' : ''}> Use full room size · ${h(sizeText(room))}</label>` : ''}
      <div class="stack service-size"></div>
      <p role="status" class="item-error"></p>
      <details><summary>Material and finish · ${h(item.material || 'Choose a preference')}</summary>
        <div class="stack">
        ${materials.length ? field('Copy a material option', `<select><option value="">Choose an option</option>${materials.map((m) => option(m.id, m.name)).join('')}</select>`) : ''}
        <div class="guide-grid">${input('material', 'Preferred material', item.material)}${input('finish', 'Preferred finish', item.finish)}</div>
        ${field('Details or special requests', `<textarea data-edit="specification">${h(item.specification)}</textarea>`)}
        ${input('remarks', 'Service notes', item.remarks)}</div></details>`;
    bind(card, item);
    const update = () => {
      card.querySelector('.item-error').textContent = serviceError(item);
      save();
    };
    const size = card.querySelector('.service-size');
    if (!item.useRoomSize) {
      for (const part of [item.measurement, ...(item.additionalMeasurements ?? [])]) size.append(measurementControls(part, update, true));
    }
    const linked = card.querySelector('[type=checkbox]');
    if (linked) linked.onchange = () => {
      item.useRoomSize = linked.checked;
      syncSize(room);
      render();
      save();
    };
    const choice = card.querySelector('details select');
    card.querySelector('[data-edit=material]').addEventListener('input', () => {
      card.querySelector('summary').textContent = `Material and finish · ${item.material || 'Choose a preference'}`;
    });
    if (choice) choice.onchange = () => {
      const material = materials.find((m) => m.id === choice.value);
      if (!material) return;
      for (const [key, value] of Object.entries({ material: material.name, finish: material.finish, specification: material.specification })) {
        item[key] = value ?? '';
        card.querySelector(`[data-edit="${key}"]`).value = item[key];
      }
      choice.value = '';
      card.querySelector('summary').textContent = `Material and finish · ${item.material}`;
      save();
    };
    card.querySelector('.remove').onclick = () => {
      if (!window.confirm(`Remove ${item.label} from ${room.name}?`)) return;
      room.items.splice(room.items.indexOf(item), 1);
      render();
      save();
    };
    $('#service-list').append(card);
  }
  function render() {
    const step = project.step;
    for (const control of container.querySelectorAll('[data-step]')) {
      control.classList.toggle('passed', Number(control.dataset.step) < step);
      if (Number(control.dataset.step) === step) control.setAttribute('aria-current', 'step');
      else control.removeAttribute('aria-current');
    }
    const titles = ['Tell us about your project', 'Which rooms need work?', 'What would you like in each room?', 'Review your requirements'];
    const help = [
      'Use a fictional name. A budget is optional and does not change the estimate.',
      'Add each room once. Enter feet and inches separately or select a metric unit.',
      'Choose services for each room and check the units before entering dimensions.',
      'Check room sizes and selections. You can revisit any step before saving.',
    ];
    stage.innerHTML = `<div><p class="project-label">Step ${step + 1} of 4</p><h1 tabindex="-1">${titles[step]}</h1><p class="guide-help">${help[step]}</p></div>`;
    if (step === 0) projectStep();
    if (step === 1) roomStep();
    if (step === 2) serviceStep();
    if (step === 3) stage.insertAdjacentHTML('beforeend', reviewMarkup(project));
    $('#back-step').disabled = step === 0;
    $('#continue-step').textContent = step === 3 ? (account ? 'Save and view estimate' : 'Sign in to estimate') : `Next · ${stepNames[step + 1]}`;
  }
  function navigate(to) {
    const issue = to > project.step && guideIssue(project, to - 1);
    if (issue) {
      if (issue.room) room = issue.room;
      project.step = issue.step;
      render();
      error(issue.message);
      return;
    }
    if (to === stepNames.length) {
      if (save()) finish();
      return;
    }
    project.step = to;
    render();
    save();
    $('#stage h1').focus();
  }
  for (const tab of container.querySelectorAll('[data-step]')) tab.onclick = () => navigate(Number(tab.dataset.step));
  $('#back-step').onclick = () => navigate(project.step - 1);
  $('#continue-step').onclick = () => navigate(project.step + 1);
  if (library.brief && !account) $('#save-step').textContent = 'Sign in to save';
  $('#save-step').onclick = () => { if (save()) saveDraft?.(); };
  render();
}
