'use strict';
(function(root){
 const normalize=mode=>mode==='cross'?'cross':'isolated';
 const label=mode=>normalize(mode)==='cross'?'Cross':'Isolated';
 // One paper position at a time. Cash is realized wallet balance after fees.
 const collateral=({mode,cash,margin})=>Math.max(0,normalize(mode)==='cross'?cash:margin);
 function liquidation({entry,qty,side,mode,cash,margin,maintenance=.005}){
   if(![entry,qty,cash,margin,maintenance].every(Number.isFinite)||entry<=0||qty<=0||![1,-1].includes(side)||maintenance<0||maintenance>=1)return NaN;
   const funds=collateral({mode,cash,margin});
   return Math.max(0,(entry-side*funds/qty)/(1-side*maintenance));
 }
 root.NexoMarginMode={normalize,label,collateral,liquidation};
})(typeof window==='undefined'?globalThis:window);
