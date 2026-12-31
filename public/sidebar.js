(() => {
  const toggle = document.getElementById('sidebarToggle');
  const sidebar = document.getElementById('appSidebar');
  const layout = sidebar.parentElement;
  const key = 'nexo-sidebar-v1';
  let hidden = matchMedia('(max-width: 1000px)').matches;
  try {
    const stored = localStorage.getItem(key);
    if (stored === '1' || stored === '0') hidden = stored === '1';
  } catch {}
  function render(save = false) {
    layout.classList.toggle('sidebar-hidden', hidden);
    sidebar.hidden = hidden;
    const label = hidden ? 'Mở menu' : 'Thu gọn menu';
    toggle.setAttribute('aria-expanded', String(!hidden));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    document.getElementById('sidebarChevron').setAttribute('d', hidden ? 'M12 9l3 3-3 3' : 'M15 9l-3 3 3 3');
    if (save) {
      try { localStorage.setItem(key, hidden ? '1' : '0'); } catch {}
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }
  toggle.addEventListener('click', () => { hidden = !hidden; render(true); });
  render();
})();
