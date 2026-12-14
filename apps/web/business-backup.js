import { accountFor, can } from './access.js';
import { collections, migrate, schemaVersion } from './persistence.js';
import { equal, validateLibraries, validateProject, validateRevisions } from './portable.js';
import { contactDetails, enquiryStatuses, validateDate, verifyDecisions } from './staff-store.js';

const format = 'dab-designflow-business';
const fields = ['schemaVersion', 'quoteSequence', 'libraries', ...collections];
const text = s => typeof s === 'string' && s.trim().length > 0;
const timestamp = s => text(s) && Number.isFinite(Date.parse(s));
const positive = n => Number.isSafeInteger(n) && n > 0;
export const backupLimit = 20_000_000;

function check(valid, message) {
  if (!valid) throw new Error(message);
}

function index(rows, label, key = 'id') {
  const records = new Map();
  for (const row of rows) {
    check(text(row?.[key]) && !records.has(row[key]), `Missing or duplicate ${label} ID.`);
    records.set(row[key], row);
  }
  return records;
}

function validateClients(clients) {
  const seen = new Set();
  for (const client of clients.values()) {
    const contact = contactDetails(client);
    check(text(contact.name) && (contact.email || contact.phone) && positive(client.version), 'Invalid client details.');
    for (const value of [contact.email, contact.phone.replace(/\D/g, '')].filter(Boolean)) {
      check(!seen.has(value), 'Duplicate client email or phone.');
      seen.add(value);
    }
  }
}

function validateLeads(leads, projects, revisions, clients) {
  const requests = new Map();
  const recipients = new Map();
  for (const lead of leads.values()) {
    check(text(lead.topic) && text(lead.message) && timestamp(lead.createdAt)
      && enquiryStatuses.includes(lead.status), 'Invalid enquiry details or status.');
    if (lead.followUp) validateDate(lead.followUp);
    if (lead.contact) contactDetails(lead.contact);
    if (lead.clientId != null) check(clients.has(lead.clientId), 'Missing enquiry client.');
    if (lead.professionalId != null) {
      const project = projects.get(lead.professionalId);
      check(project?.mode === 'professional' && can(accountFor(project.ownerId), 'business'), 'Missing studio BOQ.');
      check(!recipients.has(project.id) || recipients.get(project.id) === lead.clientId, 'Conflicting BOQ clients.');
      recipients.set(project.id, lead.clientId);
    }
    if (!lead.revisionId) continue;
    const purpose = lead.purpose ?? 'quotation';
    const related = requests.get(lead.revisionId) ?? [];
    check(revisions.has(lead.revisionId) && ['quotation', 'consultation'].includes(purpose)
      && related.every(e => (e.purpose ?? 'quotation') !== purpose && e.clientId === lead.clientId
        && e.professionalId === lead.professionalId), 'Duplicate or inconsistent estimate enquiry.');
    related.push(lead);
    requests.set(lead.revisionId, related);
  }
  return recipients;
}

function validateQuotes(quotes, revisions, clients, recipients, activity) {
  const numbers = new Set(), prior = new Map();
  const history = Map.groupBy(activity.filter(a => a.quoteId), a => a.quoteId);
  for (const q of quotes.values()) {
    const rev = revisions.get(q.revisionId);
    const client = clients.get(q.client?.id);
    check(rev?.project.mode === 'professional' && can(accountFor(rev.project.ownerId), 'business')
      && rev.project.id === q.projectId && rev.project.name === q.projectName
      && rev.estimate.subtotal === q.total && rev.project.currency === q.currency, 'Quotation differs from the professional BOQ.');
    check(client && positive(q.client.version) && client.version >= q.client.version
      && (client.version !== q.client.version || equal(q.client, client))
      && (!recipients.has(q.projectId) || recipients.get(q.projectId) === client.id), 'Quotation client mismatch.');
    validateClients([q.client]);
    check(/^Q-\d{4,}$/.test(q.number) && positive(Number(q.number.slice(2))) && text(q.terms)
      && timestamp(q.createdAt) && positive(q.version), 'Invalid quotation details.');
    validateDate(q.validUntil);
    const previous = prior.get(q.projectId);
    if (!previous) {
      const number = Number(q.number.slice(2));
      check(q.version === 1 && !numbers.has(number), 'Duplicate quotation number or invalid first revision.');
      numbers.add(number);
    } else {
      check(previous.number === q.number && previous.version + 1 === q.version && previous.supersededBy === q.id
        && previous.client.id === client.id && previous.status !== 'Accepted', 'Broken quotation revision chain.');
    }
    prior.set(q.projectId, q);
    verifyDecisions(q, history.get(q.id) ?? []);
  }
  for (const latest of prior.values()) check(!latest.supersededBy, 'Missing quotation successor.');
}

export function validateBusiness(data) {
  check(data?.schemaVersion === schemaVersion && Object.keys(data).every(key => fields.includes(key)), 'Unsupported business schema or fields.');
  migrate(data);
  const projects = index(data.projects, 'project');
  const revisions = index(data.revisions, 'revision');
  const grouped = Map.groupBy(data.revisions, r => r.project?.id);
  validateLibraries(data.libraries);
  for (const project of projects.values()) {
    check(accountFor(project.ownerId) && (project.draftVersion === undefined || project.draftVersion === 0
      || positive(project.draftVersion)), 'Invalid project owner or version.');
    validateProject(project, true);
    validateRevisions(project, grouped.get(project.id) ?? []);
  }
  for (const projectId of grouped.keys()) check(projects.has(projectId), 'Revision without a project.');
  for (const [projectId, entry] of index(data.projectLibraries, 'project library', 'projectId')) {
    check(projects.has(projectId), 'Library without a project.');
    validateLibraries(entry.libraries);
  }
  for (const t of index(data.templates, 'template').values()) {
    check(accountFor(t.ownerId) && positive(t.version) && ['project', 'room', 'trade'].includes(t.scope)
      && t.spaces?.some(s => s.items.length), 'Invalid template details.');
    validateProject({ ...t, mode: 'professional' });
  }
  const clients = index(data.clients, 'client');
  validateClients(clients);
  const leads = index(data.enquiries, 'enquiry');
  const recipients = validateLeads(leads, projects, revisions, clients);
  const quotes = index(data.quotes, 'quotation');
  for (const a of data.activity) {
    check(timestamp(a.at) && text(a.actor) && text(a.channel) && text(a.text) && (a.leadId || a.clientId)
      && (!a.leadId || leads.has(a.leadId)) && (!a.clientId || clients.has(a.clientId))
      && (!a.quoteId || quotes.has(a.quoteId)), 'Invalid communication or activity link.');
  }
  validateQuotes(quotes, revisions, clients, recipients, data.activity);
  for (const a of data.audit) {
    check(timestamp(a.at) && (accountFor(a.actor) || a.actor === 'guest') && text(a.action)
      && typeof a.target === 'string', 'Invalid audit event.');
  }
  return data;
}

async function digest(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function counts(data) {
  return { ...Object.fromEntries(collections.map(key => [key, data[key].length])),
    ...Object.fromEntries(['items', 'materials', 'rates', 'packages'].map(key => [key, data.libraries[key].length])) };
}

export async function parseBusinessBackup(source) {
  check(typeof source === 'string' && source.length <= backupLimit, 'Choose a business backup up to 20 MB.');
  let file;
  try { file = JSON.parse(source); }
  catch { throw new Error('Choose a valid JSON business backup.'); }
  check(file?.format === format && file.version === 1 && timestamp(file.createdAt) && file.data,
    'Unsupported file or business backup version. Use project backups in Projects.');
  check(await digest(file.data) === file.checksum, 'Checksum mismatch. Choose an intact copy of the original file.');
  validateBusiness(file.data);
  return file;
}

export function recoveryActions(persistence, now) {
  const { requireAdmin, read, active, copies, select } = persistence;
  return {
    activeCopy: active,
    listCopies: copies,
    openCopy: select,
    recoveryInfo() {
      requireAdmin();
      const state = read();
      return { counts: counts(state), audit: state.audit.slice(-50).reverse() };
    },
    async exportBusiness() {
      requireAdmin();
      const state = read();
      const data = validateBusiness(Object.fromEntries(fields.map(key => [key, state[key]])));
      const checksum = await digest(data);
      requireAdmin();
      return JSON.stringify({ format, version: 1, createdAt: now(), checksum, data });
    },
    async previewBusiness(source) {
      requireAdmin();
      const file = await parseBusinessBackup(source);
      requireAdmin();
      return { createdAt: file.createdAt, token: file.checksum, counts: counts(file.data) };
    },
    async restoreBusiness(source, confirmedToken) {
      requireAdmin();
      const file = await parseBusinessBackup(source);
      check(file.checksum === confirmedToken, 'Validate this file and confirm its preview before restoring.');
      persistence.publish(file.checksum, file.data);
      return file.checksum;
    },
  };
}
