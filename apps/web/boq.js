import { evaluateRow, parseRate, subtotalRows } from '../../src/estimation/estimate.js';
import { isCompatibleRate } from '../../src/estimation/measurement.js';

export const rowKey = (room, item) => JSON.stringify([room.id, item.id]);
export const tradeName = (item) => item.trade?.trim() || 'Unassigned trade';

export function projectRows(project) {
  let number = 0;
  return project.spaces.flatMap((room) => room.items.map((item, index) => ({
    key: rowKey(room, item), room, item, index, number: ++number,
  })));
}

export function filterRows(rows, { room, trade, search = '' }) {
  const query = search.trim().toLowerCase();
  return rows.filter(({ room: space, item }) =>
    (!room || space.id === room) && (!trade || tradeName(item) === trade) &&
    (!query || [space.name, tradeName(item), item.label, item.material, item.finish, item.specification, item.remarks]
      .some((value) => value?.toLowerCase().includes(query))));
}

export function groupRows(rows, by) {
  return Map.groupBy(rows, ({ room, item }) => by === 'room' ? room.name : by === 'trade' ? tradeName(item) : 'All items');
}

export function tradeTotals(project) {
  return [...groupRows(projectRows(project), 'trade')].map(([trade, rows]) => ({
    trade, subtotal: subtotalRows(rows.map(({ item, room }) => evaluateRow(item, room.id))),
  }));
}

// Prepare the complete update on a copy. No partial edits on error or cancellation.
export function editRows(project, keys, action, value, newId = () => crypto.randomUUID()) {
  const spaces = structuredClone(project.spaces);
  const rows = projectRows({ spaces }).filter(({ key }) => keys.has(key));
  if (!rows.length || rows.length !== keys.size) throw new Error('Check the selected rows and try again.');
  const target = spaces.find(({ id }) => id === value);
  if (action === 'room' && !target) throw new Error('Choose a destination room.');
  if (action === 'trade' && !value?.trim()) throw new Error('Enter the new trade.');
  if (action === 'rate') {
    parseRate(value.amount);
    if (rows.some(({ item }) => item.rate?.unit !== value.unit || !isCompatibleRate(item.measurement.kind, value.unit))) {
      throw new Error('Select items with the same compatible pricing unit to set a demo rate.');
    }
  }
  if (['up', 'down', 'duplicate'].includes(action) && rows.length !== 1) throw new Error('Select one item.');
  for (const { room, item } of rows) {
    const index = room.items.indexOf(item);
    switch (action) {
      case 'room':
        if (target === room) break;
        if (target.items.some(({ id }) => id === item.id)) throw new Error('The destination has a matching item ID. Move the items separately to different rooms.');
        room.items.splice(index, 1);
        target.items.push(item);
        break;
      case 'trade': item.trade = value.trim(); break;
      case 'rate': item.rate.amount = value.amount; break;
      case 'delete': room.items.splice(index, 1); break;
      case 'duplicate':
        room.items.splice(index + 1, 0, { ...structuredClone(item), id: newId() });
        break;
      case 'up':
      case 'down': {
        const next = index + (action === 'up' ? -1 : 1);
        if (!room.items[next]) throw new Error('Move items within the room in sheet order.');
        room.items.splice(index, 1);
        room.items.splice(next, 0, item);
        break;
      }
      default: throw new Error('Choose an edit to apply.');
    }
  }
  return spaces;
}
