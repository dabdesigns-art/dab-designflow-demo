export function currencyFormatter(currency = 'INR') {
  const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency });
  return (value) => {
    if (value === undefined) return '—';
    const [whole, fraction = ''] = value.split('.');
    return formatter.formatToParts(BigInt(whole))
      .map((part) => part.type === 'fraction' ? fraction.padEnd(2, '0') : part.value).join('');
  };
}

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export const selected = (actual, expected) => actual === expected ? ' selected' : '';
