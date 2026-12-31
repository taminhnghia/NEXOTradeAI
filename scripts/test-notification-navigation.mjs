import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../public/notifications.js',import.meta.url),'utf8');
assert.match(html,/<div class="notice-controls">[\s\S]*?id="noticeDismiss"[\s\S]*?id="noticeTrade" data-tab="futures"[\s\S]*?<\/div><\/div><div id="noticeList">/);
assert.match(html,/<div id="tradeReturnBar" hidden><button[^>]+id="tradeReturn" data-tab="futures"/);
assert.match(html,/#noticeList\{flex:1 1 auto;min-height:0;overflow-y:auto/);
assert.match(html,/#tradeReturnBar\[hidden\]\{display:none!important\}/);

let tab='futures', scrollCalls=0, focused=null;
class Element {
  constructor(id='',dataset={}){this.id=id;this.dataset=dataset;this.hidden=false;this.attrs={};this.children=[];this.listeners={};this.textContent='';this.scrollTop=0}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
  setAttribute(name,value){this.attrs[name]=value}
  focus(){focused=this.id}
  replaceChildren(){this.children=[];this.textContent=''}
  append(...children){this.children.push(...children)}
  click(){this.onclick?.();for(const fn of this.listeners.click||[])fn()}
}
const ids=['noticeList','noticeBell','noticePanel','noticeToast','noticeDismiss','noticeRead','noticeTrade','tradeReturnBar','tradeReturn'];
const nodes=Object.fromEntries(ids.map(id=>[id,new Element(id)]));
nodes.noticePanel.hidden=nodes.noticeToast.hidden=nodes.tradeReturnBar.hidden=true;
nodes.noticeTrade.dataset.tab=nodes.tradeReturn.dataset.tab='futures';
const journal=new Element('journal',{tab:'liveJournal'});
const settings=new Element('settings',{tab:'botSettingsPage'});
const tabs=[journal,settings,nodes.noticeTrade,nodes.tradeReturn];
for(const b of tabs)b.onclick=()=>{tab=b.dataset.tab}; // app.js tab routing runs before the notifications listener
const docEvents={};
const storage=new Map();
const context=vm.createContext({
  Date,Math,JSON,Number,String,console,
  document:{
    getElementById:id=>nodes[id],
    querySelector:()=>({id:tab}),
    querySelectorAll:selector=>selector==='[data-tab]'?tabs:[],
    createElement:()=>new Element(),
    addEventListener:(type,fn)=>docEvents[type]=fn
  },
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  window:{scrollTo:()=>scrollCalls++,location:{reload(){assert.fail('UI navigation must not reload the app')}}},
  setTimeout:()=>1,clearTimeout:()=>{}
});
vm.runInContext(js,context);
assert.equal(nodes.tradeReturnBar.hidden,true);
for(let i=0;i<100;i++)context.window.NexoNotify.push('Message '+i);
assert.equal(nodes.noticeList.children.length,100);
assert.match(nodes.noticeBell.textContent,/100/);
nodes.noticeBell.click();
assert.equal(nodes.noticePanel.hidden,false);
assert.equal(nodes.noticeBell.attrs['aria-expanded'],'true');
assert.equal(nodes.noticeBell.textContent,'Thông báo');
nodes.noticeList.scrollTop=1000;
nodes.noticeDismiss.click();
assert.equal(nodes.noticePanel.hidden,true);
assert.equal(nodes.noticeBell.attrs['aria-expanded'],'false');
assert.equal(focused,'noticeBell');
nodes.noticeBell.click();
assert.equal(nodes.noticeList.scrollTop,0);
docEvents.keydown({key:'Escape'});
assert.equal(nodes.noticePanel.hidden,true);
journal.click();
assert.equal(tab,'liveJournal');
assert.equal(nodes.tradeReturnBar.hidden,false);
nodes.noticeBell.click();
nodes.noticeTrade.click();
assert.equal(tab,'futures');
assert.equal(nodes.noticePanel.hidden,true);
assert.equal(nodes.tradeReturnBar.hidden,true);
assert.equal(focused,'noticeBell');
settings.click();
assert.equal(nodes.tradeReturnBar.hidden,false);
nodes.tradeReturn.click();
assert.equal(tab,'futures');
assert.equal(nodes.tradeReturnBar.hidden,true);
assert.equal(scrollCalls,4);
assert.equal(nodes.noticeList.children.length,100);
console.log('Notification navigation: fixed controls, 100 records, close, Escape, return from secondary tabs, no reload PASS');
