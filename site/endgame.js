/* Links late command destinations to enemy building locations recorded in the same replay. */
(function(root){
 'use strict';
 const sides=['mine','theirs'];
 const defense=new Set(['Castle','Donjon','Krepost','Watch Tower','Guard Tower','Keep','Gate']);
 const economy=new Set(['Town Center','Mining Camp','Lumber Camp','Mill','Folwark','Farm','Dock','Market']);
 const coord=row=>Number.isFinite(row.x)&&Number.isFinite(row.y)?`${row.x},${row.y}`:null;
 const labelOf=label=>typeof label==='string'&&/^(Fortified )?Gate(?: |$)/.test(label)?'Gate':label;
 const cache=new WeakMap();

 function targets(analysis,opponent,end){
  const view=analysis.map_view;
  if(!view?.command_activity?.length)return [];
  const spots=new Map();
  function record(row,side){
   const key=coord(row);
   if(!key||!sides.includes(side)||!Number.isFinite(row.seconds))return;
   if(!spots.has(key))spots.set(key,[]);
   spots.get(key).push({key,label:labelOf(row.label),side,built:row.seconds,initial:row.initial===true,times:new Set(),last:null});
  }
  for(const row of view.initial_buildings||[])record(row,row.side);
  for(const [side,metrics] of [['mine',analysis.metrics],['theirs',opponent.metrics]]){
   for(const row of metrics?.full_timeline||[]){
    if(row.kind==='BUILD')record(row,side);
   }
  }
  const used=new Set();
  for(const order of view.command_activity){
   if(order.kind!=='ORDER'||(!view.order_targets_recorded&&!(order.selected_count>0))||order.ground_order||
      order.seconds<end-270||order.seconds>end||!sides.includes(order.side))continue;
   const sites=spots.get(coord(order));
   if(!sites)continue;
   let target=null;
   for(const site of sites){
    if(site.built<order.seconds&&(!target||target.built<=site.built))target=site;
   }
   if(!target||target.side===order.side||(!defense.has(target.label)&&!economy.has(target.label)))continue;
   target.times.add(Math.floor(order.seconds));
   target.first=Math.min(target.first??Infinity,order.seconds);
   target.last=Math.max(target.last??0,order.seconds);
   used.add(target);
  }
  return [...used].map(site=>({...site,count:site.times.size}));
 }

 function pressure(analysis,opponent,duration){
  if(cache.has(analysis))return cache.get(analysis);
  const ending=analysis.replay_end;
  const end=ending?.gg_seconds??ending?.resign_seconds??duration;
  const all=targets(analysis,opponent,end);
  const candidates=[];
  for(const attacker of sides){
   const seen=all.filter(site=>site.side!==attacker).sort((a,b)=>a.first-b.first);
   const economySites=seen.filter(site=>economy.has(site.label));
   const defensiveSites=seen.filter(site=>defense.has(site.label));
   const latest=seen.reduce((t,site)=>Math.max(t,site.last),0);
   if(end-latest>85)continue;
   // A late construction order is only relevant with earlier pressure on another site.
   const rebuild=seen.findLast(site=>!site.initial&&['Castle','Town Center','Donjon','Krepost'].includes(site.label)&&
    end-site.built<=135&&site.first-site.built<=90&&end-site.last<=65&&
    seen.some(earlier=>earlier.key!==site.key&&earlier.first<site.built));
   if(rebuild){
    const earlier=seen.findLast(site=>site.key!==rebuild.key&&site.first<rebuild.built);
    candidates.push({kind:'rebuild',rank:3,attacker,earlier,rebuild,latest});
    continue;
   }
   const boundary=defensiveSites.find(site=>economySites.some(next=>next.first>site.first&&end-next.last<=110));
   if(boundary){
    const behind=economySites.filter(site=>site.first>boundary.first&&end-site.last<=110);
    const inside=behind.find(site=>site.label==='Town Center')||behind[0];
    candidates.push({kind:'breach',rank:2,attacker,earlier:boundary,inside,latest});
    continue;
   }
   const town=economySites.find(site=>site.label==='Town Center');
   const other=economySites.find(site=>site.label==='Town Center'&&site.key!==town?.key)||
    economySites.find(site=>site.key!==town?.key);
   const camp=economySites.find(site=>['Lumber Camp','Mining Camp','Dock','Mill'].includes(site.label)&&site.count>=3&&end-site.last<=45);
   if((town&&other)||camp){
    candidates.push({kind:'economy',rank:1,attacker,earlier:town&&other?town:camp,inside:town&&other?other:null,latest});
   }
  }
  candidates.sort((a,b)=>b.rank-a.rank||b.latest-a.latest);
  const best=candidates[0];
  const other=candidates[1];
  const result=best?{...best,both:Boolean(other),other,ending,end}:null;
  cache.set(analysis,result);
  return result;
 }

 // Only use the starting bases as anchors. A BUILD gives a location, not completion.
 function forwardOrders(a,other,attacker,end){
  const homes=(a.map_view?.initial_buildings||[]).filter(b=>b.label==='Town Center');
  const own=homes.filter(b=>b.side===attacker);
  const enemy=homes.filter(b=>sides.includes(b.side)&&b.side!==attacker);
  if(own.length!==1||enemy.length!==1)return null;
  const distance=(x,y)=>Math.hypot(x.x-y.x,x.y-y.y);
  const [offense,defender]=attacker==='mine'?[a.metrics,other.metrics]:[other.metrics,a.metrics];
  const nearby=e=>e.kind==='BUILD'&&['Castle','Krepost','Donjon','Watch Tower'].includes(e.label)&&
   e.seconds>=end-300&&e.seconds<end&&distance(e,enemy[0])<=21;
  const forward=offense?.full_timeline?.findLast(e=>nearby(e)&&distance(e,enemy[0])+8<distance(e,own[0]));
  if(!forward)return null;
  const response=defender?.full_timeline?.find(e=>nearby(e)&&e.seconds>forward.seconds&&
   e.seconds-forward.seconds<=90&&distance(e,forward)<=12);
  return {forward,response,home:enemy[0],distance:Math.round(distance(forward,enemy[0]))};
 }

 const api={pressure,forwardOrders};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.SSAPOEndgame=api;
})(typeof window==='undefined'?globalThis:window);
