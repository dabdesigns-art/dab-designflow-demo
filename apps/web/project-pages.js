import { escapeHtml as h } from './format.js';
import { link } from './site-content.js';
import { mountWorkspace } from './workspace.js';
import { describeIssue } from './estimate-draft.js';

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

  if (account && !projectId) {
    const saved = store.listProjects();
    root.innerHTML = pageLead + `
      <div class="site-card stack">
        <h2>Projects in this browser</h2>
        ${saved.length ? `<ul>${saved.map((project) => `<li>${link(projectPath(mode, project.id), h(project.name?.trim() || 'Untitled project'))}</li>`).join('')}</ul>`
          : '<p class="muted">Create a project to get started.</p>'}
        <form id="new-project" class="form-layout">
          <label class="field"><span class="field-label">Project name</span><input name="name" required maxlength="100" placeholder="Demo project"></label>
          <p class="status-error" role="alert"></p>
          <div class="actions"><button class="primary">Create project</button><button type="button" class="secondary" id="sample-project">Open sample project</button></div>
        </form>
      </div>`;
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
    return;
  }

  const project = account ? store.getProject(projectId) : store.getGuest();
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
  root.innerHTML = pageLead + `
    <div class="site-card stack">
      <h2>Project requirements</h2>
      <div class="toolbar">
        <label class="field"><span class="field-label">Project name</span><input id="project-name" value="${h(project.name)}" maxlength="100"></label>
        <label class="field"><span class="field-label">Property type</span><select id="property-type">${['Apartment', 'House', 'Office', 'Retail', 'Other'].map((type) =>
          `<option${type === project.propertyType ? ' selected' : ''}>${type}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span class="field-label">Project notes</span><textarea id="project-notes" maxlength="1000">${h(project.notes)}</textarea></label>
      <p id="save-error" class="status-error" role="alert"></p>
    </div>
    <div id="room-workspace"></div>
    <section class="site-section">
      <h2>${account ? 'Estimate revisions' : 'Continue to your estimate'}</h2>
      ${account
        ? `<div class="actions"><button class="primary" id="save-revision">Save estimate revision</button>${link(`/designflow/${mode}`, 'Back to projects', 'secondary')}</div>
           ${revisions.length ? `<ul>${revisions.map((revision) => `<li>${link(reportPath(revision.id), `Revision ${revision.number} · ${h(revision.createdAt.slice(0, 10))}`)}</li>`).join('')}</ul>` : ''}`
        : '<p>Your guest draft carries over to the demo account you select.</p><button class="primary" id="continue-signin">Sign in to estimate</button>'}
      <p role="status" id="project-status" class="status-error"></p>
    </section>`;
  const workspace = mountWorkspace(root.querySelector('#room-workspace'), {
    project, requirementsOnly: !account, clientMode, onChange: autosave, persist,
    getLibraries: store.getLibraries,
  });
  for (const [selector, key, eventName] of [
    ['#project-name', 'name', 'input'], ['#property-type', 'propertyType', 'change'], ['#project-notes', 'notes', 'input'],
  ]) {
    root.querySelector(selector).addEventListener(eventName, (event) => {
      project[key] = event.target.value;
      autosave();
    });
  }
  root.querySelector('#continue-signin')?.addEventListener('click', () => {
    try {
      persist();
      location.hash = '/designflow/sign-in?next=client&claim=yes';
    } catch (error) {
      root.querySelector('#project-status').textContent = error.message;
    }
  });
  root.querySelector('#save-revision')?.addEventListener('click', () => {
    try {
      persist();
      location.hash = reportPath(store.saveRevision(project.id).id);
    } catch (error) {
      root.querySelector('#project-status').textContent = describeIssue(project, error);
      if (error.spaceId) workspace.showIssue(error.spaceId, error.itemId);
    }
  });
}
