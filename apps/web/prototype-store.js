import { calculateEstimate, EstimationItemError } from '../../src/estimation/estimate.js';
import { createSampleProject } from './estimate-draft.js';
import { validateLibraryEntry } from './catalogue.js';
import { tradeTotals } from './boq.js';
import { instantiate, projectBackup, restoreCopy, templateFrom } from './portable.js';
import { guideIssue, serviceTotals } from './client-requirements.js';
import { contactDetails, duplicateContact, relatedLeads, staffActions, trackLead } from './staff-store.js';
import { can, canOpen, requireMode } from './access.js';
import { createPersistence } from './persistence.js';
import { recoveryActions } from './business-backup.js';
export { enquiryStatuses } from './staff-store.js';
export { demoAccounts } from './access.js';

const copy = (value) => structuredClone(value);

function seedLibraries() {
  return {
    materials: [
      { id: 'wood', name: 'Engineered timber', specification: 'Demo finish specification' },
      { id: 'lighting', name: 'LED fitting', specification: 'Demo lighting specification' },
    ],
    items: [
      { id: 'floor', name: 'Engineered wood flooring', trade: 'Flooring', materialId: 'wood', kind: 'area', rateId: 'floor-rate' },
      { id: 'trim', name: 'Timber skirting', trade: 'Carpentry', materialId: 'wood', kind: 'linear', rateId: 'trim-rate' },
      { id: 'light', name: 'Ceiling downlights', trade: 'Electrical', materialId: 'lighting', kind: 'count', rateId: 'light-rate' },
      { id: 'setup', name: 'Site mobilisation', trade: 'Preliminaries', materialId: '', kind: 'lumpSum', rateId: 'setup-rate' },
    ],
    rates: [
      { id: 'floor-rate', name: 'Wood floor demo rate', amount: '135', unit: 'ft2' },
      { id: 'trim-rate', name: 'Skirting demo rate', amount: '85', unit: 'ft' },
      { id: 'light-rate', name: 'Downlight demo rate', amount: '850', unit: 'each' },
      { id: 'setup-rate', name: 'Mobilisation demo rate', amount: '500', unit: 'lot' },
    ],
  };
}

export function createDemoStore({ storage, session, id = () => crypto.randomUUID(), now = () => new Date().toISOString() }) {
  const persistence = createPersistence({ storage, session, now,
    initial: () => ({ projects: [], revisions: [], enquiries: [], libraries: seedLibraries(), guest: null }),
  });
  const { read, write, account, signIn, signOut } = persistence;

  function requireAccount() {
    const user = account();
    if (!user) throw new Error('Choose a demo account to continue.');
    return user;
  }

  function requireStaff() {
    if (!can(requireAccount(), 'business')) throw new Error('Choose the demo professional and staff account.');
  }

  function findProject(state, projectId, user = requireAccount()) {
    const entry = state.projects.find((project) => project.id === projectId && canOpen(user, project));
    if (!entry) throw new Error('This project is unavailable to the current demo account.');
    return entry;
  }

  function librariesFor(state, projectId) {
    return state.projectLibraries?.find((entry) => entry.projectId === projectId)?.libraries ?? state.libraries;
  }

  function submittedRevision(state, enquiryId) {
    requireStaff();
    const lead = state.enquiries.find((entry) => entry.id === enquiryId);
    const snapshot = state.revisions.find((entry) => entry.id === lead?.revisionId);
    if (!snapshot) throw new Error('This enquiry has no saved estimate.');
    return snapshot;
  }

  function ownedTemplates(state) {
    const user = requireAccount();
    return (state.templates ?? []).filter((entry) => entry.ownerId === user.id);
  }

  function getTemplate(state, templateId) {
    const entry = ownedTemplates(state).find((template) => template.id === templateId);
    if (!entry) throw new Error('Template unavailable to this account.');
    return entry;
  }

  function writeDraft(state, draft, previous, replace) {
    const version = previous?.draftVersion ?? 0;
    if ((previous && previous.id !== draft.id) || (draft.draftVersion ?? 0) !== version) {
      throw new Error('This draft has changed in another tab. Reload the project before editing again.');
    }
    const next = { ...copy(draft), draftVersion: version + 1 };
    replace(next);
    write(state);
    draft.draftVersion = next.draftVersion;
  }

  function newProject(name, mode, sample = false) {
    const source = sample ? createSampleProject() : { currency: 'INR', spaces: [{ id: id(), name: 'Living room', items: [] }] };
    const spaces = source.spaces.map((space) => ({ name: 'Living room', ...space }));
    if (sample) {
      const trades = ['Flooring', 'Carpentry', 'Electrical'];
      spaces[0].items.forEach((item, index) => { item.trade = trades[index]; });
    }
    return { ...source, spaces, id: id(), name, mode, propertyType: 'Apartment', notes: '' };
  }

  return {
    account,
    ...recoveryActions(persistence, now),
    ...staffActions({ read, write, requireStaff, account, findProject, id, now }),
    signIn, signOut,
    createProject(name, mode, sample) {
      const user = requireAccount();
      const state = read();
      requireMode(user, mode);
      const project = { ...newProject(name, mode, sample), ownerId: user.id };
      state.projects.push(project);
      write(state, 'Project created', project.id);
      return copy(project);
    },
    listProjects() {
      const user = requireAccount();
      return read().projects.filter(project => canOpen(user, project));
    },
    getProject(projectId) { return findProject(read(), projectId); },
    saveProject(project) {
      const state = read();
      const saved = findProject(state, project.id);
      if (project.mode !== saved.mode || project.ownerId !== saved.ownerId) throw new Error('Project identity cannot change.');
      writeDraft(state, project, saved, (next) => {
        state.projects[state.projects.indexOf(saved)] = { ...next, ownerId: saved.ownerId };
      });
    },
    hasGuest() { return Boolean(read().guest); },
    getGuest() {
      const state = read();
      return state.guest ?? newProject('My interior project', 'client');
    },
    saveGuest(project) {
      if (project.mode !== 'client' || project.ownerId) throw new Error('Only a client draft can be saved as a guest.');
      const state = read();
      writeDraft(state, project, state.guest, (next) => { state.guest = next; });
    },
    claimGuest() {
      const user = requireAccount();
      const state = read();
      if (!state.guest) return null;
      if (state.guest.mode !== 'client') throw new Error('Invalid guest draft.');
      const project = { ...state.guest, id: id(), ownerId: user.id };
      state.projects.push(project);
      state.guest = null;
      write(state, 'Guest project claimed', project.id);
      return copy(project);
    },
    saveRevision(projectId) {
      const state = read();
      const project = findProject(state, projectId);
      if (!project.name?.trim()) throw new Error('Enter a project name before saving a revision.');
      if (project.mode === 'client' && project.category) {
        const issue = guideIssue(project);
        if (issue) throw new Error(issue.message);
      }
      if (!project.spaces.some((space) => space.items.length)) throw new Error('Add at least one item before saving a revision.');
      const estimate = calculateEstimate(project);
      for (const space of project.spaces) {
        const unnamed = space.items.find((item) => !item.label?.trim());
        if (unnamed) throw new EstimationItemError(space.id, unnamed.id, new Error('Enter an item name.'));
      }
      const number = state.revisions.filter((revision) => revision.project.id === projectId).length + 1;
      const revision = { id: id(), number, createdAt: now(), project: copy(project), estimate, tradeTotals: tradeTotals(project) };
      if (project.mode === 'client') revision.serviceTotals = serviceTotals(project);
      state.revisions.push(revision);
      write(state, 'Estimate revision saved', revision.id);
      return copy(revision);
    },
    listRevisions(projectId) {
      const state = read();
      findProject(state, projectId);
      return state.revisions.filter((revision) => revision.project.id === projectId).reverse();
    },
    getRevision(revisionId) {
      const state = read();
      const revision = state.revisions.find(({ id }) => id === revisionId);
      if (!revision) throw new Error('Estimate revision unavailable.');
      findProject(state, revision.project.id);
      return revision;
    },
    getLibraries(projectId) {
      const state = read();
      if (projectId) findProject(state, projectId);
      return librariesFor(state, projectId);
    },
    backup(projectId) {
      const state = read();
      const project = findProject(state, projectId);
      return projectBackup(project, librariesFor(state, projectId),
        state.revisions.filter((revision) => revision.project.id === projectId));
    },
    restore(data, name) {
      const state = read();
      const ownerId = requireAccount().id;
      if (state.projects.some((p) => p.ownerId === ownerId && p.name.trim().toLowerCase() === name.trim().toLowerCase())) {
        throw new Error('That project name is in use. Choose a new name for the copy.');
      }
      const { project, libraries, revisions } = restoreCopy(data, name, ownerId, id);
      requireMode(account(), project.mode);
      state.projects.push(project);
      state.revisions.push(...revisions);
      (state.projectLibraries ??= []).push({ projectId: project.id, libraries });
      write(state, 'Project copy restored', project.id);
      return copy(project);
    },
    listTemplates() { return ownedTemplates(read()); },
    getTemplate(templateId) { return getTemplate(read(), templateId); },
    saveTemplate(source, name, { scope, target, existing, sourceScope } = {}) {
      const state = read();
      const ownerId = requireAccount().id;
      requireMode(account(), 'professional');
      const previous = existing && getTemplate(state, existing.id);
      if (previous && previous.version !== existing.version) throw new Error('Template changed. Reopen it before editing.');
      const draft = templateFrom(source, name, scope, target);
      if (ownedTemplates(state).some((t) => t.id !== previous?.id && t.name.toLowerCase() === draft.name.toLowerCase())) {
        throw new Error('Choose a different template name.');
      }
      const next = { ...draft, scope: previous?.scope ?? sourceScope ?? draft.scope, id: previous?.id ?? id(),
        ownerId, version: (previous?.version ?? 0) + 1 };
      if (previous) state.templates[state.templates.indexOf(previous)] = next;
      else (state.templates ??= []).push(next);
      write(state, 'Template saved', next.id);
      return copy(next);
    },
    createFromTemplate(templateId, name) {
      const state = read();
      const template = getTemplate(state, templateId);
      requireMode(account(), 'professional');
      if (!name.trim()) throw new Error('Enter a name for the new project.');
      const project = { ...newProject(name.trim(), 'professional'), ...instantiate(template, id), ownerId: requireAccount().id };
      state.projects.push(project);
      write(state, 'Project from template', project.id);
      return copy(project);
    },
    saveLibraryEntry(library, entry) {
      requireStaff();
      const state = read();
      if (!Object.hasOwn(state.libraries, library)) throw new Error('Unknown library.');
      const entries = state.libraries[library];
      const index = entries.findIndex(({ id }) => id === entry.id);
      const previous = entries[index];
      const saved = { ...previous, ...entry, id: entry.id || id() };
      if (library === 'rates' && previous && previous.unit !== saved.unit) {
        // A value for the old unit cannot be reused implicitly.
        saved.amount = entry.amount;
      }
      validateLibraryEntry(state.libraries, library, saved);
      if (index === -1) entries.push(saved);
      else entries[index] = saved;
      write(state, 'Library updated', saved.id);
    },
    recordEnquiry({ topic, message, revisionId, purpose = 'quotation', contact = {}, clientId }) {
      const state = read();
      if (clientId) {
        requireStaff();
        if (revisionId || !state.clients?.some(c => c.id === clientId)) throw new Error('Choose an existing client.');
        contact = state.clients.find(c => c.id === clientId);
      }
      contact = contactDetails(contact);
      if (!topic?.trim() || !message?.trim()) throw new Error('Enter a topic and a message.');
      const revision = revisionId && state.revisions.find(({ id }) => id === revisionId);
      if (revisionId && !revision) throw new Error('Estimate revision unavailable.');
      if (revision) findProject(state, revision.project.id);
      if (!['quotation', 'consultation'].includes(purpose)) throw new Error('Choose a request type.');
      const previous = !revision ? duplicateContact(state.enquiries, topic, message, contact) : state.enquiries.find((entry) =>
        entry.revisionId === revision.id && (entry.purpose ?? 'quotation') === purpose);
      if (previous) return { id: previous.id, duplicate: true };
      const related = revision && state.enquiries.find((entry) => entry.revisionId === revision.id && (entry.professionalId || entry.clientId));
      clientId ||= related?.clientId;
      const entry = {
        id: id(), topic, message, revisionId: revision?.id ?? null, purpose: revision ? purpose : 'contact',
        createdAt: now(), status: 'New',
        ...(related?.professionalId ? { professionalId: related.professionalId } : {}),
        ...(clientId ? { clientId } : {}), ...(!revision ? { contact } : {}),
      };
      state.enquiries.push(entry);
      write(state, 'Enquiry recorded', entry.id);
      return { id: entry.id, duplicate: false };
    },
    getEnquiryRevision(enquiryId) {
      return submittedRevision(read(), enquiryId);
    },
    convertEnquiry(enquiryId, name) {
      requireStaff();
      const state = read();
      const lead = state.enquiries.find(e => e.id === enquiryId);
      if (!lead) throw new Error('Enquiry unavailable.');
      const related = relatedLeads(state, lead);
      const linked = related.find((entry) => entry.professionalId);
      if (linked) return findProject(state, linked.professionalId);
      const revision = lead.revisionId && submittedRevision(state, enquiryId);
      if (!revision && (!lead.clientId || !name?.trim())) throw new Error('Link a client and enter a project name first.');
      const project = revision ? copy(revision.project) : newProject(name.trim(), 'professional');
      Object.assign(project, {
        id: id(), ownerId: account().id, mode: 'professional', draftVersion: 0,
        name: revision ? `${project.name} · Review ${revision.number}` : project.name,
      });
      delete project.step;
      for (const room of project.spaces) for (const item of room.items) delete item.useRoomSize;
      state.projects.push(project);
      for (const entry of related) {
        entry.professionalId = project.id;
        if (entry.status !== 'Closed') entry.status = 'BOQ in progress';
        trackLead(state, entry, account(), now(), `Professional BOQ created · ${project.name}`);
      }
      write(state, 'Enquiry converted', enquiryId);
      return copy(project);
    },
    listEnquiries() {
      requireStaff();
      return read().enquiries.reverse();
    },
  };
}
