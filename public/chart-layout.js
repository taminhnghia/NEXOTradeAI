'use strict';
(function(root){
const ids=['price','rsi','mfi','macd','vol'];const defaults={price:300,rsi:100,mfi:100,macd:110,vol:100};
function clamp(v,min,max){return Math.min(max,Math.max(min,v))}
function normalize(x={}){if(!x||typeof x!=='object')x={};let order=Array.isArray(x.order)?[...new Set(x.order.filter(v=>ids.includes(v)))]:[];order.push(...ids.filter(id=>!order.includes(id)));let heights={};for(let id of ids){let v=x.heights?.[id];heights[id]=Number.isFinite(v)?clamp(Math.round(v),id==='price'?140:48,id==='price'?1000:500):defaults[id]}return {order,heights,collapsed:Array.isArray(x.collapsed)?[...new Set(x.collapsed.filter(v=>ids.includes(v)))]:[],layout:x.layout==='grid'?'grid':'stack',rail:x.rail==='left'?'left':'right',wide:!!x.wide,fit:x.fit!==false,window:Number.isFinite(x.window)?clamp(Math.round(x.window),20,200):65,yZoom:Number.isFinite(x.yZoom)?clamp(x.yZoom,.25,8):1};}
function move(order,id,at){const next=order.filter(x=>x!==id);next.splice(clamp(at,0,next.length),0,id);return next}
function range(total,n,offset=0){total=Math.max(0,Math.floor(total));n=clamp(Math.round(n),1,Math.max(1,total));const blankLimit=total?Math.floor(n*.8):0;offset=clamp(Math.round(offset),-blankLimit,Math.max(0,total-n))||0;const end=Math.min(total,total-offset);return {start:Math.max(0,total-offset-n),end,offset}}
function fitHeight(base,viewport,top,otherHeight,chrome,bottom=12){if(![base,viewport,top,otherHeight,chrome,bottom].every(Number.isFinite))return base;return Math.max(base,Math.floor(viewport-Math.max(0,top)-Math.max(0,otherHeight)-Math.max(0,chrome)-bottom))}
// Fit the price chart plus up to two paired indicator rows; minima win on short screens.
function screenHeights(available,priceChrome,rows,gap=4){
 const rowChrome=rows.reduce((sum,r)=>sum+r.chrome,0),open=rows.filter(r=>r.open).length;
 const budget=Math.floor(available-priceChrome-rowChrome-rows.length*gap);
 const indicator=open?clamp(Math.floor((budget-140)/(open+2)),48,100):0;
 return {price:Math.max(140,budget-open*indicator),indicator};
}
root.NexoLayoutState={normalize,move,clamp,range,fitHeight,screenHeights};
if(typeof document==='undefined')return;
const $=id=>document.getElementById(id);let state;try{state=normalize(JSON.parse(localStorage.getItem('nexo-chart-layout-v1')||'{}'))}catch{state=normalize()};let focus=null,filter='all',drag=null,resize=null,raf=0,offset=0,total=0,lastTime=0,yPan=0;
const grid=$('chartPanels'),workspace=document.querySelector('.chartFirst'),panes=Object.fromEntries(ids.map(id=>[id,$('pane-'+id)]));
const persist=()=>{try{localStorage.setItem('nexo-chart-layout-v1',JSON.stringify(state))}catch{}};
function fitEnabled(){return !state.wide&&(window.innerWidth>=1100||(window.innerWidth>=1001&&document.querySelector('.layout').classList.contains('sidebar-hidden')))}
function setHeight(p,h){const value=Math.round(h)+'px';if(p.style.getPropertyValue('--pane-height')!==value)p.style.setProperty('--pane-height',value)}
function fitPrice(){
 const active=state.fit&&fitEnabled();
 workspace.classList.toggle('fit-screen',active);
 grid.dataset.layout=active?'grid':state.layout;
 $('fitScreen').disabled=!fitEnabled();$('fitScreen').setAttribute('aria-pressed',String(active));
 $('layoutMode').value=active?'grid':state.layout;
 if(focus||resize)return;
 const pane=panes.price,chart=pane.querySelector('.chartwrap'),base=state.heights.price;
 if(active){
  const g=grid.getBoundingClientRect(),c=chart.getBoundingClientRect(),p=pane.getBoundingClientRect();
  if(!g.width||!p.height)return;
  const indicators=state.order.filter(id=>id!=='price'&&!panes[id].hidden);
  const chrome=id=>{let el=panes[id],cv=el.querySelector('canvas');return Math.max(24,Math.ceil(el.getBoundingClientRect().height-(state.collapsed.includes(id)?0:cv.getBoundingClientRect().height)))};
  const rows=[];
  for(let i=0;i<indicators.length;i+=2){const members=indicators.slice(i,i+2);rows.push({members,open:members.some(id=>!state.collapsed.includes(id)),chrome:Math.max(...members.map(chrome))})}
  const heights=screenHeights(window.innerHeight-(g.top+window.scrollY)-12,Math.ceil(p.height-(state.collapsed.includes('price')?0:c.height)),rows);
  if(!state.collapsed.includes('price'))setHeight(pane,heights.price);
  else if(rows.some(r=>r.open)){const available=Math.floor((window.innerHeight-(g.top+window.scrollY)-12-p.height-rows.reduce((n,r)=>n+r.chrome+4,0))/rows.filter(r=>r.open).length);heights.indicator=clamp(available,48,500)}
  for(const row of rows)for(const id of row.members)if(!state.collapsed.includes(id))setHeight(panes[id],heights.indicator);
  return;
 }
 for(const id of ids)if(id!=='price')setHeight(panes[id],state.heights[id]);
 if(state.collapsed.includes('price'))return;
 const collapsed=ids.some(id=>id!=='price'&&!panes[id].hidden&&state.collapsed.includes(id));
 if(!collapsed){setHeight(pane,base);return}
 const g=grid.getBoundingClientRect(),p=pane.getBoundingClientRect(),c=chart.getBoundingClientRect();
 if(!g.width||!p.height||!c.height)return;
 setHeight(pane,fitHeight(base,window.innerHeight,g.top+window.scrollY,g.height-p.height,p.height-c.height));
}
function leaveFit(){
 if(!state.fit)return;
 if(workspace.classList.contains('fit-screen')){
  state.layout='grid';
  for(const id of ids){const p=panes[id],cv=p.querySelector('canvas');if(!p.hidden&&!state.collapsed.includes(id))state.heights[id]=normalize({heights:{[id]:cv.getBoundingClientRect().height}}).heights[id]}
 }
 state.fit=false;workspace.classList.remove('fit-screen');
}
const notify=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{fitPrice();window.dispatchEvent(new Event('nexo-layout'))})};
window.addEventListener('resize',notify);$('sidebarToggle').addEventListener('click',notify);
function apply(save=true){grid.dataset.layout=state.layout;workspace.dataset.rail=state.rail;workspace.classList.toggle('wide-chart',state.wide);for(let id of state.order){let p=panes[id];grid.append(p);p.style.setProperty('--pane-height',state.heights[id]+'px');p.classList.toggle('collapsed',state.collapsed.includes(id));p.classList.toggle('maximized',focus===id);p.hidden=id!=='price'&&filter!=='all'&&filter!==id;let b=p.querySelector('[data-action=collapse]');b.textContent=state.collapsed.includes(id)?'▸':'▾';b.title=state.collapsed.includes(id)?'Mở khung':'Thu gọn khung';b.setAttribute('aria-label',b.title);b.setAttribute('aria-expanded',String(!state.collapsed.includes(id)));p.querySelector('[data-action=maximize]').textContent=focus===id?'↙':'⛶';p.querySelector('[data-action=maximize]').setAttribute('aria-label',focus===id?'Khôi phục khung':'Phóng to khung');}if(focus&&panes[focus].hidden){focus=null;for(let p of Object.values(panes))p.classList.remove('maximized')}document.body.classList.toggle('nexo-pane-focused',!!focus);$('layoutMode').value=state.layout;$('railSide').value=state.rail;$('chartWide').setAttribute('aria-pressed',String(state.wide));$('chartWide').textContent=state.wide?'Hiện lệnh':'Mở rộng';$('chartZoomValue').textContent=state.window+' nến';$('chartYValue').textContent=state.yZoom.toFixed(2)+'×';updatePan();if(save)persist();notify()}
function size(id,delta){leaveFit();state.heights[id]=normalize({...state,heights:{...state.heights,[id]:state.heights[id]+delta}}).heights[id];state.collapsed=state.collapsed.filter(x=>x!==id);apply()}
function shift(id,delta){if(id==='price')leaveFit();let i=state.order.indexOf(id),target=clamp(i+delta,0,state.order.length-1);state.order=move(state.order,id,target);apply()}
function closeFocus(){if(focus){focus=null;apply(false)}}
function setTools(header,open){header.classList.toggle('tools-open',open);header.querySelector('.pane-title').setAttribute('aria-pressed',String(open))}
function closeTools(except=null){for(const h of grid.querySelectorAll('.pane-header.tools-open'))if(h!==except)setTools(h,false)}
document.addEventListener('pointerdown',e=>closeTools(e.target.closest('.pane-header')));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeTools()});
for(const id of ids){let pane=panes[id],header=pane.querySelector('.pane-header'),title=header.querySelector('.pane-title');
 title.addEventListener('click',()=>{let open=!header.classList.contains('tools-open');closeTools(header);setTools(header,open)});
 header.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')setTools(header,false)});
 for(const btn of pane.querySelectorAll('[data-action]'))btn.addEventListener('click',()=>{let a=btn.dataset.action;if(a==='up')shift(id,-1);if(a==='down')shift(id,1);if(a==='smaller')size(id,-40);if(a==='larger')size(id,40);if(a==='collapse'){if(focus===id){closeFocus();return}state.collapsed=state.collapsed.includes(id)?state.collapsed.filter(x=>x!==id):[...state.collapsed,id];apply()}if(a==='maximize'){focus=focus===id?null:id;if(focus)state.collapsed=state.collapsed.filter(x=>x!==id);apply()}});
 let grip=pane.querySelector('.pane-resize');grip.addEventListener('pointerdown',e=>{if(e.button!==0||focus)return;e.preventDefault();leaveFit();grip.setPointerCapture(e.pointerId);resize={id,start:e.clientY,height:id==='price'?pane.querySelector('.chartwrap').getBoundingClientRect().height:state.heights[id],pointer:e.pointerId};state.collapsed=state.collapsed.filter(x=>x!==id);pane.classList.remove('collapsed')});grip.addEventListener('pointermove',e=>{if(!resize||resize.pointer!==e.pointerId)return;state.heights[id]=clamp(Math.round(resize.height+e.clientY-resize.start),id==='price'?140:48,id==='price'?1000:500);pane.style.setProperty('--pane-height',state.heights[id]+'px');notify()});const endResize=()=>{if(resize){resize=null;apply()}};grip.addEventListener('pointerup',endResize);grip.addEventListener('pointercancel',endResize);grip.addEventListener('lostpointercapture',endResize);
 let handle=pane.querySelector('.pane-drag');handle.addEventListener('pointerdown',e=>{if(e.button!==0||focus)return;e.preventDefault();if(id==='price')leaveFit();handle.setPointerCapture(e.pointerId);drag={id,pointer:e.pointerId,moved:false};pane.classList.add('dragging')});handle.addEventListener('pointermove',e=>{if(!drag||drag.pointer!==e.pointerId)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.chartPane');for(const p of Object.values(panes))p.classList.toggle('drop-target',p===target&&p!==pane);drag.target=target?.dataset.pane;drag.before=target?e.clientY<target.getBoundingClientRect().top+target.getBoundingClientRect().height/2:false});const endDrag=()=>{if(!drag)return;let target=drag.target,order=state.order.filter(x=>x!==id);if(target&&target!==id&&order.includes(target)){state.order=move(state.order,id,order.indexOf(target)+(drag.before?0:1))}drag=null;for(const p of Object.values(panes))p.classList.remove('dragging','drop-target');apply()};handle.addEventListener('pointerup',endDrag);handle.addEventListener('pointercancel',()=>{drag=null;for(let p of Object.values(panes))p.classList.remove('dragging','drop-target')});handle.addEventListener('lostpointercapture',endDrag);
}
$('fitScreen').onclick=()=>{if(state.fit)leaveFit();else state.fit=true;apply()};$('layoutMode').onchange=e=>{leaveFit();state.layout=e.target.value;apply()};$('railSide').onchange=e=>{state.rail=e.target.value;apply()};$('chartWide').onclick=()=>{state.wide=!state.wide;apply()};$('chartZoomIn').onclick=()=>{state.window=clamp(state.window-15,20,200);apply()};$('chartZoomOut').onclick=()=>{state.window=clamp(state.window+15,20,200);apply()};$('layoutReset').onclick=()=>{state=normalize();offset=0;yPan=0;filter='all';focus=null;document.querySelectorAll('[data-ind]').forEach(b=>b.classList.toggle('active',b.dataset.ind==='all'));apply()};document.addEventListener('keydown',e=>{if(e.key==='Escape')closeFocus()});document.querySelectorAll('[data-ind]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.ind;apply(false)}));$('paneShade').onclick=closeFocus;
function updatePan(){offset=range(total,state.window,offset).offset;$('chartLive').textContent=offset>0?'Về hiện tại · '+offset:offset<0||yPan?'Về hiện tại':'Hiện tại';$('chartLive').disabled=!offset&&!yPan}function pan(v){offset=v;updatePan();notify()}function zoom(x,y){state.window=clamp(Math.round(x),20,200);state.yZoom=clamp(y,.25,8);updatePan();$('chartZoomValue').textContent=state.window+' nến';$('chartYValue').textContent=state.yZoom.toFixed(2)+'×';persist();notify()}
$('chartYIn').onclick=()=>zoom(state.window,state.yZoom*1.2);$('chartYOut').onclick=()=>zoom(state.window,state.yZoom/1.2);
const price=$('fChart');let axisDrag=null,holdTimer=null,tapSelection=null;
function sendInspect(cv,e){window.dispatchEvent(new CustomEvent('nexo-inspect',{detail:{id:cv.id,x:e.clientX,y:e.clientY,pointerType:e.pointerType}}))}
function clearInspect(){tapSelection=null;window.dispatchEvent(new CustomEvent('nexo-inspect',{detail:null}))}
function cancelHold(){clearTimeout(holdTimer);holdTimer=null}

$('chartLive').onclick=()=>{yPan=0;pan(0)};
for(const id of ['fPair','fFrame'])$(id).addEventListener('change',()=>{offset=0;yPan=0;lastTime=0;total=0;updatePan()});
for(const cv of [price,...['fRsi','fMfi','fMacd','fVol'].map($)]){
 const touches=new Map();let pinch=null;
 cv.style.touchAction='none';cv.style.userSelect='none';cv.style.webkitUserSelect='none';cv.style.webkitTouchCallout='none';
 cv.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch')return;touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(touches.size===2){cancelHold();clearInspect();axisDrag=null;cv.classList.remove('grabbing');cv.setPointerCapture(e.pointerId);const [a,b]=touches.values();pinch={distance:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),n:state.window,y:state.yZoom};e.preventDefault();e.stopImmediatePropagation()}else if(pinch){e.preventDefault();e.stopImmediatePropagation()}},true);
 cv.addEventListener('pointermove',e=>{if(!touches.has(e.pointerId))return;touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(!pinch)return;if(touches.size>=2){const [a,b]=touches.values();const distance=Math.max(10,Math.hypot(a.x-b.x,a.y-b.y));zoom(pinch.n*pinch.distance/distance,pinch.y)}e.preventDefault();e.stopImmediatePropagation()},true);
 for(const event of ['pointerup','pointercancel','lostpointercapture'])cv.addEventListener(event,e=>{if(!touches.has(e.pointerId))return;touches.delete(e.pointerId);if(pinch){if(!touches.size)pinch=null;cancelHold();axisDrag=null;clearInspect();e.stopImmediatePropagation()}},true);
 cv.addEventListener('wheel',e=>{clearInspect();e.preventDefault();const r=cv.getBoundingClientRect(),factor=Math.exp(clamp(e.deltaY,-150,150)/350);if(cv===price&&(e.shiftKey||e.clientX-r.left>=r.width-72))zoom(state.window,state.yZoom/factor);else zoom(state.window*factor,state.yZoom)},{passive:false});
 cv.addEventListener('pointerdown',e=>{const r=cv.getBoundingClientRect();if(e.button!==0||!total||axisDrag)return;let axis=cv===price&&e.clientX-r.left>=r.width-72?'y':cv===price&&e.clientY-r.top>=r.height-25?'x':'pan';const previousTap=tapSelection;clearInspect();cancelHold();e.preventDefault();cv.setPointerCapture(e.pointerId);axisDrag={axis,pointer:e.pointerId,x:e.clientX,y:e.clientY,n:state.window,scale:state.yZoom,offset,yPan,dy:Math.max(20,r.height-47),dx:Math.max(1,(r.width-72)/Math.min(state.window,total)),waiting:e.pointerType==='touch'&&axis==='pan',inspect:false,previousTap};if(!axisDrag.waiting)cv.classList.add('grabbing')});
 cv.addEventListener('pointermove',e=>{if(!axisDrag){if(e.pointerType==='mouse'&&e.buttons===0)sendInspect(cv,e);return}if(axisDrag.pointer!==e.pointerId)return;if(axisDrag.inspect){sendInspect(cv,e);return}if(axisDrag.waiting){if(Math.hypot(e.clientX-axisDrag.x,e.clientY-axisDrag.y)<7)return;cancelHold();axisDrag.waiting=false;cv.classList.add('grabbing')}if(axisDrag.axis==='y')zoom(axisDrag.n,axisDrag.scale*Math.exp(clamp(e.clientY-axisDrag.y,-400,400)/140));else if(axisDrag.axis==='x')zoom(axisDrag.n*Math.exp(clamp(e.clientX-axisDrag.x,-400,400)/140),axisDrag.scale);else{if(cv===price)yPan=clamp(axisDrag.yPan+(e.clientY-axisDrag.y)/axisDrag.dy,-4,4);pan(axisDrag.offset+(e.clientX-axisDrag.x)/axisDrag.dx)}});
 for(const name of ['pointerup','pointercancel','lostpointercapture'])cv.addEventListener(name,e=>{if(!axisDrag||axisDrag.pointer!==e.pointerId)return;const tap=name==='pointerup'&&axisDrag.waiting&&cv===price&&Math.hypot(e.clientX-axisDrag.x,e.clientY-axisDrag.y)<7;const previous=axisDrag.previousTap;cancelHold();axisDrag=null;clearInspect();if(tap&&!(previous&&Math.abs(previous.x-e.clientX)<12&&Math.abs(previous.y-e.clientY)<12)){tapSelection={x:e.clientX,y:e.clientY};sendInspect(cv,e)}cv.classList.remove('grabbing')});
 cv.addEventListener('pointerleave',e=>{if(!axisDrag&&e.pointerType==='mouse')clearInspect()});cv.addEventListener('contextmenu',e=>e.preventDefault());
 cv.addEventListener('dblclick',()=>{offset=0;yPan=0;zoom(65,1)});
}
root.NexoChartLayout={getWindow:()=>state.window,getYZoom:()=>state.yZoom,getYPan:()=>yPan,setHistory:(count,ts,step)=>{if(offset>0&&lastTime&&ts>lastTime&&step>0)offset+=Math.round((ts-lastTime)/step);total=count;lastTime=ts;updatePan();return range(total,state.window,offset)}};
if(typeof ResizeObserver==='function'){let observer=new ResizeObserver(notify);for(let p of Object.values(panes))observer.observe(p)}apply(false);
})(typeof window==='undefined'?globalThis:window);
