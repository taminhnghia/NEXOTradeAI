import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const docIds=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
const nodes=new Map(docIds.map(id=>[id,{id,value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,style:{},parentElement:{classList:{add(){},remove(){}}},classList:{toggle(){},add(){},remove(){}},addEventListener(){},dispatchEvent(){},append(...children){this.children=children},getBoundingClientRect(){return {width:0,height:0}}}]));
const vals={marketSymbol:'ZECUSDT',fFrame:'5m',fPair:'ZECUSDT',fMode:'isolated',fMargin:'5',fLev:'10',mMargin:'5',mLev:'10',fFee:'.06',fTp:'.5',fSl:'.4',fRisk:'2',fTarget:'5',fEarly:'12',fPeak:'15',fRecover:'5',fMaxHold:'0',fCapital:'100'};
for(const [id,value] of Object.entries(vals))nodes.get(id).value=value;
const now=Date.now(),cfg={margin:10,lev:5,fee:.0006,tp:.005,sl:.004,risk:2,target:5,early:12,peak:15,recover:5,maxHold:0,mode:'isolated'};
const legacy={base:100,cash:99.97,closed:0,wins:0,locked:false,targetHit:false,logs:[{ts:now,session:1,cycle:1,source:'Bot',symbol:'ZECUSDT',leverage:5,marginLimit:10,marginMode:'isolated',event:'Vào đợt 1',side:'LONG',price:100,qty:.5,fee:.03,pl:-.03}],pos:{id:1,source:'Bot',opened:now,side:1,entry:100,anchor:100,qty:.5,total:.5,margin:10,adds:1,stage:0,real:-.03,best:100,stop:99.6,cfg,peakROE:0,reversed:false,lastCheckedBar:0},cycle:1,session:1,pair:'ZECUSDT',frame:'5m',marginMode:'isolated'};
let stored=JSON.stringify(legacy);const listeners=new Map(),saved=[];
const context=vm.createContext({console,Date,Math,Number,URL,Event:class{},AbortSignal,document:{getElementById:id=>{assert.ok(nodes.has(id),'missing '+id);return nodes.get(id)},querySelectorAll:()=>[],createElement:()=>({style:{},textContent:''})},localStorage:{getItem:()=>stored,setItem:(_,v)=>{stored=v;saved.push(JSON.parse(v))}},fetch:()=>new Promise(()=>{}),setInterval:()=>0,requestAnimationFrame:()=>0,addEventListener:(name,fn)=>listeners.set(name,fn),dispatchEvent:()=>{},NexoNotify:{push(){}},NexoQuote:{symbol:'ZECUSDT',ts:now,p:100,b:99.99,a:100.01,mark:100,transport:'test'}});
context.window=context;
for(const f of ['margin-mode.js','portfolio.js','paper-execution.js','manual-protection.js','protection.js','edge-research.js','candle-inspector.js','price-axis.js','futures.js'])vm.runInContext(fs.readFileSync(new URL('../public/'+f,import.meta.url),'utf8'),context,{filename:f});
assert.equal(nodes.get('fShort').disabled,false,'manual order available with existing BOT');
assert.match(nodes.get('fPosBot').children[0].textContent,/USDT · ROE/,'position P/L and ROE display is rendered');
assert.equal(nodes.get('fMode').disabled,false,'next position mode available');
nodes.get('fMode').value='cross';nodes.get('fShort').onclick();
let snap=JSON.parse(stored);assert.ok(snap.positions.Bot);assert.ok(snap.positions['Thủ công']);assert.equal(snap.positions.Bot.cfg.mode,'isolated');assert.equal(snap.positions['Thủ công'].cfg.mode,'cross');assert.equal(snap.positions['Thủ công'].side,-1);assert.equal(snap.positions.Bot.side,1);
assert.equal(nodes.get('fClose').disabled,false);assert.equal(nodes.get('fCloseBot').disabled,false);
nodes.get('fClose').onclick();snap=JSON.parse(stored);assert.ok(snap.positions.Bot);assert.equal(snap.positions['Thủ công'],null);assert.equal(snap.logs[0].source,'Thủ công');assert.equal(snap.logs[0].event,'Đóng thủ công');
nodes.get('fCloseBot').onclick();snap=JSON.parse(stored);assert.equal(snap.positions.Bot,null);assert.equal(snap.logs[0].source,'Bot');assert.equal(snap.closed,2);
console.log('Legacy restore, parallel independent positions, next margin selection and separate closes PASS');

// Position protection continues while user auto-entry is stopped in the browser.
// Each partial-fill checkpoint contains both updated quantity and protection state.
nodes.get('fMode').value='isolated';nodes.get('fLong').onclick();
snap=JSON.parse(stored);const opened=snap.positions['Thủ công'];assert.ok(opened);
const emit=(b,a=b+.02)=>listeners.get('nexo-quote')({detail:{symbol:'ZECUSDT',ts:Date.now(),p:b,b,a,mark:b,transport:'fixture'}});
const startSave=saved.length;emit(opened.entry*1.022);
snap=JSON.parse(stored);const remainder=snap.positions['Thủ công'];assert.ok(remainder);assert.equal(remainder.stage,3);assert.ok(Math.abs(remainder.qty-opened.total*.15)<1e-9);
for(const state of saved.slice(startSave)){
 const last=state.logs[0];if(!/^TP[123]$/.test(last.event))continue;
 const pos=state.positions['Thủ công'];if(!pos)continue;
 assert.ok(pos.stage>=Number(last.event.slice(2)));
 assert.ok(pos.stop>=pos.entry*(1+(pos.stage>=2?pos.cfg.tp:0))-1e-9);
}
emit(remainder.stop-.05);snap=JSON.parse(stored);assert.equal(snap.positions['Thủ công'],null);assert.match(snap.logs[0].event,/Cắt lỗ/);assert.equal(snap.positions.Bot,null);
console.log('Stopped-entry browser flow: three TP checkpoints and trailing close PASS');
