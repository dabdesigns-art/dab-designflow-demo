import { calculateEstimate } from '../../src/estimation/estimate.js';
import { createSampleProject } from './estimate-draft.js';

export const demoAccounts = Object.freeze([
  Object.freeze({ id: 'demo-client', name: 'Demo client', role: 'client' }),
  Object.freeze({ id: 'demo-professional', name: 'Demo professional and staff', role: 'staff' }),
]);

const storageKey = 'dab-designflow-v01';
const sessionKey = 'dab-designflow-demo-account';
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
  function read() {
    const saved = storage.getItem(storageKey);
    return saved ? JSON.parse(saved) : { projects: [], revisions: [], enquiries: [], libraries: seedLibraries(), guest: null };
  }

  function write(state) {
    storage.setItem(storageKey, JSON.stringify(state));
  }

  function account() {
    return demoAccounts.find(({ id }) => id === session.getItem(sessionKey)) ?? null;
  }

  function requireAccount() {
    const user = account();
    if (!user) throw new Error('Choose a demo account to continue.');
    return user;
  }

  function requireStaff() {
    if (requireAccount().role !== 'staff') throw new Error('Choose the demo professional and staff account.');
  }

  function findProject(state, projectId, user = requireAccount()) {
    const entry = state.projects.find((project) => project.id === projectId && project.ownerId === user.id);
    if (!entry) throw new Error('This project is unavailable to the current demo account.');
    return entry;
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
    signIn(accountId) {
      if (!demoAccounts.some((entry) => entry.id === accountId)) throw new Error('Unknown demo account.');
      session.setItem(sessionKey, accountId);
    },
    signOut() { session.removeItem(sessionKey); },
    createProject(name, mode, sample) {
      const user = requireAccount();
      const state = read();
      const project = { ...newProject(name, mode, sample), ownerId: user.id };
      state.projects.push(project);
      write(state);
      return copy(project);
    },
    listProjects() {
      const user = requireAccount();
      return read().projects.filter(({ ownerId }) => ownerId === user.id);
    },
    getProject(projectId) { return findProject(read(), projectId); },
    saveProject(project) {
      const state = read();
      const saved = findProject(state, project.id);
      state.projects[state.projects.indexOf(saved)] = { ...copy(project), ownerId: saved.ownerId };
      write(state);
    },
    getGuest() {
      const state = read();
      return state.guest ?? newProject('Sample residential project', 'client');
    },
    saveGuest(project) {
      const state = read();
      state.guest = copy(project);
      write(state);
    },
    claimGuest() {
      const user = requireAccount();
      const state = read();
      if (!state.guest) return null;
      const project = { ...state.guest, id: id(), ownerId: user.id };
      state.projects.push(project);
      state.guest = null;
      write(state);
      return copy(project);
    },
    saveRevision(projectId) {
      const state = read();
      const project = findProject(state, projectId);
      if (!project.spaces.some((space) => space.items.length)) throw new Error('Add at least one item before saving a revision.');
      const estimate = calculateEstimate(project);
      const number = state.revisions.filter((revision) => revision.project.id === projectId).length + 1;
      const revision = { id: id(), number, createdAt: now(), project: copy(project), estimate };
      state.revisions.push(revision);
      write(state);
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
    getLibraries() { return read().libraries; },
    saveLibraryEntry(library, entry) {
      requireStaff();
      const state = read();
      if (!Object.hasOwn(state.libraries, library)) throw new Error('Unknown library.');
      const entries = state.libraries[library];
      const saved = { ...entry, id: entry.id || id() };
      const index = entries.findIndex(({ id }) => id === saved.id);
      if (index === -1) entries.push(saved);
      else entries[index] = saved;
      write(state);
    },
    recordEnquiry({ topic, message, revisionId }) {
      const state = read();
      const revision = revisionId && state.revisions.find(({ id }) => id === revisionId);
      if (revisionId && !revision) throw new Error('Estimate revision unavailable.');
      if (revision) findProject(state, revision.project.id);
      state.enquiries.push({
        id: id(), topic, message, revisionId: revision?.id ?? null, createdAt: now(), status: 'New',
      });
      write(state);
    },
    listEnquiries() {
      requireStaff();
      return read().enquiries.reverse();
    },
    updateEnquiry(enquiryId, status) {
      requireStaff();
      if (!['New', 'In review', 'Closed'].includes(status)) throw new Error('Unknown enquiry status.');
      const state = read();
      const enquiry = state.enquiries.find(({ id }) => id === enquiryId);
      if (!enquiry) throw new Error('Enquiry unavailable.');
      enquiry.status = status;
      write(state);
    },
  };
}
