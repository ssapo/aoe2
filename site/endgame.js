/* Match command destinations to enemy building locations across the replay. */
(function(root){
 'use strict';
 const sides=['mine','theirs'];
 const defense=new Set(['Castle','Donjon','Krepost','Watch Tower','Guard Tower','Keep','Gate']);
 const economy=new Set(['Town Center','Mining Camp','Lumber Camp','Mill','Folwark','Farm','Dock','Market']);
 const coord=row=>Number.isFinite(row.x)&&Number.isFinite(row.y)?`${row.x},${row.y}`:null;
 const labelOf=label=>typeof label==='string'&&/^(Fortified )?Gate(?: |$)/.test(label)?'Gate':label;
 const cache=new WeakMap();

 function targets(analysis,opponent,end,from=end-270){
  const view=analysis.map_view;
  if(!view?.command_activity?.length)return [];
  const spots=new Map();
  function record(row,side){
   const key=coord(row);
   if(!key||!sides.includes(side)||!Number.isFinite(row.seconds))return;
   if(!spots.has(key))spots.set(key,[]);
   spots.get(key).push({key,label:labelOf(row.label),side,built:row.seconds,initial:row.initial===true,times:new Map(),last:null});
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
      !Number.isFinite(order.seconds)||order.seconds<from||order.seconds>end||!sides.includes(order.side))continue;
   const sites=spots.get(coord(order));
   if(!sites)continue;
   let target=null;
   for(const site of sites){
    if(site.built<order.seconds&&(!target||target.built<=site.built))target=site;
   }
   if(!target||target.side===order.side||(!defense.has(target.label)&&!economy.has(target.label)))continue;
   // Collapse clicks in one second, but keep the instant of the first
   // order so a comparison at that point includes the order itself.
   const second=Math.floor(order.seconds);
   target.times.set(second,Math.min(target.times.get(second)??Infinity,order.seconds));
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

 // Read the whole replay independently of the result. Group nearby orders into
 // stretches of pressure, counting bursts of clicks as a single observation.
 function pressureRuns(events){
  const runs=[];
  let run;
  for(const event of events.sort((a,b)=>a.seconds-b.seconds)){
   if(!run||event.seconds-run.last.seconds>210){
    run={first:event,last:event,samples:[],locations:new Set()};
    runs.push(run);
   }
   run.last=event;
   if(!run.samples.length||event.seconds-run.samples.at(-1).seconds>=45)run.samples.push(event);
   run.locations.add(event.key);
   if(event.economic)run.lastEconomy=event;
  }
  return runs.filter(r=>r.samples.length>=3&&r.last.seconds-r.first.seconds>=150);
 }

 function campaign(a,other,end){
  const view=a.map_view;
  if(!view?.command_activity?.length)return null;
  const events={mine:[],theirs:[]};
  for(const site of targets(a,other,end,0)){
   const side=site.side==='mine'?'theirs':'mine';
   for(const seconds of site.times.values()){
    if(seconds<end)events[side].push({side,seconds,key:site.key,label:site.label,economic:economy.has(site.label)});
   }
  }
  for(const raid of a.villager_raids||[]){
   if(!sides.includes(raid?.side)||!Array.isArray(raid.site))continue;
   for(const episode of raid.episodes||[]){
    const seconds=episode.first_seconds;
    if(!Number.isFinite(seconds)||seconds<0||seconds>=end)continue;
    events[raid.side].push({side:raid.side,seconds,key:raid.site.join(','),label:'Villager',economic:true});
   }
  }
  const runs=sides.flatMap(side=>pressureRuns(events[side]));
  // Compare the breadth of distinct, sustained episodes. Use the finish only
  // to exclude stale pressure or a push later answered by the other side.
  const candidates=[];
  for(const run of runs){
   const {first,lastEconomy}=run;
   if(!lastEconomy||lastEconomy.seconds-first.seconds<150||end-lastEconomy.seconds>Math.min(900,end*0.4))continue;
   const opposite=runs.filter(r=>r.first.side!==first.side);
   const previous=opposite.findLast(r=>r.last.seconds<first.seconds&&first.seconds-r.last.seconds<=480);
   const contested=opposite.flatMap(r=>r.samples).find(e=>
    e.seconds>=first.seconds+30&&e.seconds<=lastEconomy.seconds-30);
   if(!previous&&run.locations.size<2&&first.label!=='Villager')continue;
   if(!view.order_targets_recorded&&(run.locations.size<2||run.samples.length<4))continue;
   if(opposite.some(r=>r.first.seconds>lastEconomy.seconds))continue;
   const from=previous&&!contested?previous.last:first;
   const midpoint=(first.seconds+lastEconomy.seconds)/2;
   const interior=run.samples.filter(e=>e.seconds>=first.seconds+45&&e.seconds<lastEconomy.seconds-30);
   const middle=contested||(previous?first:interior.sort((a,b)=>Math.abs(a.seconds-midpoint)-Math.abs(b.seconds-midpoint))[0]);
   if(!middle)continue;
   let type='pressure';
   if(contested)type='exchange';
   else if(previous)type='counter';
   else if(!first.economic)type='advance';
   const breadth=Math.min(6,run.locations.size)+Math.min(10,run.samples.length);
   const earlier=runs.findLast(r=>r.first.side===first.side&&r.last.seconds<first.seconds&&
    first.seconds-r.last.seconds<=300&&!r.first.economic);
   candidates.push({type,side:first.side,from,middle,to:lastEconomy,breadth,earlier:earlier?.first});
  }
  return candidates.sort((a,b)=>b.breadth-a.breadth||b.to.seconds-a.to.seconds)[0]||null;
 }

 // Count separated orders near each defender's own base. A forward castle
 // outside that base must not turn the attacker into the defender.
 function basePressure(a,other,from,until){
  const view=a.map_view;
  if(!view?.order_targets_recorded)return null;
  const homes=sides.map(side=>(view.initial_buildings||[]).filter(b=>b.side===side&&b.label==='Town Center'));
  if(homes.some(home=>home.length!==1))return null;
  const times=[[],[]],economic=[false,false];
  for(const site of targets(a,other,until,from)){
   const index=sides.indexOf(site.side);
   const [x,y]=site.key.split(',').map(Number);
   const distance=home=>Math.hypot(x-home.x,y-home.y);
   const near=distance(homes[index][0]),far=distance(homes[1-index][0]);
   if(near>30||near+8>=far||!Number.isFinite(near+far))continue;
   times[1-index].push(...site.times.values());
   if(economy.has(site.label)&&site.last>=until-45)economic[1-index]=true;
  }
  const counts=times.map(list=>{
   let last=-Infinity,count=0;
   for(const t of list.sort((a,b)=>a-b)){
    if(t-last<30)continue;
    last=t;
    count++;
   }
   return count;
  });
  return {counts,economic};
 }

 const api={pressure,forwardOrders,campaign,basePressure};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.SSAPOEndgame=api;
})(typeof window==='undefined'?globalThis:window);
