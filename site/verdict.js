/* Match card shared by the list and review. A command difference is supporting evidence.
   A turning-point candidate also needs a recorded response close to the losing side's concession.
   signals() remains available for the offline comparison of single indicators. */
(function(root){
 'use strict';
 const AGES=[2,3,4],AGE_KEY={2:'봉건',3:'성주',4:'왕정'};
 const NON_MIL=new Set(['Villager','Trade Cart','Trade Cog','Fishing Ship','Transport Ship','Mule Cart','Monk','Missionary']);
 // the same thresholds as civ-matchup.js GAP (APP-19)
 const GAP={few:2,many:5,ratio:0.25,small:10,minSpan:120};
 // APP-33: a difference counts only while it is near enough to the end; long matches look at their last 15 minutes
 const HORIZON=1200,LONG=2400,LATE=900;
 // APP-34: texts come from i18n.js; of()/feudal()/engine() take an optional language ('ko' | 'en')
 const I18N=()=>root.SSAPOI18n||(typeof module==='object'&&typeof require==='function'?require('./i18n.js'):null);
 const endgame=()=>root.SSAPOEndgame||(typeof module==='object'&&typeof require==='function'?require('./endgame.js'):null);
 let LANG=null;
 const T=(key,params)=>{const i=I18N();return i?i.t(key,params,LANG||undefined):key;};
 const AGE=a=>{const i=I18N();return i?i.age(AGE_KEY[a],LANG||undefined):AGE_KEY[a];};
 const mmss=s=>Number.isFinite(s)?`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`:'—';
 const gap=s=>{s=Math.round(Math.abs(s));return s<60?T('verdict.gapS',{s}):s%60?T('verdict.gapMS',{m:Math.floor(s/60),s:s%60}):T('verdict.gapM',{m:s/60});};
 const reachOf=(m,a)=>{const v=m?.age_checkpoints?.[AGE_KEY[a]]?.reached_seconds;return Number.isFinite(v)?v:null;};
 const defenseTech={
  'Elite Skirmisher':'verdict.defenseSkirm','Cavalier':'verdict.defenseCavalier',
  'Hussar':'verdict.defenseHussar','Paladin':'verdict.defensePaladin','Onager':'verdict.defenseOnager',
 };
 function castleDelay(windows,reach,mine,theirs,dur){
  return (windows||[]).flatMap(window=>{
   const {side,first_seconds:first,last_seconds:last,central}=window;
   const mineAttacks=side==='mine';
   const [ahead,behind]=mineAttacks?[reach.mine[4],reach.theirs[4]]:[reach.theirs[4],reach.mine[4]];
   if(!Number.isFinite(first)||!Number.isFinite(last)||ahead==null||behind==null||
      behind-ahead<180||first<ahead||last<first+240||last>behind||dur-behind>HORIZON)return [];
   const defense=new Map();
   const defender=mineAttacks?theirs:mine;
   for(const e of defender.full_timeline||[]){
    if(e.kind==='RESEARCH'&&Object.hasOwn(defenseTech,e.label)&&e.seconds>=first&&e.seconds<=last&&!defense.has(e.label)){
     defense.set(e.label,{unit:T(defenseTech[e.label]),seconds:e.seconds});
    }
   }
   if(!defense.size)return [];
   const range=`${mmss(Math.round(first))}–${mmss(Math.round(last))}`;
   const place=T(central?'verdict.centralCastle':'verdict.castle');
   const title=T(mineAttacks?'verdict.castleDelayMine':'verdict.castleDelayTheirs',{place});
   const short=`${title} (${range})`;
   const lead=gap(behind-ahead);
   const response=[...defense.values()].slice(0,2);
   return [{worse:mineAttacks,weight:110,short,kind:'castle-delay',
    evidence:{title,mineAttacks,imperial:ahead,lead,first,last,span:gap(last-first),response},
    text:T(mineAttacks?'verdict.castleTextMine':'verdict.castleTextTheirs',{
     short,gap:lead,orders:response.map(e=>T('verdict.defenseOrder',{unit:e.unit,t:mmss(Math.round(e.seconds))})).join(' · '),
    })}];
  });
 }
 // production commands (seconds, label, amount), duplicates dropped like civ-matchup cleanQueue
 function queue(m){
  const out=[];
  for(const e of Array.isArray(m?.full_timeline)?m.full_timeline:[]){
   const n=Number(e?.amount);
   if(e?.kind!=='QUEUE'&&e?.kind!=='TRAIN'||!(n>0)||!e.label||!Number.isFinite(e.seconds))continue;
   let seen=false;
   for(let i=out.length-1;i>=0&&e.seconds-out[i][0]<=0.05;i--)if(out[i][1]===e.label&&out[i][2]===n)seen=true;
   if(!seen)out.push([e.seconds,e.label,n]);
  }
  return out.sort((x,y)=>x[0]-y[0]);
 }
 function windowOf(reach,dur,age){
  const from=age===2?0:reach[age];
  if(from==null||from>=dur)return null;
  const next=AGES.filter(a=>a>age).map(a=>reach[a]).find(v=>v!=null);
  return [from,Math.min(dur,next??dur)];
 }
 const army=(q,w)=>q.reduce((n,e)=>n+(e[0]>=w[0]&&e[0]<w[1]&&!NON_MIL.has(e[1])?e[2]:0),0);
 // the age that decided the match: the longest one after either side reached it (as civ-matchup context())
 function decidedAge(mine,theirs,dur){
  const first=a=>{const v=[reachOf(mine,a),reachOf(theirs,a)].filter(x=>x!=null);return v.length?Math.min(...v):null;};
  const t={2:first(2),3:first(3),4:first(4),5:null},spent=[];
  for(const a of AGES)if(t[a]!=null&&t[a]<dur)spent.push([a,Math.min(dur,t[a+1]??dur)-t[a]]);
  const best=spent.sort((x,y)=>y[1]-x[1]||y[0]-x[0])[0];
  return best&&best[1]>0?best[0]:null;
 }
 // every recorded difference big enough to name; worse: true when it is against me
 function signals(a,other,dur){
  const mine=a.metrics||{},theirs=other.metrics||{},out=[];
  const add=(worse,weight,short,text,kind)=>out.push({worse,weight,short,text,kind});
  const reach={mine:{},theirs:{}};
  for(const x of AGES){reach.mine[x]=reachOf(mine,x);reach.theirs[x]=reachOf(theirs,x);}
  out.push(...castleDelay(a.castle_pressure,reach,mine,theirs,dur));
  // an age only one side reached (the highest such age)
  for(const x of [4,3,2]){
   const m=reach.mine[x]!=null,t=reach.theirs[x]!=null;
   if(m===t)continue;
   const age=AGE(x);
   add(!m,90,T(m?'verdict.onlyMe':'verdict.onlyThem',{age}),m?T('verdict.onlyMeText',{age,t:mmss(reach.mine[x])}):T('verdict.onlyThemText',{age,t:mmss(reach.theirs[x])}),'age-missing');
   break;
  }
  // army in the deciding age
  const decided=decidedAge(mine,theirs,dur);
  if(decided!=null){
   const age=AGE(decided),qa=queue(mine),qb=queue(theirs);
   const wa=windowOf(reach.mine,dur,decided),wb=windowOf(reach.theirs,dur,decided);
   if(wa&&wb&&(qa.length||qb.length)){
    const n=[army(qa,wa),army(qb,wb)],span=[wa[1]-wa[0],wb[1]-wb[0]];
    const lacks=(x,y,t)=>t>=GAP.minSpan&&y>=GAP.many&&(x<=GAP.few||x<y*GAP.ratio&&x<=GAP.small);
    const counts=T('verdict.counts',{a:n[0],b:n[1]});
    if(lacks(n[0],n[1],span[0]))add(true,100,T('verdict.gapShort',{age}),T('verdict.gapMine',{age,how:T(n[0]<=GAP.few?'verdict.almostNone':'verdict.farShort'),counts}),'army-gap');
    else if(lacks(n[1],n[0],span[1]))add(false,100,T('verdict.gapShortThem',{age}),T('verdict.gapTheirs',{age,how:T(n[1]<=GAP.few?'verdict.almostNone':'verdict.farShort'),counts}),'army-gap');
    else if(Math.max(...n)>=10&&Math.max(...n)>=2*Math.min(...n))
     add(n[0]<n[1],70,T('verdict.ratioShort',{age,a:n[0],b:n[1]}),T(n[0]<n[1]?'verdict.ratioTheirs':'verdict.ratioMine',{age,counts}),'army-ratio');
    else if(n[0]<=GAP.few&&n[1]<=GAP.few&&Math.min(...span)>=GAP.minSpan)
     add(null,20,T('verdict.bothShort',{age}),T('verdict.bothText',{age,counts}),'army-both');
   }
  }
  // the biggest arrival gap among ages both reached (60 s or more) — only while it is still recent: an arrival
  // gap more than 20 minutes before the end did not decide the match (user 12-06: a 124-minute Britons–Slavs
  // game was put down to Imperial 4:39 earlier, at 27 minutes)
  let best=null;
  for(const x of AGES){
   const m=reach.mine[x],t=reach.theirs[x];
   if(m==null||t==null||dur-Math.max(m,t)>HORIZON)continue;
   if(!best||Math.abs(m-t)>Math.abs(best.d))best={x,d:m-t,m,t};
  }
  if(best&&Math.abs(best.d)>=60){
   const age=AGE(best.x),late=best.d>0;
   add(late,50+Math.min(30,Math.abs(best.d)/10),T(late?'verdict.ageShortLate':'verdict.ageShortEarly',{age,gap:gap(best.d)}),T(late?'verdict.ageLate':'verdict.ageEarly',{age,gap:gap(best.d),a:mmss(best.m),b:mmss(best.t)}),'age-time');
  }
  // (no 15-minute villager signal: checked on 681 published 1v1 matches on 12-06, the side with 8+ more villager
  // commands by 15 minutes won only 40% — more villager commands is not a reason the record can show)
  // long matches (40 minutes or more): army commands in the last 15 minutes, 1.5 times or more apart
  if(dur>=LONG){
   const w=[dur-LATE,dur],n=[army(queue(mine),w),army(queue(theirs),w)];
   if(Math.max(...n)>=20&&Math.max(...n)>=1.5*Math.min(...n))
    add(n[0]<n[1],60,T('verdict.lateShort',{a:n[0],b:n[1]}),T(n[0]<n[1]?'verdict.lateTheirs':'verdict.lateMine',{a:n[0],b:n[1]}),'late-army');
  }
  return out.sort((x,y)=>y.weight-x.weight);
 }
 const RESULT={win:'result.win',loss:'result.loss'};
 function endRow(ending,duration){
  if(!Number.isFinite(ending?.resign_seconds)||!['mine','theirs'].includes(ending.side))
   return {seconds:duration,text:T('verdict.finished')};
  return {seconds:ending.resign_seconds,text:T(ending.side==='mine'?'verdict.battleResignMine':'verdict.battleResignTheirs')};
 }
 function card(kind,title,battle,summary='',tone='plain'){
  return {kind,tone,title,short:title,text:title,summary,battle};
 }
 function production(a,other,end,span=300){
  const window=[Math.max(0,end-span),end];
  const sides=[a.metrics,other?.metrics];
  // A missing timeline or an unclassified/unknown quantity cannot provide a zero.
  if(sides.some(s=>!Array.isArray(s?.full_timeline)||s.full_timeline.some(e=>
   ['QUEUE','TRAIN'].includes(e.kind)&&e.seconds>=window[0]&&e.seconds<end&&
   !NON_MIL.has(e.label)&&(!e.label||/^Unit (?:\d+|\?)$/.test(e.label)||!Number.isFinite(e.amount)))))return null;
  const orders=sides.map(s=>queue(s).filter(([t,name])=>t>=window[0]&&t<end&&!NON_MIL.has(name)));
  const [mine,theirs]=orders.map(q=>q.reduce((sum,e)=>sum+e[2],0));
  const top=orders.map(q=>{
   const totals=new Map();
   for(const [,name,n] of q)totals.set(name,(totals.get(name)||0)+n);
   return [...totals].sort((x,y)=>y[1]-x[1])[0];
  });
  return {mine,theirs,top,text:T('verdict.productionWindow',{from:mmss(window[0]),to:mmss(end),mine,theirs})};
 }
 function raidEvidence(match){
  const a=match?.analysis, raids=a?.villager_raids;
  if(!a)return {state:match?.analysis_status==='pending'?'pending':'unavailable'};
  if(!Object.hasOwn(a,'villager_raids'))return {state:'older'};
  if(!Array.isArray(raids))return {state:'unsupported'};
  if(!raids.length)return {state:'clear'};
  const end=a.replay_end?.gg_seconds??a.replay_end?.resign_seconds??a.duration_game_seconds;
  const recent=end-Math.min(1200,end/3);
  const late=raid=>raid.episodes.at(-1).last_seconds>=recent;
  const choices=['mine','theirs'].flatMap(side=>{
   const matches=raids.filter(raid=>raid?.side===side&&raid.episodes?.length);
   const paired=raid=>raid.episodes.some(e=>e.other_side_pressure);
   matches.sort((a,b)=>Number(late(b))-Number(late(a))||Number(paired(b))-Number(paired(a))||b.targets-a.targets);
   return matches.length?[{...matches[0],sites:matches.length}]:[];
  });
  const counts=production(a,a.opponents?.[0],end);
  return {state:'found',choices,end,recent:choices.some(late),counts,mine:counts?.mine??null,theirs:counts?.theirs??null};
 }

 function raidRow(raid){
  const times=raid.episodes.map(e=>mmss(e.first_seconds));
  const shown=times.length<=3?times.join(' · '):[times[0],'…',times.at(-1)].join(' ');
  return {text:T(raid.side==='mine'?'verdict.raidSampleMine':'verdict.raidSampleTheirs',
   {times:shown,count:raid.targets,rounds:times.length})};
 }

 function pressureRows(p){
  const side=p.attacker==='mine'?'Mine':'Theirs';
  const target=site=>({seconds:site.first,text:T('verdict.endgameTarget'+side,{building:T('verdict.target.'+site.label)})});
  const rows=[target(p.earlier)];
  if(p.rebuild)rows.push({seconds:p.rebuild.built,text:T('verdict.endgameBuild'+side,{building:T('verdict.target.'+p.rebuild.label)})},target(p.rebuild));
  else if(p.inside)rows.push(target(p.inside));
  else if(p.earlier.last>p.earlier.first)rows.push({seconds:p.earlier.last,
   text:T('verdict.endgameTargetAgain'+side,{building:T('verdict.target.'+p.earlier.label)})});
  return rows.sort((a,b)=>a.seconds-b.seconds);
 }

 function battleCard(a,winner,ending){
  const {conversion:c,withdrawal:w}=a.battle_evidence||{};
  if(!c&&!w)return null;
  const rows=[];
  if(c)rows.push({seconds:c.last_seconds,text:T(c.side==='mine'?'verdict.transferObservedMine':'verdict.transferObservedTheirs',{count:c.count})});
  if(w)rows.push({seconds:w.delete_seconds,text:T(w.side==='mine'?'verdict.battleDeleteMine':'verdict.battleDeleteTheirs',{count:w.count})});
  rows.sort((a,b)=>a.seconds-b.seconds);
  rows.push(ending);
  const paired=winner&&c?.side===winner&&w&&w.side!==winner&&a.replay_end?.side===w.side&&
   w.delete_seconds>=c.last_seconds&&w.delete_seconds-c.last_seconds<=90&&
   ending.seconds>=w.delete_seconds&&ending.seconds-w.delete_seconds<=90;
  if(paired)return card('battle-evidence',T('verdict.conversionWithdrawal'),rows,'',winner==='mine'?'good':'bad');
  const title=c&&c.side===winner?T(winner==='mine'?'verdict.battleShortMine':'verdict.battleShortTheirs',{count:c.count}):T('verdict.even');
  return card('endgame-observed',title,rows);
 }

 function pressureTitle(p,winner){
  if(p.both)return T('verdict.bothTargets');
  if(p.attacker!==winner)return T('verdict.even');
  const sites=[p.earlier,p.rebuild||p.inside].filter(Boolean).sort((a,b)=>a.first-b.first);
  const targets=sites.map(site=>T('verdict.target.'+site.label));
  const names=targets.length===1?targets[0]:targets[0]===targets[1]?T('verdict.twoSites',{site:targets[0]}):targets.join(' → ');
  return T(winner==='mine'?'verdict.targetMine':'verdict.targetTheirs',{names});
 }

 function forwardRow(push,winner){
  return {seconds:push.forward.seconds,text:T(winner==='mine'?'verdict.forwardMine':'verdict.forwardTheirs',
   {building:T('verdict.target.'+push.forward.label),distance:push.distance})};
 }

 function raidCard(a,raid,winner,push,ending){
  const {counts,choices,end}=raid;
  const area=choices.find(r=>r.side===winner);
  const rows=choices.map(raidRow);
  const until=a.engine_income?.verified_until_seconds;
  const tenths=Math.round(until*10)%10;
  const summary=Number.isFinite(until)&&until>0&&until<end?
   T('verdict.raidCoverage',{time:mmss(until)+(tenths?'.'+tenths:'')}):T('verdict.noKills');
  // Link a forward foundation order only to subsequent targeting at this same starting TC.
  const hit=push&&area?.site&&area.site[0]===push.home.x&&area.site[1]===push.home.y&&
   area.episodes.find((e,index)=>index>0&&e.first_seconds>push.forward.seconds&&
    e.first_seconds<=end&&e.first_seconds-push.forward.seconds<=120);
  if(hit){
   const title=T(winner==='mine'?'verdict.forwardRaidMine':'verdict.forwardRaidTheirs',
    {building:T('verdict.target.'+push.forward.label)});
   const counter=choices.find(r=>r!==area);
   const facts=counter?T(counter.side==='mine'?'verdict.counterMine':'verdict.counterTheirs',
    {targets:counter.targets,rounds:counter.episodes.length}):'';
   return card('forward-raid',title,[forwardRow(push,winner),
    {seconds:hit.first_seconds,text:T(winner==='mine'?'verdict.repeatMine':'verdict.repeatTheirs',
     {rounds:area.episodes.length,count:area.targets})},ending],[facts,summary].filter(Boolean).join(' '));
  }
  const prior=area?.episodes.some(e=>e.other_side_pressure&&e.first_seconds<end-300);
  const strong=counts?.[winner],weak=counts?.[winner==='mine'?'theirs':'mine'];
  const paired=prior&&end-area.episodes.at(-1).last_seconds<=HORIZON&&strong>=15&&strong>=weak*1.5;
  let title=T('verdict.raidUnconfirmed');
  if(paired)title=T(winner==='mine'?'verdict.raidLeadMine':'verdict.raidLeadTheirs',{mine:counts.mine,theirs:counts.theirs});
  else if(choices.length===2)title=T('verdict.twoRaids',{mine:choices[0].episodes.length,theirs:choices[1].episodes.length});
  else if(area)title=T(winner==='mine'?'verdict.myRaids':'verdict.theirRaids',{rounds:area.episodes.length,count:area.targets});
  if(counts&&Math.max(counts.mine,counts.theirs)>=15)rows.push({text:counts.text});
  if(rows.length<3)rows.push(ending);
  return card('villager-raids',title,rows,summary);
 }

 // Keep single age/queue differences out of verdicts. Show the recorded choices of
 // both players when there is no stronger interaction, including older reports.
 function comparison(a,other,end,ending,counts,unitName,winner){
  const rows=[];
  const title=T('verdict.even');
  if(ending.seconds<600){
   if(counts&&counts.mine+counts.theirs>0)rows.push({text:counts.text});
   return card('short',T('verdict.shortEnd',{time:mmss(Math.round(ending.seconds))}),[...rows,ending]);
  }
  for(const age of [4,3,2]){
   const checkpoints=[a.metrics,other.metrics].map(s=>s?.age_checkpoints?.[AGE_KEY[age]]);
   const [mine,theirs]=checkpoints.map(c=>c?.command_seconds);
   if(checkpoints.every(c=>Number.isFinite(c?.command_seconds)&&c.command_seconds>=end-180&&
      c.command_seconds<end&&!Number.isFinite(c.reached_seconds))){
    const text=T('verdict.bothClicks',{age:AGE(age),mine:mmss(mine),theirs:mmss(theirs)});
    return card('age-orders',T('verdict.beforeArrival',{age:AGE(age)}),[{text},ending]);
   }
  }
  // A collapse in requests can be compared only over two complete, adjacent windows.
  const loser=winner==='mine'?'theirs':'mine';
  if(counts&&end>=600&&winner&&a.replay_end?.side===loser&&!a.metrics?.recording_restored&&!other.metrics?.recording_restored){
   const previous=counts[loser]<=2&&counts[winner]>=10?production(a,other,end-300):null;
   if(previous&&previous[loser]>=10&&previous[loser]>=previous[winner]){
    return card('orders-drop',T(loser==='mine'?'verdict.dropMine':'verdict.dropTheirs',
     {before:previous[loser],after:counts[loser]}),[{text:previous.text},{text:counts.text},ending]);
   }
  }
  const gap=signalsForReview(a,other,end);
  if(gap)rows.push({text:gap});
  if(counts)rows.push({text:counts.text});
  rows.push(ending);
  const [mine,theirs]=counts?.top||[];
  if(mine&&theirs&&mine[1]>=3&&theirs[1]>=3){
   const params={mine:unitName(mine[0]),theirs:unitName(theirs[0]),a:mine[1],b:theirs[1]};
   const same=mine[0]===theirs[0];
   if(!gap)rows.unshift({text:T('verdict.topOrders',params)});
   return card('unit-orders',T(same?'verdict.sameOrders':'verdict.pairOrders',params),rows);
  }
  return card('unconfirmed',title,rows);
 }

 function signalsForReview(a,other,end){
  if(end>=LONG){
   const long=production(a,other,end,LATE);
   if(long&&Math.max(long.mine,long.theirs)>=20&&Math.max(long.mine,long.theirs)>=1.5*Math.min(long.mine,long.theirs))return long.text;
  }
  for(const age of [4,3,2]){
   const mine=reachOf(a.metrics,age),theirs=reachOf(other.metrics,age);
   const latest=Math.max(mine??0,theirs??0);
   if(!latest||latest>end||end-latest>HORIZON)continue;
   if(mine==null||theirs==null)return T(mine==null?'verdict.arrivalTheirs':'verdict.arrivalMine',{age:AGE(age),time:mmss(latest)});
   if(Math.abs(mine-theirs)>=60)return T(mine>theirs?'verdict.ageLate':'verdict.ageEarly',
    {age:AGE(age),a:mmss(mine),b:mmss(theirs),gap:gap(mine-theirs)});
  }
  return null;
 }

 // The summary describes a sustained change. Preserve the end of the game
 // separately so a resignation or deletion cannot become its explanation.
 function conversionFlow(a,other,end){
  const c=a.battle_evidence?.conversion;
  if(!Number.isFinite(c?.workshop_seconds)||!Number.isFinite(c.first_seconds)||
     !Number.isFinite(c.last_seconds)||c.last_seconds<c.first_seconds||!['mine','theirs'].includes(c.side)||
     c.workshop_seconds>=c.first_seconds||c.last_seconds>end||!(c.count>=2))return null;
  const mine=c.side==='mine';
  const defense=mine?a.metrics:other.metrics;
  const monk=queue(defense).find(([time,name])=>name==='Monk'&&time>=c.first_seconds-600&&time<c.first_seconds);
  if(!monk||c.first_seconds-Math.min(monk[0],c.workshop_seconds)<150)return null;
  const [monkTime]=monk;
  const side=mine?'Mine':'Theirs';
  const phases=[
   {seconds:monkTime,text:T('flow.monks'+side)},
   {seconds:c.workshop_seconds,text:T('flow.workshop'+side)},
   {seconds:c.first_seconds,text:T('flow.convert'+side,{count:c.count,until:mmss(Math.round(c.last_seconds))})},
  ].sort((a,b)=>a.seconds-b.seconds);
  const defender=reachOf(defense,3),attacker=reachOf(mine?other.metrics:a.metrics,3);
  const lead=attacker!=null&&defender!=null&&defender-attacker>=60&&defender<=phases[0].seconds;
  const early=monkTime<c.workshop_seconds;
  const timing=monkTime===c.workshop_seconds?'':T('flow.'+(early?'prepared':'responded')+side,
   {gap:gap(monkTime-c.workshop_seconds)});
  const age=lead?T('flow.castle'+side,{gap:gap(defender-attacker)}):'';
  return {title:T('flow.siege'+side),summary:[age,timing].filter(Boolean).join(' '),phases};
 }

 // Compare three consecutive four-minute stretches, not the last batch of units.
 // A switch must persist across both later stretches, with orders on both sides.
 function compositionFlow(a,other,end,unitName){
  const span=240;
  const sides=[a.metrics,other.metrics];
  if(!Number.isFinite(end)||end<3*span||sides.some(s=>!Array.isArray(s?.full_timeline)))return null;
  if(sides.some(s=>s.full_timeline.some(e=>['QUEUE','TRAIN'].includes(e.kind)&&e.seconds<end&&
   (!Number.isFinite(e.amount)||!e.label||/^Unit (?:\d+|\?)$/.test(e.label)))))return null;
  const orders=sides.map(s=>queue(s).filter(([time,name])=>time>=0&&time<end&&!NON_MIL.has(name)));
  const intervals=[];
  for(let start=0;start+span<=end;start+=span){
   const pair=orders.map(list=>{
    const totals=new Map();
    let total=0;
    for(const [time,name,n] of list){
     if(time<start||time>=start+span)continue;
     totals.set(name,(totals.get(name)||0)+n);
     total+=n;
    }
    const [name,count]=[...totals].sort((x,y)=>y[1]-x[1])[0]||[];
    return {name,count,total};
   });
   intervals.push({seconds:start,pair});
  }
  for(let i=intervals.length-3;i>=0;i--){
   const phases=intervals.slice(i,i+3);
   if(end-phases[2].seconds>900)break;
   if(phases.some(p=>p.pair.some(x=>!x.name||x.count<3)))continue;
   const changed=[0,1].filter(index=>{
    const [before,after,later]=phases.map(p=>p.pair[index]);
    return before.name!==after.name&&after.name===later.name&&
     [before,after,later].every(x=>x.count>=5&&x.count>=x.total*0.5);
   });
   if(changed.length!==1)continue;
   const index=changed[0];
   const before=unitName(phases[0].pair[index].name),after=unitName(phases[1].pair[index].name);
   return {title:T(index===0?'flow.switchMine':'flow.switchTheirs',{before,after}),
    summary:T('flow.switchSummary'),phases:phases.map(({seconds,pair})=>({
     seconds,until:seconds+span,text:T('flow.mix',{mine:unitName(pair[0].name),a:pair[0].count,
       theirs:unitName(pair[1].name),b:pair[1].count}),
    }))};
  }
  return null;
 }

 // An upgrade order and repeated orders for that unit line give strategic
 // context for the next push. Neither proves that those units reached it.
 const upgrades={
  Champion:['Two-Handed Swordsman','Militia'],Paladin:['Cavalier','Knight'],
  Hussar:['Light Cavalry','Scout Cavalry'],Halberdier:['Pikeman','Spearman'],
  Arbalester:['Crossbowman','Archer'],
 };
 function upgradeBeforePush(metrics,first){
  const timeline=metrics?.full_timeline||[];
  const tech=timeline.findLast(e=>e.kind==='RESEARCH'&&Object.hasOwn(upgrades,e.label)&&
    e.seconds<first&&first-e.seconds<=600);
  if(!tech)return null;
  const [prior,base]=upgrades[tech.label];
  const started=timeline.some(e=>e.kind==='RESEARCH'&&e.label===prior&&
   e.seconds<tech.seconds&&tech.seconds-e.seconds<=360);
  if(!started)return null;
  const group=queue(metrics).filter(([time,name])=>time>tech.seconds&&time<first&&
   [base,prior,tech.label].includes(name));
  if(!group.length||group.at(-1)[0]-group[0][0]<45)return null;
  return tech;
 }

 function matchFlow(match,local,unitName){
  const a=match?.analysis,other=a?.opponents?.[0];
  if(!other||local.kind==='none'||local.kind==='castle-delay'||a.metrics?.recording_restored||
     other.metrics?.recording_restored)return null;
  const end=a.replay_end?.gg_seconds??a.replay_end?.resign_seconds??a.duration_game_seconds;
  if(!(end>=600))return null;
  const conversion=conversionFlow(a,other,end);
  if(conversion)return conversion;
  const run=endgame()?.campaign?.(a,other,end);
  if(!run)return compositionFlow(a,other,end,unitName);
  const side=run.side==='mine'?'Mine':'Theirs';
  const start=run.earlier||run.from;
  const direct=a.map_view.order_targets_recorded;
  const tech=direct&&!start.economic&&['advance','pressure'].includes(run.type)&&
   upgradeBeforePush(run.side==='mine'?a.metrics:other.metrics,start.seconds);
  const phases=[run.from,run.middle,run.to].map(event=>{
   const who=event.side==='mine'?'Mine':'Theirs';
   if(event.label==='Villager')return {seconds:event.seconds,text:T('flow.villager'+who)};
   const building=T('verdict.target.'+event.label);
   const key=direct?'verdict.endgameTarget':'flow.location';
   const text=T(key+who,{building});
   return {seconds:event.seconds,text};
  });
  if(!direct){
   const both=run.type==='exchange'||run.type==='counter';
   const from=T('verdict.target.'+run.from.label),to=T('verdict.target.'+run.to.label);
   const sites=from===to?from:from+' → '+to;
   const title=both?T('flow.locationsBoth'):T('flow.locations'+side,{sites});
   return {title,phases,summary:T('flow.coordinates')};
  }
  if(tech){
   const unit=unitName(tech.label);
   phases[0]={seconds:tech.seconds,text:T('flow.tech'+side,{unit})};
   phases[1]={seconds:start.seconds,text:T('verdict.endgameTarget'+side,{building:T('verdict.target.'+start.label)})};
   return {title:T('flow.techTitle'+side,{unit}),phases,summary:T('flow.techContext')};
  }
  const title=T(run.type==='exchange'?'flow.exchange':'flow.'+run.type+side);
  return {title,phases,summary:T('flow.span',{span:gap(run.to.seconds-run.from.seconds)})};
 }

 // {tone: 'good' | 'bad' | 'plain', kind, short, text, label}; language: 'ko' | 'en' (default: the page's)
 function of(match,language,unitName=name=>name){
  LANG=language||null;
  try{
   const local=verdictOf(match,unitName);
   const flow=matchFlow(match,local,unitName);
   if(!flow)return local;
   return {...local,flow,title:flow.title,short:flow.title,text:flow.title,tone:'plain'};
  }finally{LANG=null;}
 }
 function verdictOf(match,unitName){
  const a=match?.analysis,result=T(RESULT[match?.result]||'result.unknown'),label=T('verdict.label',{result});
  const reason=text=>({tone:'plain',kind:'none',short:text,text,label});
  if(!a)return reason(T({unavailable:'verdict.noReplay',parser_error:'verdict.failed'}[match?.analysis_status]||'verdict.pending'));
  const other=a.opponents?.length===1?a.opponents[0]:null,dur=Number(a.duration_game_seconds);
  if(!other)return reason(T('verdict.no1v1'));
  if(!(dur>0))return reason(T('verdict.noLength'));
  const winner={win:'mine',loss:'theirs'}[match.result];
  const end=a.replay_end?.gg_seconds??a.replay_end?.resign_seconds??dur;
  const ending=endRow(a.replay_end,dur);
  const battle=battleCard(a,winner,ending);
  if(a.castle_pressure?.length){
   const castle=signals(a,other,end).find(s=>s.kind==='castle-delay'&&winner&&s.worse===(winner==='theirs'));
   if(castle)return {...castle,tone:'plain',title:castle.evidence.title,label};
  }
  if(battle?.kind==='battle-evidence')return {...battle,label};
  const p=endgame()?.pressure(a,other,dur);
  // On newer reports the order at the new foundation has an object target. Require a
  // second recorded event from the defender and their own timely concession.
  if(p?.rebuild&&!p.both&&p.attacker===winner&&a.map_view?.order_targets_recorded&&
     a.replay_end?.side===p.rebuild.side&&ending.seconds>=p.rebuild.first&&ending.seconds-p.rebuild.last<=90){
   const rows=pressureRows(p);
   return {...card('endgame-pressure',T('verdict.newSiteConcession'),[rows[1],rows[2],ending]),label};
  }
  const push=winner&&endgame()?.forwardOrders?.(a,other,winner,end);
  const raid=raidEvidence(match);
  const review=raid.recent&&raidCard(a,raid,winner,push,ending);
  if(review?.kind==='forward-raid')return {...review,label};
  if(push?.response&&a.replay_end?.side===push.home.side&&ending.seconds-push.response.seconds<=120){
   const params={first:T('verdict.target.'+push.forward.label),second:T('verdict.target.'+push.response.label)};
   const rows=[forwardRow(push,winner),{seconds:push.response.seconds,
    text:T(winner==='mine'?'verdict.endgameBuildMine':'verdict.endgameBuildTheirs',{building:params.second})},ending];
   return {...card('forward-response',T('verdict.forwardResponse',params),rows),label};
  }
  if(battle&&battle.title!==T('verdict.even'))return {...battle,label};
  if(review&&(!p||p.attacker!==winner||raid.choices.some(r=>r.side===winner)))return {...review,label};
  if(battle&&!p)return {...battle,label};
  if(p){
   const rows=pressureRows(p);
   const evidence=p.both?[rows[0],pressureRows(p.other)[0]].sort((a,b)=>a.seconds-b.seconds):rows.slice(-2);
   return {...card('endgame-observed',pressureTitle(p,winner),[...evidence,ending]),label};
  }
  const home=a.battle_evidence?.home_pressure;
  if(home){
   const text=T(home.side==='mine'?'verdict.endgameRaidTargetsMine':'verdict.endgameRaidTargetsTheirs',
    {start:mmss(home.first_seconds),end:mmss(home.last_seconds),count:home.count});
   const title=home.side===winner?T(home.side==='mine'?'verdict.endgameRaidMine':'verdict.endgameRaidTheirs'):T('verdict.even');
   return {...card('endgame-observed',title,[{text},ending]),label};
  }
  const counts=raid.state==='found'?raid.counts:production(a,other,end);
  return {...comparison(a,other,end,ending,counts,unitName,winner),label};
 }
 // the list line's other two parts: my Feudal arrival and how far the engine matched this match
 function feudal(match,language){
  const t=reachOf(match?.analysis?.metrics,2),i=I18N(),tr=(k,p)=>i?i.t(k,p,language):k;
  return t!=null?tr('verdict.feudal',{t:mmss(t)}):tr(match?.analysis?'verdict.feudalNone':'verdict.feudalDash');
 }
 function engine(match,language){
  const a=match?.analysis,until=Number(a?.engine_income?.verified_until_seconds),dur=Number(a?.duration_game_seconds),i=I18N(),tr=(k,p)=>i?i.t(k,p,language):k;
  if(!(until>0))return tr('verdict.engineNone');
  return dur>0&&until>=dur-1?tr('verdict.engineAll'):tr('verdict.engineUntil',{t:mmss(until)});
 }
 const api={of,feudal,engine,signals,decidedAge,raidEvidence};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.SSAPOVerdict=api;
})(typeof window==='undefined'?globalThis:window);
