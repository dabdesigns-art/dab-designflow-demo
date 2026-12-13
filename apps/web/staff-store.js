import { calculateEstimate } from '../../src/estimation/estimate.js';
import { combineAmounts } from './revisions.js';
import { equal } from './portable.js';

export const enquiryStatuses = ['New', 'In review', 'Consultation planned', 'BOQ in progress', 'Awaiting client', 'Closed'];
export const channels = ['Internal note', 'Call', 'Email', 'Meeting', 'Message'];
const transitions = {
  Draft: ['Approved', 'Withdrawn'], Approved: ['Issued', 'Withdrawn'],
  Issued: ['Accepted', 'Declined', 'Withdrawn'],
};

export function localDay(timestamp) {
  const d = new Date(timestamp);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function validateDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Choose a valid calendar date.');
}

export function quoteStatus(q, today) {
  if (q.supersededBy) return 'Superseded';
  return transitions[q.status] && q.validUntil < today ? 'Expired' : q.status;
}

export function quoteActions(q, today) {
  return transitions[quoteStatus(q, today)] ?? [];
}

// Phase 5 recorded the decision in the activity text. New entries carry the status too.
export function verifyDecisions(q, events) {
  let previous, approval, issue;
  for (const event of events) {
    const status = event.status ?? event.text.split(' · ').at(-1);
    if ((previous ? !transitions[previous]?.includes(status) : status !== 'Draft')
      || event.clientId !== q.client.id || event.channel !== 'Quotation'
      || event.text !== `${q.number} · R${q.version} · ${status}`) {
      throw new Error('Invalid quotation status history.');
    }
    if (status === 'Approved') approval = event;
    if (status === 'Issued') issue = event;
    previous = status;
  }
  if (!previous || previous !== q.status || (q.status === 'Accepted' && q.supersededBy)) {
    throw new Error('The quotation conflicts with recorded decisions. Check the backup before continuing.');
  }
  const validTime = (value, start, end) => Date.parse(value) >= Date.parse(start) && Date.parse(value) <= Date.parse(end);
  if (approval ? approval.actor !== q.approvedBy || !validTime(q.approvedAt, q.createdAt, approval.at)
    : q.approvedAt || q.approvedBy) throw new Error('Missing or inconsistent quotation approval.');
  if (issue ? !validTime(q.issuedAt, q.approvedAt, issue.at) : q.issuedAt) throw new Error('Invalid quotation issue history.');
}

export function dashboard({ leads, quotes, today }) {
  const open = leads.filter(e => e.status !== 'Closed');
  const due = open.filter(e => e.followUp && e.followUp <= today).sort((a, b) => a.followUp.localeCompare(b.followUp));
  const current = quotes.filter(q => !q.supersededBy);
  const review = current.filter(q => quoteStatus(q, today) === 'Draft');
  const values = status => [...Map.groupBy(current.filter(q => quoteStatus(q, today) === status), q => q.currency)]
    .map(([currency, group]) => ({ currency, total: combineAmounts(group.map(q => q.total)) }));
  return { open, due, review, issued: values('Issued'), accepted: values('Accepted') };
}

function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Enter ${name}.`);
  return value.trim();
}

export function contactDetails({ name = '', email = '', phone = '' }) {
  const contact = { name: name.trim(), email: email.trim().toLowerCase(), phone: phone.trim() };
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw new Error('Check the email address.');
  if (contact.phone && (!/^\+?[\d ()-]+$/.test(contact.phone) || !/^\d{7,15}$/.test(digits(contact.phone)))) {
    throw new Error('Enter a phone number with 7 to 15 digits.');
  }
  return contact;
}

const digits = (s = '') => s.replace(/\D/g, '');
const key = s => s.trim().replace(/\s+/g, ' ').toLowerCase();
const sameContact = (a, b) => (a.email && a.email === b.email)
  || (a.phone && digits(a.phone) === digits(b.phone));

export function duplicateContact(leads, topic, message, contact) {
  return leads.find(e => !e.revisionId && e.status !== 'Closed' && key(e.topic) === key(topic)
    && key(e.message) === key(message) && (sameContact(contact, e.contact ?? {})
      || (!contact.phone && !contact.email && !e.contact?.phone && !e.contact?.email
          && key(contact.name) === key(e.contact?.name ?? ''))));
}

function find(records, id, label) {
  const record = records.find(row => row.id === id);
  if (!record) throw new Error(`${label} unavailable. Refresh and try again.`);
  return record;
}

export function relatedLeads(state, lead) {
  return lead.revisionId ? state.enquiries.filter(e => e.revisionId === lead.revisionId) : [lead];
}

export function activity(state, actor, at, data) {
  (state.activity ??= []).push({ ...data, at, actor: actor.name });
}

export function trackLead(state, entry, actor, at, text) {
  entry.version = (entry.version ?? 0) + 1;
  activity(state, actor, at, { leadId: entry.id, text, channel: 'Enquiry' });
}

// Business records live alongside projects, outside portable project backups.
export function staffActions({ read, write, requireStaff, account, findProject, id, now }) {
  function open() {
    requireStaff();
    const state = read();
    state.clients ??= [];
    state.quotes ??= [];
    state.activity ??= [];
    return state;
  }

  function saveContact(state, fields, existing) {
    const details = contactDetails(fields);
    required(details.name, 'a client name');
    if (!details.email && !details.phone) throw new Error('Enter a fictional email address or phone number.');
    if (state.clients.some(c => c.id !== existing?.id && sameContact(details, c))) {
      throw new Error('That email or phone already belongs to a client. Select the existing record.');
    }
    const client = existing ?? { id: id(), version: 0 };
    Object.assign(client, details);
    client.version++;
    if (!existing) state.clients.push(client);
    activity(state, account(), now(), { clientId: client.id, channel: 'Client', text: existing ? 'Contact updated' : 'Client created' });
    return client;
  }

  function source(state, revisionId) {
    const revision = find(state.revisions, revisionId, 'BOQ revision');
    const project = findProject(state, revision.project.id);
    if (project.mode !== 'professional' || revision.project.mode !== 'professional') {
      throw new Error('Save a professional BOQ revision before creating a quotation.');
    }
    const estimate = calculateEstimate(revision.project);
    if (!equal(estimate, revision.estimate) || !estimate.spaces.some(s => s.lines.length)) {
      throw new Error('The saved BOQ does not match the calculation. Review and save a new BOQ revision.');
    }
    return revision;
  }

  function logQuote(state, quote) {
    activity(state, account(), now(), { clientId: quote.client.id, quoteId: quote.id,
      channel: 'Quotation', status: quote.status, text: `${quote.number} · R${quote.version} · ${quote.status}` });
  }

  return {
    staffData() {
      const state = open();
      return { today: localDay(now()), clients: state.clients, leads: state.enquiries.reverse(),
        quotes: state.quotes.reverse(), history: state.activity.reverse() };
    },
    saveClient(fields, previous) {
      const state = open();
      const client = previous && find(state.clients, previous.id, 'Client');
      if (client && previous.version !== client.version) throw new Error('Client changed. Reopen before editing.');
      const saved = saveContact(state, fields, client);
      write(state, 'Client saved', saved.id);
      return saved;
    },
    linkClient(leadId, fields) {
      const state = open();
      const lead = find(state.enquiries, leadId, 'Enquiry');
      const related = relatedLeads(state, lead);
      const client = fields.clientId ? find(state.clients, fields.clientId, 'Client') : saveContact(state, fields);
      if (related.some(e => e.clientId && e.clientId !== client.id)
        || state.quotes.some(q => q.projectId === lead.professionalId && q.client.id !== client.id)) {
        throw new Error('This enquiry or BOQ is already linked to another client.');
      }
      for (const entry of related) {
        if (entry.clientId) continue;
        entry.clientId = client.id;
        trackLead(state, entry, account(), now(), `Linked to ${client.name}`);
      }
      write(state, 'Client linked', lead.id);
      return client;
    },
    updateEnquiry(leadId, status, { followUp, version } = {}) {
      const state = open();
      const lead = find(state.enquiries, leadId, 'Enquiry');
      if (!enquiryStatuses.includes(status)) throw new Error('Unknown enquiry status.');
      if (version !== undefined && version !== (lead.version ?? 0)) throw new Error('Enquiry changed. Reopen before editing.');
      if (followUp) validateDate(followUp);
      lead.status = status;
      lead.followUp = followUp ?? lead.followUp ?? '';
      trackLead(state, lead, account(), now(), `${status} · ${lead.followUp ? 'Follow up ' + lead.followUp : 'No follow-up'}`);
      write(state, 'Enquiry updated', lead.id);
    },
    addActivity({ clientId, leadId, channel, text }) {
      const state = open();
      if (!channels.includes(channel)) throw new Error('Choose a communication type.');
      if (leadId) find(state.enquiries, leadId, 'Enquiry');
      else find(state.clients, clientId, 'Client');
      activity(state, account(), now(), { ...(leadId ? { leadId } : { clientId }), channel,
        text: required(text, 'a note or summary') });
      write(state, 'Activity logged', leadId || clientId);
    },
    createQuote({ revisionId, clientId, terms, validUntil, previousId, clientVersion }) {
      const state = open();
      const revision = source(state, revisionId);
      const { project, estimate } = revision;
      const client = find(state.clients, clientId, 'Client');
      if (clientVersion !== undefined && clientVersion !== client.version) throw new Error('Client changed. Reopen the form.');
      const at = now();
      validateDate(validUntil);
      if (validUntil < localDay(at)) throw new Error('Validity cannot end in the past.');
      terms = required(terms, 'quotation terms');
      const previous = state.quotes.find(q => q.projectId === project.id && !q.supersededBy);
      if (state.enquiries.some(e => e.professionalId === project.id && !e.clientId)) throw new Error('Link the enquiry to a client first.');
      if (previous?.id !== previousId) throw new Error('Quotation changed. Open its latest revision.');
      if ((previous && previous.client.id !== client.id)
          || state.enquiries.some(e => e.professionalId === project.id && e.clientId && e.clientId !== client.id)) {
        throw new Error('Choose the client linked to this BOQ.');
      }
      if (previous) {
        verifyDecisions(previous, state.activity.filter(entry => entry.quoteId === previous.id));
        const status = quoteStatus(previous, localDay(at));
        if (['Issued', 'Accepted'].includes(status)) throw new Error('Withdraw an active issue first. Accepted quotations are locked.');
        if (previous.revisionId === revisionId && previous.terms === terms && previous.validUntil === validUntil
          && previous.client.version === client.version) throw new Error('This quotation already exists. Change the BOQ, terms or validity.');
      }
      if (!previous) {
        state.quoteSequence++;
        if (!Number.isSafeInteger(state.quoteSequence)) throw new Error('Quotation counter exhausted.');
      }
      const quote = { id: id(), number: previous?.number ?? `Q-${String(state.quoteSequence).padStart(4, '0')}`,
        version: (previous?.version ?? 0) + 1, createdAt: at, status: 'Draft', client: { ...client },
        revisionId, projectId: project.id, projectName: project.name, currency: project.currency,
        total: estimate.subtotal, terms, validUntil };
      if (previous) previous.supersededBy = quote.id;
      state.quotes.push(quote);
      logQuote(state, quote);
      write(state, 'Quotation drafted', quote.id);
      return quote;
    },
    changeQuote(quoteId, status, reviewed = false, expectedStatus) {
      const state = open();
      const q = find(state.quotes, quoteId, 'Quotation');
      verifyDecisions(q, state.activity.filter(entry => entry.quoteId === q.id));
      const at = now();
      if (expectedStatus && q.status !== expectedStatus) throw new Error('Status changed. Reload before recording a decision.');
      if (!quoteActions(q, localDay(at)).includes(status)) throw new Error('Action unavailable. Review the current status and validity.');
      if (status === 'Approved') {
        if (reviewed !== true) throw new Error('Confirm your review of the quotation first.');
        q.approvedBy = account().name;
        q.approvedAt = at;
      }
      if (['Approved', 'Issued', 'Accepted'].includes(status)) {
        const revision = source(state, q.revisionId);
        if (revision.estimate.subtotal !== q.total || revision.project.id !== q.projectId) throw new Error('Quotation total or source changed.');
        if (status !== 'Accepted' && find(state.clients, q.client.id, 'Client').version !== q.client.version) {
          throw new Error('Client details changed. Create a new quotation revision.');
        }
      }
      if (status === 'Issued') q.issuedAt = at;
      q.status = status;
      logQuote(state, q);
      write(state, 'Quotation ' + status.toLowerCase(), q.id);
      return q;
    },
  };
}
