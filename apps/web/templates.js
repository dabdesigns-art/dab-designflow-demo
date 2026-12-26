import { counted, escapeHtml as h } from './format.js';
import { projectRows, tradeName } from './boq.js';
import { mountSheet } from './boq-sheet.js';
import { instantiate } from './portable.js';

export function mountTemplateSave(root, project, store) {
  root.innerHTML = `<details><summary>Save as reusable template</summary>
    <form class="toolbar">
      <label class="field">Template name<input required maxlength="100" name="title"></label>
      <label class="field">Scope<select name="scope"><option value="project">Whole project</option>
        <option value="room">Room</option><option value="trade">Trade</option></select></label>
      <select aria-label="Template selection" name="target" hidden></select>
      <button class="secondary">Save template</button>
    </form><p role="status"></p></details>`;
  const form = root.querySelector('form');
  const status = root.querySelector('[role=status]');
  const { scope, target } = form.elements;
  function options() {
    target.hidden = scope.value === 'project';
    const values = scope.value === 'room' ? project.spaces.map((room) => [room.name, room.id])
      : [...new Set(projectRows(project).map(({ item }) => tradeName(item)))].map((trade) => [trade, trade]);
    const prior = target.value;
    target.replaceChildren(...values.map(([name, key]) => new Option(name, key)));
    if (values.some(([, key]) => key === prior)) target.value = prior;
  }
  root.querySelector('details').ontoggle = options;
  scope.onchange = options;
  target.onfocus = options;
  form.onsubmit = async (event) => {
    event.preventDefault();
    try {
      form.inert = true;
      const template = await store.saveTemplate(project, form.elements.title.value, { scope: scope.value, target: target.value });
      status.textContent = `Saved “${template.name}”. Open Back to projects to use or edit it.`;
    } catch (issue) { status.textContent = issue.message; }
    finally { form.inert = false; }
  };
}

export function mountTemplates(root, store, open) {
  const templates = store.listTemplates();
  root.innerHTML = `<section class="site-card stack"><h2>Reusable BOQ templates</h2>
    ${templates.length ? `<div class="toolbar">
      <label class="field">Saved template<select>${templates.map((t) =>
        `<option value="${h(t.id)}">${h(t.name)} · ${h(t.scope)} · ${counted(projectRows(t).length, 'item')}</option>`).join('')}</select></label>
      <button class="secondary" id="edit-template">Edit template</button>
      <button class="secondary" id="duplicate-template">Duplicate template</button>
    </div>
    <div class="toolbar"><label class="field">New project name<input maxlength="100"></label>
      <button class="primary" id="apply-template">Create from template</button></div>
    <p role="alert" class="status-error"></p>` : '<p>Save a whole project, room or trade from a professional BOQ.</p>'}</section>`;
  if (!templates.length) return;
  const get = () => store.getTemplate(root.querySelector('select').value);
  const run = async (fn) => {
    try { root.inert = true; await fn(get()); }
    catch (error) { root.querySelector('[role=alert]').textContent = error.message; }
    finally { root.inert = false; }
  };
  root.querySelector('#apply-template').onclick = () => run(async (template) => open(await store.createFromTemplate(template.id, root.querySelector('input').value)));
  function editor(original, duplicate) {
    const draft = instantiate(original, () => crypto.randomUUID());
    root.innerHTML = `<section class="site-card stack"><h2>${duplicate ? 'Duplicate' : 'Edit'} template</h2>
      <p>Changes stay here until you save. Projects and estimate revisions are independent.</p>
      <div class="toolbar"><label class="field">Template name<input maxlength="100" value="${h(original.name + (duplicate ? ' copy' : ''))}"></label>
      <button class="primary" id="save-template">Save template</button>
      <button class="secondary" id="cancel-template">Cancel</button></div>
      <p role="alert" class="status-error"></p></section><div id="template-sheet"></div>`;
    const done = () => mountTemplates(root, store, open);
    root.querySelector('#cancel-template').onclick = done;
    root.querySelector('#save-template').onclick = async () => {
      try {
        root.inert = true;
        await store.saveTemplate(draft, root.querySelector('input').value, {
          existing: duplicate ? undefined : original, sourceScope: original.scope,
        });
        done();
      } catch (issue) { root.querySelector('[role=alert]').textContent = issue.message; }
      finally { root.inert = false; }
    };
    mountSheet(root.querySelector('#template-sheet'), { project: draft, getLibraries: store.getLibraries, persist() {}, onChange() {} });
  }
  root.querySelector('#edit-template').onclick = () => run((template) => editor(template, false));
  root.querySelector('#duplicate-template').onclick = () => run((template) => editor(template, true));
}
