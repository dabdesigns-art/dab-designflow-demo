function roomName(spaces, value, currentId) {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Enter a room name.');
  if (name.length > 60) throw new Error('Use up to 60 characters for the room name.');
  const duplicate = spaces.some((space) => space.id !== currentId
    && space.name.trim().replace(/\s+/g, ' ').toLowerCase() === name.toLowerCase());
  if (duplicate) throw new Error('This room name is already in use. Choose a different name.');
  return name;
}

export function addRoom(spaces, name, notes, id) {
  if (!id || spaces.some((space) => space.id === id)) throw new Error('Choose a new room ID.');
  const room = { id, name: roomName(spaces, name), notes: notes.trim(), items: [] };
  return { spaces: [...spaces, room], activeId: id };
}

export function editRoom(spaces, id, name, notes) {
  if (!spaces.some((room) => room.id === id)) throw new Error('Select an existing room.');
  const nextName = roomName(spaces, name, id);
  return {
    spaces: spaces.map((room) => room.id === id ? { ...room, name: nextName, notes: notes.trim() } : room),
    activeId: id,
  };
}

export function deleteRoom(spaces, id, destinationId) {
  const room = spaces.find((space) => space.id === id);
  if (!room) throw new Error('Select an existing room.');
  if (spaces.length === 1) throw new Error('Keep at least one room in the project.');
  const remaining = spaces.filter((space) => space.id !== id);
  if (!room.items.length) return { spaces: remaining, activeId: remaining[0].id };
  const destination = remaining.find((space) => space.id === destinationId);
  if (!destination) throw new Error('Choose another room to keep all linked BOQ items.');
  const ids = new Set(destination.items.map((item) => item.id));
  if (room.items.some((item) => ids.has(item.id))) {
    throw new Error('The selected room already contains a matching item ID. Choose another room.');
  }
  return {
    spaces: remaining.map((space) => space === destination
      ? { ...space, items: [...space.items, ...room.items] } : space),
    activeId: destination.id,
  };
}

export function openRoomDialog(dialog, action, project, activeRoom, apply) {
  const form = dialog.querySelector('form');
  const deleting = action === 'delete';
  const editing = action === 'edit';
  const moving = deleting && activeRoom.items.length > 0;
  const destination = form.elements.namedItem('destination');
  const name = form.elements.namedItem('room');
  const notes = form.elements.namedItem('notes');
  const error = dialog.querySelector('[role="alert"]');
  error.textContent = '';
  dialog.querySelector('h2').textContent = deleting ? 'Delete room' : editing ? 'Edit room' : 'Add room';
  name.value = editing ? activeRoom.name : '';
  notes.value = editing ? activeRoom.notes ?? '' : '';
  dialog.querySelector('.room-fields').hidden = deleting;
  const warning = dialog.querySelector('.room-warning');
  warning.hidden = !deleting;
  warning.textContent = `Delete “${activeRoom.name}” and its room notes?`;
  if (moving) warning.textContent += ` All linked BOQ items (${activeRoom.items.length}) will move to the room you choose.`;
  destination.closest('label').hidden = !moving;
  destination.replaceChildren(new Option('Choose a room', ''), ...project.spaces
    .filter((space) => space !== activeRoom).map((space) => new Option(space.name, space.id)));
  dialog.querySelector('[type="submit"]').textContent = deleting
    ? moving ? 'Move items and delete room' : 'Confirm deletion'
    : editing ? 'Save room' : 'Create room';
  const cancel = dialog.querySelector('[type="button"]');
  cancel.onclick = () => dialog.close();
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      let result;
      if (deleting) result = deleteRoom(project.spaces, activeRoom.id, destination.value);
      else if (editing) result = editRoom(project.spaces, activeRoom.id, name.value, notes.value);
      else result = addRoom(project.spaces, name.value, notes.value, crypto.randomUUID());
      apply(result);
      dialog.close();
    } catch (cause) {
      error.textContent = cause.message;
    }
  };
  dialog.showModal();
  (deleting ? cancel : name).focus();
}
