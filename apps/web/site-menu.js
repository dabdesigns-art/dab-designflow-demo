export function closeMenuOnEscape(event) {
  if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  const menu = document.querySelector('#site-menu[aria-expanded="true"]');
  if (menu) {
    menu.setAttribute('aria-expanded', 'false');
    menu.focus();
  }
}
