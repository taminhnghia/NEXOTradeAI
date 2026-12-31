'use strict';
(function(root){
function numberOrNull(v){return v===null||v===undefined||v===''||!Number.isFinite(Number(v))||Number(v)<0?null:Number(v)}
function indexAt(x,width,start,end,slots){
 if(![x,width,start,end,slots].every(Number.isFinite)||width<=0||slots<=0||x<0||x>=width)return null;
 const index=start+Math.floor(x/width*slots);
 return index>=start&&index<end?index:null;
}
function metrics(b){
 if(!b||![b.o,b.h,b.l,b.c].every(Number.isFinite)||b.o<=0||b.h<b.l)return null;
 return {change:b.c-b.o,percent:(b.c-b.o)/b.o*100,rangePercent:(b.h-b.l)/b.o*100,volume:numberOrNull(b.v),turnover:numberOrNull(b.turnover)};
}
root.NexoCandleInspector={numberOrNull,indexAt,metrics};
})(typeof window==='undefined'?globalThis:window);
