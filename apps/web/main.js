import { escapeHtml as h } from './format.js';
import { renderContact } from './lead-pages.js';
import { renderStaff } from './staff-pages.js';
import { renderLibrary } from './library-page.js';
import { projectPath, renderProjectPage } from './project-pages.js';
import { createDemoStore, demoAccounts } from './prototype-store.js';
import { renderReport } from './report.js';
import { link, readRoute } from './site-content.js';
import { designFlowIntro, renderPublicPage } from './site.js';
import { renderShell, closeMenuOnEscape, finishRoute } from './branding.js';
import { can, landingPage } from './access.js';
import { renderRecovery } from './recovery-page.js';

// Resolve storage lazily so denied access can show a useful recovery message.
const browserStorage = name => ({
  getItem: key => window[name].getItem(key), setItem: (key, value) => window[name].setItem(key, value),
  removeItem: key => window[name].removeItem(key), key: index => window[name].key(index),
  get length() { return window[name].length; },
});
const store = createDemoStore({ storage: browserStorage('localStorage'), session: browserStorage('sessionStorage') });
const main = document.querySelector('#main-content');
const flow = '/designflow';

function workspaceNav(path) {
  const account = store.account();
  const links = [['', 'DesignFlow'], ['/client', 'Client Workspace'], ['/professional', 'Professional Workspace']];
  if (can(account, 'business')) links.push(['/libraries', 'Libraries'], ['/staff', 'Staff dashboard'], ['/enquiries', 'Enquiries']);
  if (can(account, 'recovery')) links.push(['/backup', 'Business backup']);
  return `<nav class="flow-nav no-print" id="workspace-links" aria-label="DesignFlow navigation">
    ${links.map(([suffix, name]) =>
      `<a href="#${flow}${suffix}"${path === flow + suffix ? ' aria-current="page"' : ''}>${name}</a>`).join('')}
    ${account ? `<span class="actions muted">${h(account.role === 'staff' ? 'Demo staff' : account.name)}<button class="secondary" id="sign-out">Sign out</button></span>`
      : link(`${flow}/sign-in`, 'Demo sign-in')}
  </nav>`;
}

function renderEntry(root) {
  const account = store.account();
  const card = (tag, title, copy, page, label) => `<section class="site-card">
    <small class="project-label">${tag}</small><h2>${title}</h2><p>${copy}</p>
    <div class="actions">${link(flow + '/' + page, label, 'primary')}</div></section>`;
  const business = can(account, 'business');
  root.innerHTML = `${designFlowIntro()}
    <div class="dashboard-grid workspace-choices">
      ${card('Plan', 'Client Workspace', 'Describe the property, choose rooms and compare materials. Guests can prepare a brief before signing in for an estimate.', 'client', account ? 'Open client projects' : 'Start client requirements')}
      ${card('Estimate', 'Professional Workspace', 'Measure in feet and inches or metric units. Prepare a BOQ, compare revisions and export reports.', 'professional', 'Open professional workspace')}
      ${business ? card('Studio', 'Staff dashboard', 'Follow up on enquiries, manage clients and review quotations.', 'staff', 'Open staff dashboard') : ''}
    </div>
    <section class="site-section stack"><h2>How estimates work</h2>
      <ol class="workflow-steps"><li>Enter measurements and select services.</li><li>Save a revision to keep its quantities and rates.</li><li>Request a review for a detailed quotation.</li></ol>
      <div class="actions">${business ? link(flow + '/libraries', 'Manage libraries', 'secondary') : link(flow + '/staff', 'Staff dashboard', 'secondary')}</div>
    </section>
    <p class="prototype-note">Local prototype v0.2. Use synthetic data only. Projects, rates and enquiries stay in this browser. Demo accounts do not provide server security.</p>`;
}

function renderSignIn(root, params, evaluator = false) {
  const next = evaluator ? 'backup' : params.get('next');
  const labels = { client: 'Client', professional: 'Professional', staff: 'Staff' };
  const admin = demoAccounts.find(account => account.role === 'administrator');
  const descriptions = { client: 'Personal client projects and indicative estimates.',
    professional: 'Own BOQs, templates and reports. No staff records.',
    staff: 'Studio BOQs, libraries, enquiries and quotations.' };
  root.innerHTML = evaluator ? `<div class="page-lead"><h1>Internal demo evaluation</h1>
    <p>Synthetic administrator for local audit and backup testing only. This does not grant connected access.</p>
    <p role="alert" class="status-error"></p>
    <button class="secondary" data-account="${admin.id}">Continue as demo administrator</button></div>`
    : `<div class="page-lead"><h1>Demo sign-in</h1><p>Choose a fictional role. These local controls do not provide server-side security.</p></div>
    <p role="alert" class="status-error"></p>
    <div class="dashboard-grid">${demoAccounts.filter(({role}) => Object.hasOwn(labels, role)).map(({ id, role }) => `
      <section class="site-card"><h2>${labels[role]}</h2><p>${descriptions[role]}</p>
      <div class="actions"><button class="primary" data-account="${id}">Continue as ${labels[role]}</button></div></section>`).join('')}</div>`;
  for (const button of root.querySelectorAll('[data-account]')) {
    button.addEventListener('click', () => {
      try {
        store.signIn(button.dataset.account);
        const claimed = next === 'client' && params.get('claim') === 'yes' ? store.claimGuest() : null;
        const destination = landingPage(store.account(), next);
        location.hash = claimed ? projectPath('client', claimed.id) : `${flow}/${destination}`;
      } catch (error) { root.querySelector('[role=alert]').textContent = error.message; }
    });
  }
}

function renderFlow(path, params) {
  main.innerHTML = (store.activeCopy() ? '<p class="project-label no-print">Recovery copy · This tab only · Switch in Business backup</p>' : '')
    + workspaceNav(path) + '<div id="flow-content"></div>';
  main.querySelector('#sign-out')?.addEventListener('click', () => {
    try { store.signOut(); }
    catch (error) { main.insertAdjacentHTML('afterbegin', `<p role="alert">${h(error.message)}</p>`); return; }
    if (location.hash === '#/designflow') render();
    else location.hash = flow;
  });
  const root = main.querySelector('#flow-content');
  switch (path) {
    case flow: renderEntry(root); break;
    case `${flow}/sign-in`: renderSignIn(root, params); break;
    case `${flow}/evaluator`: renderSignIn(root, params, true); break;
    case `${flow}/client`:
    case `${flow}/professional`:
      renderProjectPage(root, { store, mode: path === `${flow}/client` ? 'client' : 'professional', projectId: params.get('project') });
      break;
    case `${flow}/report`: renderReport(root, store, params.get('revision')); break;
    case `${flow}/backup`:
      if (can(store.account(), 'recovery')) renderRecovery(root, store, render);
      else root.innerHTML = '<h1>Access restricted</h1><p>Business backup is not available to this role.</p>'
        + link(flow, 'Return to DesignFlow', 'secondary');
      break;
    case `${flow}/libraries`:
    case `${flow}/staff`:
    case `${flow}/clients`:
    case `${flow}/quotations`:
    case `${flow}/enquiries`:
      if (!can(store.account(), 'business')) {
        root.innerHTML = '<h1>Demo staff access</h1><p>Choose Staff to continue.</p>'
          + link(`${flow}/sign-in?next=${path.split('/').at(-1)}`, 'Choose demo account', 'primary');
      } else if (path.endsWith('/libraries')) {
        renderLibrary(root, store, params.get('library'), params.get('entry'), render);
        if (params.has('new')) root.querySelector('form h2').dataset.routeFocus = '';
      } else {
        renderStaff(root, store, path.split('/').at(-1), params);
      }
      break;
    default: renderMissing(root);
  }
}

function renderMissing(root) {
  root.innerHTML = '<h1>Page unavailable</h1>' + link('/', 'Return home', 'primary');
}

function render(navigated=false) {
  const { path, params } = readRoute(location.hash.startsWith('#/') ? location.hash : '#' + location.pathname + location.search);
  renderShell(path);
  main.className = path === '/' ? '' : 'site-frame site-page';
  try {
    if (path === flow || path.startsWith(`${flow}/`)) renderFlow(path, params);
    else if (path === '/contact') renderContact(main, store, params);
    else {
      const page = renderPublicPage(path, params);
      if (page) main.innerHTML = page;
      else renderMissing(main);
    }
  } catch (error) {
    main.innerHTML = `<h1>Unable to open this page</h1><p>${h(error.message)}</p>${link(flow, 'Return to DesignFlow', 'primary')} ${link(flow + '/backup', 'Business backup', 'secondary')}`;
  }
  finishRoute(main,path,navigated);
}

document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
});
document.addEventListener('keydown', closeMenuOnEscape);
window.addEventListener('hashchange', () => render(true));
render();
