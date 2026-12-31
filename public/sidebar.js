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
  const mobile=matchMedia('(max-width: 1000px)');
  if(mobile.matches)hidden=true;
  const style=document.createElement('style');style.textContent='@media(max-width:1000px){.layout{grid-template-columns:minmax(0,1fr)!important}.layout>.side:not([hidden]){display:flex!important;flex-direction:column;position:fixed!important;top:36px;bottom:0;left:0;width:min(76vw,300px);height:auto!important;max-height:none!important;z-index:1000;background:#111c28;padding:12px;overflow:hidden;box-shadow:0 0 0 100vmax #0008}.layout>.side .nav{display:flex;flex-direction:column;overflow:auto;flex:1;min-height:0;gap:4px}.layout>.side .nav button{text-align:left;width:100%;min-height:34px}.layout>.side small{margin-top:8px}.layout>.side #installApp{flex-shrink:0}.layout>.main{min-width:0;grid-column:1/-1}}';document.head.append(style);
  sidebar.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{if(mobile.matches){hidden=true;render()}}));
  document.addEventListener('pointerdown',e=>{if(mobile.matches&&!hidden&&!sidebar.contains(e.target)&&!toggle.contains(e.target)){hidden=true;render()}},true);
  mobile.addEventListener('change',()=>{hidden=mobile.matches;render()});
  function render(save = false) {
    layout.classList.toggle('sidebar-hidden', hidden);
    sidebar.hidden = hidden;
    const label = hidden ? 'Mở menu' : 'Thu gọn menu';
    toggle.setAttribute('aria-expanded', String(!hidden));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    document.getElementById('sidebarChevron').setAttribute('d', hidden ? 'M12 9l3 3-3 3' : 'M15 9l-3 3 3 3');
    if (save && !mobile.matches) {
      try { localStorage.setItem(key, hidden ? '1' : '0'); } catch {}
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }
  toggle.addEventListener('click', () => { hidden = !hidden; render(true); });
  render();
})();
