'use strict';
(function(root){
 const isCross=p=>p.cfg?.mode==='cross';
 const pnl=(p,mark)=>p.side*(mark-p.entry)*p.qty;
 const reserved=positions=>positions.reduce((sum,p)=>sum+p.margin,0);
 const riskReserve=(positions)=>positions.reduce((sum,p)=>sum+Math.max(0,p.side*(p.entry-p.stop)*p.qty+p.stop*p.qty*p.cfg.fee),0);
 const unreal=(positions,mark)=>positions.reduce((sum,p)=>sum+pnl(p,mark),0);
 function free(cash,positions,mark){return Math.max(0,cash-reserved(positions)+Math.min(0,unreal(positions,mark)))}
 function crossPool(cash,positions,mark,maintenance=.005){
   const cross=positions.filter(isCross),isolated=positions.filter(p=>!isCross(p));
   const collateral=cash-reserved(isolated),equity=collateral+unreal(cross,mark),required=cross.reduce((sum,p)=>sum+mark*p.qty*maintenance,0);
   const signed=cross.reduce((sum,p)=>sum+p.side*p.qty,0),entrySigned=cross.reduce((sum,p)=>sum+p.side*p.qty*p.entry,0),qty=cross.reduce((sum,p)=>sum+p.qty,0),slope=signed-maintenance*qty;
   const root=Math.abs(slope)>1e-12?(entrySigned-collateral)/slope:null;
   return {collateral,equity,required,breached:cross.length>0&&equity<=required,price:root!==null&&root>0?root:null};
 }
 root.NexoPortfolio={pnl,reserved,riskReserve,unreal,free,crossPool};
})(typeof window==='undefined'?globalThis:window);
