import { currencyFormatter, displayNote, displayDate, escapeHtml as h, printReference } from './format.js';
import { clientMeasurementText as measurementText, clientUnitLabel } from './item-editor.js';
import { combineAmounts, reportRows } from './revisions.js';
import { projectDescription } from './client-guide.js';
import { brandLogo } from './branding.js';

export function clientReport(revision) {
  const { project, estimate } = revision;
  const rooms = reportRows(revision);
  const money = currencyFormatter(project.currency);
  const services = revision.serviceTotals ?? [...Map.groupBy(rooms.flatMap((room) => room.lines), (line) => line.name)]
    .map(([name, lines]) => ({ name, subtotal: combineAmounts(lines.map((line) => line.amount)) }));
  const cost = (name, value) => `<div class="cost-row"><span>${h(name)}</span><strong>${h(money(value))}</strong></div>`;
  return `<div class="client-report stack">
    ${printReference(revision)}
    <header>${brandLogo('report')}<p class="project-label">DAB Designs · DesignFlow / Indicative estimate</p>
      <h1>${h(project.name)}</h1><p>${h(projectDescription(project))}</p><p>${h(project.notes)}</p>
      <small>Revision ${h(revision.number)} · ${h(displayDate(revision.createdAt))} · ${h(project.currency)}</small></header>
    <div class="client-total site-card">${cost('Estimated total', estimate.subtotal)}
      <p>Demonstration rates only. This is an indicative budget. An official quotation requires a professional review of measurements, scope and materials.</p>
      <small>${displayNote}</small></div>
    <div class="guide-grid">
      <section class="site-card"><h2>By room</h2>${rooms.map((room) => cost(room.name, room.subtotal)).join('')}</section>
      <section class="site-card"><h2>By service</h2>${services.map((service) => cost(service.name, service.subtotal)).join('')}
      ${revision.serviceTotals ? '' : '<small>Based on saved line amounts. The saved total takes precedence.</small>'}</section>
    </div>
    ${rooms.map((room, index) => `<section class="client-room"><h2>${h(room.name)}</h2>
      ${project.spaces[index].size ? `<p>Room size · ${h(measurementText(project.spaces[index].size))}</p>` : ''}
      ${room.notes ? `<p>${h(room.notes)}</p>` : ''}
      ${room.lines.length ? room.lines.map((line) => {
        const item = line.item;
        const unit = clientUnitLabel(line.rate.unit, line.quantity);
        const details = [item.material, item.finish, item.specification, item.remarks].filter(Boolean);
        const dimensions = [item.measurement, ...(item.additionalMeasurements ?? [])].map(measurementText).join(' + ');
        const showDimensions = item.measurement.first || item.measurement.length || line.quantities
          || (item.measurement.area && item.measurement.area.unit !== line.rate.unit);
        const calculation = line.rate.unit === 'lot' ? 'One fixed charge'
          : `${h(line.quantity)} ${h(unit)} × <span class="money-value">${h(money(line.rate.amount))}</span>${line.rate.unit === 'each' ? ' each' : ' per ' + h(unit)}`;
        return `<div class="client-line">${cost(line.name, line.amount)}
          <p>${showDimensions ? h(dimensions) + ' · ' : ''}${calculation}</p>
          ${details.length ? `<p>${h(details.join(' · '))}</p>` : ''}</div>`;
      }).join('') : '<p>No services selected.</p>'}
    </section>`).join('')}
    <section class="assumptions"><h2>What this estimate covers</h2>
      <p>Only the listed services and entered quantities are included. Room sizes are used only where selected. Material preferences and your budget do not change the demo rates. Site conditions, unlisted work and any applicable taxes or extra charges need separate confirmation.</p>
      <p>Square feet (SFT) measure area. Feet (ft) measure length. Converted quantities may display limited decimals.</p></section>
  </div>`;
}
