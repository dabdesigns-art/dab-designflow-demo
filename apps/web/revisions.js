import { tradeName } from './boq.js';

// Snapshot amounts are already serialized and may exceed the input length limit.
// Align decimal places without converting any stored values to floating point.
export function combineAmounts(values, subtractFirst = false) {
  const parts = values.map((value) => value.split('.'));
  const scale = parts.reduce((max, [, fraction = '']) => Math.max(max, fraction.length), 0);
  let total = 0n;
  parts.forEach(([whole, fraction = ''], index) => {
    const amount = BigInt(whole + fraction.padEnd(scale, '0'));
    total += subtractFirst && !index ? -amount : amount;
  });
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0');
  const point = digits.length - scale;
  const fraction = digits.slice(point).replace(/0+$/, '');
  return (total < 0n ? '-' : '') + digits.slice(0, point) + (fraction ? '.' + fraction : '');
}

export function reportRows(revision) {
  const rooms = new Map(revision.project.spaces.map((room) => [room.id, room]));
  let number = 0;
  return revision.estimate.spaces.map((space) => {
    const room = rooms.get(space.spaceId);
    const items = new Map(room.items.map((item) => [item.id, item]));
    return {
      ...space, name: room.name, notes: room.notes,
      lines: space.lines.map((line) => {
        const item = items.get(line.itemId);
        return {
          ...line, number: ++number, room: room.name, spaceId: room.id, item,
          name: item.label || 'Untitled item', material: item.material, specification: item.specification,
          trade: tradeName(item), finish: item.finish, remarks: item.remarks,
        };
      }),
    };
  });
}

export function compareRevisions(before, after) {
  if (before.project.id !== after.project.id || before.project.currency !== after.project.currency) {
    throw new Error('Choose two revisions of the same project and currency.');
  }
  const snapshots = [before, after].map((revision) => reportRows(revision).flatMap((room) => room.lines));
  // Legacy IDs only guaranteed unique within a room. Never merge ambiguous lines.
  const ambiguous = new Set();
  for (const lines of snapshots) {
    const seen = new Set();
    for (const { itemId } of lines) {
      if (seen.has(itemId)) ambiguous.add(itemId);
      seen.add(itemId);
    }
  }
  const [left, right] = snapshots.map((lines) => new Map(lines.map((line) => [
    JSON.stringify([ambiguous.has(line.itemId) ? line.spaceId : null, line.itemId]), line,
  ])));
  const changes = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const from = left.get(key);
    const to = right.get(key);
    const fields = [];
    if (from && to) {
      if (from.spaceId !== to.spaceId || from.room !== to.room) fields.push('Room');
      for (const field of ['name', 'trade', 'material', 'finish', 'specification', 'remarks']) {
        if ((from[field] ?? '') !== (to[field] ?? '')) fields.push(field === 'name' ? 'Description' : field);
      }
      if (JSON.stringify([from.item.measurement, from.item.additionalMeasurements ?? []]) !==
          JSON.stringify([to.item.measurement, to.item.additionalMeasurements ?? []])) fields.push('Measurement');
      if (from.rate.unit !== to.rate.unit) fields.push('Unit');
      if (from.quantity !== to.quantity || from.rate.unit !== to.rate.unit) fields.push('Quantity');
      if (from.rate.amount !== to.rate.amount || from.rate.unit !== to.rate.unit) fields.push('Rate');
      if (from.amount !== to.amount) fields.push('Amount');
      if (!fields.length) continue;
    }
    changes.push({
      status: !from ? 'Added' : !to ? 'Removed' : 'Modified', fields, from, to,
      delta: combineAmounts([from?.amount ?? '0', to?.amount ?? '0'], true),
    });
  }
  return { changes, delta: combineAmounts([before.estimate.subtotal, after.estimate.subtotal], true) };
}
