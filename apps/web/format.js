// Calendar dates are already business days. Only instants need a time zone.
const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function indiaParts(value) {
  return Object.fromEntries(indiaClock.formatToParts(new Date(value)).map(p => [p.type, p.value]));
}

export function indiaDay(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const { year, month, day } = indiaParts(value);
  return `${year}-${month}-${day}`;
}

export function displayDate(value) {
  return value ? indiaDay(value).split('-').reverse().join('-') : '';
}

export function displayTime(value) {
  if (!value) return '';
  const { year, month, day, hour, minute, second } = indiaParts(value);
  return `${day}-${month}-${year} ${hour}:${minute}:${second} IST`;
}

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

export const countNoun = (count, noun) => /^0*1(?:\.0+)?$/.test(String(count)) ? noun : noun + 's';
export const counted = (count, noun) => `${count} ${countNoun(count, noun)}`;

export const printHelp = '<small class="print-help no-print">In Edge, select Save as PDF and A4 portrait. Under More settings, turn off Headers and footers. For Microsoft Print to PDF, also check the printer paper size and portrait orientation. Check the preview before saving.</small>';

export function printReference(revision, quotation = '') {
  const project = revision.project.name || 'Untitled project';
  return `<div class="print-reference" aria-hidden="true"><span>${escapeHtml(project)}</span>
    <strong>${quotation ? escapeHtml(quotation) + ' · ' : ''}Revision ${escapeHtml(revision.number)}</strong></div>`;
}
