export const demoAccounts = Object.freeze([
  { id: 'demo-client', name: 'Demo client', role: 'client' },
  { id: 'demo-designer', name: 'Demo independent professional', role: 'professional' },
  { id: 'demo-professional', name: 'Demo professional and staff', role: 'staff' },
  { id: 'demo-admin', name: 'Demo administrator', role: 'administrator' },
].map(Object.freeze));

const permissions = {
  client: ['client'],
  professional: ['client', 'professional'],
  staff: ['client', 'professional', 'business'],
  administrator: ['client', 'professional', 'business', 'recovery'],
};

export const accountFor = id => demoAccounts.find(user => user.id === id) ?? null;
export const can = (user, permission) => permissions[user?.role]?.includes(permission) ?? false;

// Navigation only. The store and API still authorize the requested record.
export function landingPage(user, requested, connected = false) {
  const admin = connected ? 'users' : 'backup';
  if (requested === 'client' || requested === 'professional') {
    if (can(user, requested)) return requested;
  }
  if (requested === admin && can(user, 'recovery')) return admin;
  if (can(user, 'business') && (['staff', 'libraries', 'quotations'].includes(requested)
      || (!connected && ['clients', 'enquiries'].includes(requested)))) return requested;
  if (can(user, 'recovery')) return admin;
  if (can(user, 'business')) return 'staff';
  return can(user, 'professional') ? 'professional' : 'client';
}

export function canOpen(user, project) {
  if (!user) return false;
  if (user.id === project.ownerId) return true;
  // Only studio BOQs are shared between the staff and administrator demo roles.
  return project.mode === 'professional' && can(user, 'business') && can(accountFor(project.ownerId), 'business');
}

export function requireMode(user, mode) {
  if (!['client', 'professional'].includes(mode) || !can(user, mode)) {
    throw new Error('Choose a professional, staff or administrator account for this workspace.');
  }
}
