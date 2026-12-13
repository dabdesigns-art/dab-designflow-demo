import { escapeHtml as h } from './format.js';

export function feedback(node, message, state = 'success') {
  node.dataset.state = state;
  node.setAttribute('role', state === 'error' ? 'alert' : 'status');
  node.textContent = message;
}

export function filterList(root, selector, label) {
  const list = root.querySelector(selector);
  if (!list?.children.length) return;
  const entries = Array.from(list.children, row => [row, row.textContent.toLowerCase()]);
  list.insertAdjacentHTML('beforebegin', `<label class="field"><span class="field-label">${h(label)}</span>
    <input type="search" data-filter placeholder="Type to filter"></label><small role="status" data-count></small>`);
  const search = root.querySelector('[data-filter]');
  const update = () => {
    const query = search.value.toLowerCase().trim();
    let count = 0;
    for (const [row, text] of entries) {
      row.hidden = !text.includes(query);
      if (!row.hidden) count++;
    }
    root.querySelector('[data-count]').textContent = count
      ? `Showing ${count} of ${entries.length}` : 'No matches. Clear your search to see all entries.';
  };
  search.oninput = update;
  update();
}
