// Sheet-only history. A focus session becomes one edit, regardless of keystrokes.
export function sheetHistory(project, persist, limit = 25) {
  const undo = [], redo = [];
  let editing;
  const snapshot = () => JSON.stringify(project.spaces);
  function record(before) {
    undo.push(before);
    if (undo.length > limit) undo.shift();
    redo.length = 0;
  }
  function replace(spaces) {
    const previous = project.spaces;
    project.spaces = spaces;
    try { persist(); }
    catch (issue) { project.spaces = previous; throw issue; }
  }
  function move(from, to) {
    if (!from.length) return;
    const current = snapshot();
    replace(JSON.parse(from.at(-1)));
    from.pop();
    to.push(current);
    editing = undefined;
  }
  return {
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    begin(control) {
      if (editing !== control) record(snapshot());
      editing = control;
    },
    end() { editing = undefined; },
    commit(spaces) {
      const before = snapshot();
      replace(spaces);
      record(before);
      editing = undefined;
    },
    undo: () => move(undo, redo),
    redo: () => move(redo, undo),
  };
}
