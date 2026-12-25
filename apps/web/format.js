export function currencyFormatter(currency = 'INR') {
  const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency,
    minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (value) => {
    if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) return '—';
    // Display only. Never feed formatted amounts back to the calculation engine.
    const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
    const paise = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2)) + (fraction[2] >= '5' ? 1n : 0n);
    if (!paise && /[1-9]/.test(fraction)) return (value.startsWith('-') ? '>−' : '<') + formatter.format(0.01);
    return (value.startsWith('-') && paise ? '−' : '') + formatter.formatToParts(paise / 100n)
      .map(part => part.type === 'fraction' ? String(paise % 100n).padStart(2, '0') : part.value).join('');
  };
}

export const displayNote = 'INR amounts are displayed to two decimals. Totals use the original values, so displayed lines may not add up exactly.';

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export const selected = (actual, expected) => actual === expected ? ' selected' : '';
