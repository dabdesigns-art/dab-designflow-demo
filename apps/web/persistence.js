import { accountFor, can } from './access.js';

const primary = 'dab-designflow-v01';
const restoredPrefix = 'dab-designflow-copy-';
const activeKey = 'dab-designflow-active-copy';
const sessionKey = 'dab-designflow-demo-account';
export const schemaVersion = 1;
export const collections = ['projects', 'revisions', 'enquiries', 'clients', 'quotes', 'activity', 'templates', 'projectLibraries', 'audit'];

export function migrate(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Invalid local dataset.');
  if (state.schemaVersion === undefined) {
    for (const name of collections.slice(3)) if (state[name] === undefined) state[name] = [];
    if (state.libraries?.packages === undefined && Array.isArray(state.libraries?.items)) {
      const itemIds = ['floor', 'light'];
      state.libraries.packages = itemIds.every(key => state.libraries.items.some(item => item.id === key))
        ? [{ id: 'floor-light', name: 'Flooring and lighting', itemIds }] : [];
    }
    state.schemaVersion = schemaVersion;
    state.quoteSequence = highestNumber(state.quotes);
  }
  if (state.schemaVersion !== schemaVersion) throw new Error('Unsupported local data version. Use a compatible release.');
  if (!collections.every(name => Array.isArray(state[name]))
    || !['materials', 'items', 'rates', 'packages'].every(name => Array.isArray(state.libraries?.[name]))
    || !Number.isSafeInteger(state.quoteSequence) || state.quoteSequence < highestNumber(state.quotes)) {
    throw new Error('Incomplete or damaged dataset. Open Business backup to recover a validated copy.');
  }
  return state;
}

function highestNumber(quotes) {
  if (!Array.isArray(quotes)) return 0;
  return quotes.reduce((max, q) => Math.max(max, Number(/^Q-(\d+)$/.exec(q?.number)?.[1] ?? 0)), 0);
}

function load(storage, key) {
  try { return storage.getItem(key); }
  catch { throw new Error('Cannot read browser storage. Check site storage permissions and retry.'); }
}

function save(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    throw new Error('Could not save changes. Check browser storage space and permissions before retrying.');
  }
}

function decode(raw) {
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error('Unreadable local data. The original is untouched. Restore a validated business backup.'); }
  return migrate(parsed);
}

// A read returns a detached unit of work. A single setItem publishes it.
// The source check catches stale sequential writes, not simultaneous cross-tab races.
export function createPersistence({ storage, session, initial, now }) {
  const sources = new WeakMap();
  const account = () => accountFor(load(session, sessionKey));
  const active = () => load(session, activeKey) || '';
  const keyFor = token => token ? restoredPrefix + token : primary;
  const audit = (state, action, target) => {
    const user = account();
    state.audit.push({ at: now(), actor: user?.id ?? 'guest', action, target: target ?? '' });
  };

  function read() {
    const key = keyFor(active());
    const raw = load(storage, key);
    if (raw == null && key !== primary) throw new Error('Restored dataset unavailable. Return to the original dataset.');
    const data = raw == null ? migrate(initial()) : decode(raw);
    sources.set(data, { key, raw });
    return data;
  }

  function write(state, action, target) {
    const source = sources.get(state);
    if (!source || keyFor(active()) !== source.key || load(storage, source.key) !== source.raw) {
      throw new Error('The dataset changed. Reload before saving.');
    }
    if (action) audit(state, action, target);
    save(storage, source.key, JSON.stringify(state));
    sources.delete(state);
  }

  function requireAdmin() {
    if (!can(account(), 'recovery')) throw new Error('Choose the demo administrator account.');
  }

  return {
    read, write, account, requireAdmin, active,
    signIn(id) {
      if (!accountFor(id)) throw new Error('Unknown demo account.');
      save(session, sessionKey, id);
    },
    signOut() { save(session, sessionKey, null); },
    copies() {
      requireAdmin();
      const entries = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(restoredPrefix)) continue;
        const token = key.slice(restoredPrefix.length);
        if (!/^[0-9a-f]{64}$/.test(token)) continue;
        try {
          const record = decode(load(storage, key));
          entries.push({ token, date: record.restoredAt, projects: record.projects.length });
        } catch { entries.push({ token, damaged: true }); }
      }
      return entries;
    },
    select(token) {
      requireAdmin();
      if (token !== '') {
        if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Unknown recovery copy.');
        decode(load(storage, keyFor(token)));
      }
      save(session, activeKey, token || null);
    },
    publish(token, data) {
      requireAdmin();
      const key = keyFor(token);
      if (!/^[0-9a-f]{64}$/.test(token) || load(storage, key) != null) {
        throw new Error('This backup has already been restored. Open the existing copy.');
      }
      data.restoredAt = now();
      audit(data, 'Business backup restored', token.slice(0, 12));
      save(storage, key, JSON.stringify(data));
    },
  };
}
