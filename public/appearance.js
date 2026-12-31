'use strict';
(()=>{const button=document.getElementById('themeToggle');let light=false;
try{light=localStorage.getItem('nexo-theme-v1')==='light'}catch{}
function paint(){document.documentElement.dataset.theme=light?'light':'dark';button.textContent=light?'☾ Tối':'☀ Sáng';button.setAttribute('aria-pressed',String(light));document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#f7f9fb':'#101923')}
button.onclick=()=>{light=!light;try{localStorage.setItem('nexo-theme-v1',light?'light':'dark')}catch{}paint()};paint()
})();
