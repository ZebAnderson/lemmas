// Run before CSS loads so a saved paper preference never flashes dark.
(() => {
  const key = 'lemmas:appearance';
  const root = document.documentElement;

  function apply(value) {
    const dark = value !== 'paper';
    root.dataset.theme = dark ? 'dark' : 'paper';
    const button = document.getElementById('appearance');
    if (button) {
      const action = dark ? 'Switch to light mode' : 'Switch to dark mode';
      button.title = action;
      button.setAttribute('aria-label', action);
    }
  }

  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* Private browser. */
  }
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('appearance');
    apply(root.dataset.theme);
    button.addEventListener('click', () => {
      apply(root.dataset.theme === 'dark' ? 'paper' : 'dark');
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {
        /* Session only. */
      }
    });
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
