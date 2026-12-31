'use strict';
(()=>{const key='nexo-notifications-v1',list=document.getElementById('noticeList'),bell=document.getElementById('noticeBell'),panel=document.getElementById('noticePanel'),toast=document.getElementById('noticeToast');let records=[],unread=0,timer;try{let s=JSON.parse(localStorage.getItem(key)||'{}');records=Array.isArray(s.records)?s.records.filter(x=>x&&typeof x.text==='string'&&Number.isFinite(x.ts)).slice(0,100):[];unread=Number.isFinite(s.unread)?Math.min(records.length,Math.max(0,s.unread)):0}catch{}function save(){try{localStorage.setItem(key,JSON.stringify({records,unread}))}catch{}}function render(){bell.textContent='Thông báo'+(unread?' ('+unread+')':'');list.replaceChildren();if(!records.length){list.textContent='Chưa có sự kiện.';return}for(let x of records){let row=document.createElement('div');row.className='notice-item '+(x.kind||'info');let t=document.createElement('strong');t.textContent=x.text;let d=document.createElement('small');d.textContent=new Date(x.ts).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});row.append(t,d);list.append(row)}}function push(text,kind='info'){if(typeof text!=='string'||!text)return;let now=Date.now(),prev=records[0];if(prev?.text===text&&now-prev.ts<10000)return;records.unshift({text:text.slice(0,500),kind,ts:now});records=records.slice(0,100);if(panel.hidden)unread=Math.min(100,unread+1);else unread=0;save();render();toast.hidden=false;toast.dataset.kind=kind;toast.textContent=text;clearTimeout(timer);timer=setTimeout(()=>toast.hidden=true,6000)}const returnBar=document.getElementById('tradeReturnBar');
let activeTab=document.querySelector('.main > .section.show')?.id||'futures';
function closePanel(restoreFocus=false){
  if(panel.hidden)return;
  panel.hidden=true;
  bell.setAttribute('aria-expanded','false');
  if(restoreFocus)bell.focus({preventScroll:true});
}
function syncReturn(){if(returnBar)returnBar.hidden=activeTab==='futures'}
bell.onclick=()=>{
  if(!panel.hidden){closePanel(true);return}
  panel.hidden=false;bell.setAttribute('aria-expanded','true');
  unread=0;save();render();list.scrollTop=0;
};
document.getElementById('noticeDismiss').onclick=()=>closePanel(true);
document.getElementById('noticeRead').onclick=()=>{unread=0;save();render()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){closePanel(true)}});
document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{
  const next=button.dataset.tab;
  const changed=activeTab!==next;
  const focusReturn=button===document.getElementById('tradeReturn')||button===document.getElementById('noticeTrade');
  activeTab=next;
  closePanel(false);
  syncReturn();
  if(changed)window.scrollTo(0,0);
  if(focusReturn)bell.focus({preventScroll:true});
}));
syncReturn();window.NexoNotify={push};render()})();
