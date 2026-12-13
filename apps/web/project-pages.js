import { filterList } from './interface.js';
import { escapeHtml as h } from './format.js';
import { can } from './access.js';
import { link } from './site-content.js';
import { mountWorkspace } from './workspace.js';
import { mountSheet } from './boq-sheet.js';
import { describeIssue } from './estimate-draft.js';
import { mountRestore, downloadText } from './transfer-ui.js';
import { mountTemplates, mountTemplateSave } from './templates.js';
import { mountGuide, projectDescription } from './client-guide.js';

export const projectPath = (mode, id) => `/designflow/${mode}?project=${encodeURIComponent(id)}`;
export const reportPath = (id) => `/designflow/report?revision=${encodeURIComponent(id)}`;

export function renderProjectPage(root, { store, mode, projectId }) {
  const account = store.account();
  const clientMode = mode === 'client';
  const title = clientMode ? 'Client Workspace' : 'Professional Workspace';
  const pageLead = `<div class="page-lead"><h1>${title}</h1><p>${clientMode
    ? 'Enter room requirements and generate an indicative estimate after demo sign-in.'
    : 'Manage room quantities, rates and specifications, then save a BOQ revision.'}</p></div>`;
  if (!clientMode && !account) {
    root.innerHTML = pageLead + link('/designflow/sign-in?next=professional', 'Demo sign-in', 'primary');
    return;
  }
  if (!clientMode && !can(account, 'professional') && !projectId) {
    root.innerHTML = pageLead + '<p>Choose a professional, staff or administrator account to create BOQs.</p>'
      + link('/designflow/sign-in?next=professional', 'Choose demo account', 'primary');
    return;
  }

  if (account && !projectId) {
    const saved = store.listProjects().filter((entry) => entry.mode === mode);
    root.innerHTML = pageLead + `
      <div class="project-grid"><div class="site-card stack">
        <h2>Projects in this browser</h2>
        ${clientMode && store.hasGuest() ? '<button class="secondary" id="resume-guest">Continue guest draft with this account</button>' : ''}
        ${saved.length ? `<ul class="record-links">${saved.map((project) => `<li>${link(projectPath(mode, project.id), h(project.name?.trim() || 'Untitled project'))}</li>`).join('')}</ul>`
          : '<p class="empty-state">No saved projects in this workspace yet. Create a project or explore the sample.</p>'}</div>
        <form id="new-project" class="form-layout site-card"><h2>New project</h2><p>Use fictional details. Each sample opens as a separate project.</p>
          <label class="field"><span class="field-label">Project name</span><input name="name" required maxlength="100" placeholder="Demo project"></label>
          <p class="status-error" role="alert"></p>
          <div class="actions"><button class="primary">Create project</button><button type="button" class="secondary" id="sample-project">Open sample project</button></div>
        </form>
      </div>`;
    filterList(root, '.record-links', 'Find a project');
    const open = (name, sample) => {
      try {
        if (!name) throw new Error('Enter a project name.');
        location.hash = projectPath(mode, store.createProject(name, mode, sample).id);
      } catch (error) {
        root.querySelector('#new-project [role="alert"]').textContent = error.message;
      }
    };
    root.querySelector('#new-project').addEventListener('submit', (event) => {
      event.preventDefault();
      const name = new FormData(event.currentTarget).get('name').trim();
      open(name, false);
    });
    root.querySelector('#sample-project').addEventListener('click', () => open('Sample residential project', true));
    root.querySelector('#resume-guest')?.addEventListener('click', () => {
      try {
        const claimed = store.claimGuest();
        if (claimed) location.hash = projectPath('client', claimed.id);
      } catch (issue) { root.querySelector('#new-project [role=alert]').textContent = issue.message; }
    });
    root.insertAdjacentHTML('beforeend', '<div class="site-section stack"><div id="templates"></div><div id="restore"></div></div>');
    const openCopy = (project) => { location.hash = projectPath(project.mode, project.id); };
    if (!clientMode) mountTemplates(root.querySelector('#templates'), store, openCopy);
    mountRestore(root.querySelector('#restore'), store, openCopy);
    return;
  }

  const project = account ? store.getProject(projectId) : store.getGuest();
  if (account && project.mode !== mode) {
    location.hash = projectPath(project.mode, project.id);
    return;
  }
  function persist() {
    if (account) store.saveProject(project);
    else store.saveGuest(project);
    root.querySelector('#save-error').textContent = '';
    root.querySelector('#project-status').textContent = '';
  }
  function autosave() {
    try {
      persist();
    } catch (error) {
      root.querySelector('#save-error').textContent = error.message;
    }
  }
  const revisions = account ? store.listRevisions(project.id) : [];
  const enquiries = !clientMode && can(account, 'business')
    ? store.listEnquiries().filter(e => e.professionalId === project.id) : [];
  root.innerHTML = (clientMode ? '<div id="guide-root"></div>' : `<div class="staff-title"><h1 class="boq-heading">Professional Workspace</h1>
    <div class="actions">${link('/designflow/professional', 'All projects', 'text-link')}
      <button class="secondary" id="go-revisions">Revisions (${revisions.length})</button></div></div>
    ${enquiries.length ? `<div class="actions project-tools">Linked enquiries ${enquiries.map(e =>
      link('/designflow/enquiries?id=' + encodeURIComponent(e.id), h(e.topic), 'text-link')).join('')}</div>` : ''}
    <details class="site-card project-details"><summary><strong id="project-title">${h(project.name || 'Untitled project')}</strong> · Project details</summary>
      ${project.category ? `<p>Client brief · ${h(projectDescription(project))}</p>` : ''}
      <div class="toolbar">
        <label class="field"><span class="field-label">Project name</span><input id="project-name" value="${h(project.name)}" maxlength="100"></label>
        <label class="field"><span class="field-label">Property type</span><select id="property-type">${['Apartment', 'House', 'Office', 'Retail', 'Other'].map((type) =>
          `<option${type === project.propertyType ? ' selected' : ''}>${type}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span class="field-label">Project notes</span><textarea id="project-notes" maxlength="1000">${h(project.notes)}</textarea></label>
    </details>`) + `
    <p id="save-error" class="status-error" role="alert"></p>
    ${account ? `<div class="actions project-tools">
      <button class="secondary" id="backup">Project backup</button>
      ${clientMode ? '' : '<div id="template-tools"></div>'}
      </div>
      <dialog class="panel transfer" id="backup-dialog" aria-label="Project backup">
        <div class="stack"><h2>Project backup · Version 1</h2>
        <p>Includes the project, saved revisions and a copy of its available demo libraries. Restore from the projects page.</p>
        <label class="field">Backup JSON<textarea readonly rows="5"></textarea></label>
        <div class="actions"><button class="primary" id="download-backup">Download JSON</button>
        <button class="secondary" id="close-backup">Close</button></div></div></dialog>` : ''}
    ${clientMode ? '' : `<div class="actions report-view"><button id="sheet-view" class="secondary">BOQ sheet</button>
      <button id="room-view" class="secondary">Room editor</button><small>Manage rooms in Room editor</small></div>`}
    <div id="room-workspace"></div>
    <section id="saved-versions" tabindex="-1" class="site-section" ${account ? '' : 'hidden'}>
      <h2>${clientMode ? 'Saved estimates' : 'Estimate revisions'}</h2>
      ${account
        ? `<div class="actions">${clientMode ? '' : '<button class="primary" id="save-revision">Save estimate revision</button>'}${link(`/designflow/${mode}`, 'Back to projects', 'secondary')}</div>
           ${revisions.length ? `<ul class="record-links">${revisions.map((revision) => `<li>${link(reportPath(revision.id), `Revision ${revision.number} · ${h(revision.createdAt.slice(0, 10))}`)}</li>`).join('')}</ul>` : '<p class="empty-state">No saved revisions yet. Save an estimate to keep a copy of the current quantities and rates.</p>'}`
        : ''}
      <p role="status" id="project-status" class="status-error"></p>
    </section>`;
  const options = {
    project, requirementsOnly: !account, clientMode, onChange: autosave, persist,
    getLibraries: () => store.getLibraries(account ? project.id : undefined),
  };
  if (!clientMode) mountTemplateSave(root.querySelector('#template-tools'), project, store);
  if (account) {
    const dialog = root.querySelector('#backup-dialog');
    root.querySelector('#backup').onclick = () => {
      try {
        persist();
        const text = JSON.stringify(store.backup(project.id));
        dialog.querySelector('textarea').value = text;
        dialog.querySelector('#download-backup').onclick = () => downloadText(text, 'designflow-project.json');
        dialog.querySelector('#close-backup').onclick = () => dialog.close();
        dialog.showModal();
      } catch (issue) { root.querySelector('#save-error').textContent = `Backup unavailable. ${issue.message}`; }
    };
  }
  if (clientMode) {
    mountGuide(root.querySelector('#guide-root'), {
      project, account, getLibraries: options.getLibraries, persist,
      finish() {
        try {
          location.hash = account ? reportPath(store.saveRevision(project.id).id) : '/designflow/sign-in?next=client&claim=yes';
        } catch (issue) {
          const status = root.querySelector('#guide-error');
          status.textContent = describeIssue(project, issue);
          status.focus();
        }
      },
    });
    return;
  }
  root.querySelector('#go-revisions').onclick = () => {
    const versions = root.querySelector('#saved-versions');
    versions.focus();
    versions.scrollIntoView({ block: 'start' });
  };
  let workspace;
  function switchView(sheet) {
    const container = root.querySelector('#room-workspace');
    container.onkeydown = null;
    workspace = (sheet ? mountSheet : mountWorkspace)(container, options);
    root.querySelector('#sheet-view')?.setAttribute('aria-pressed', String(sheet));
    root.querySelector('#room-view')?.setAttribute('aria-pressed', String(!sheet));
  }
  switchView(!clientMode);
  root.querySelector('#sheet-view')?.addEventListener('click', () => switchView(true));
  root.querySelector('#room-view')?.addEventListener('click', () => switchView(false));
  for (const [selector, key, eventName] of [
    ['#project-name', 'name', 'input'], ['#property-type', 'propertyType', 'change'], ['#project-notes', 'notes', 'input'],
  ]) {
    root.querySelector(selector).addEventListener(eventName, (event) => {
      project[key] = event.target.value;
      if (!clientMode && key === 'name') root.querySelector('#project-title').textContent = project.name || 'Untitled project';
      autosave();
    });
  }
  root.querySelector('#save-revision')?.addEventListener('click', () => {
    try {
      persist();
      location.hash = reportPath(store.saveRevision(project.id).id);
    } catch (error) {
      root.querySelector('#project-status').textContent = describeIssue(project, error);
      if (!clientMode && !project.name?.trim()) {
        root.querySelector('.project-details').open = true;
        root.querySelector('#project-name').focus();
      }
      if (error.spaceId) workspace.showIssue(error.spaceId, error.itemId);
    }
  });
}
