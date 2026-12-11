/* APP-30: one line that says what most set this match apart ("경기 한 줄 결론"), shown on top of the review
   and, short, on every match in the list (APP-31). It only reads recorded commands and arrivals: production
   commands per age (counted like the 병력 비교 box of civ-matchup.js: duplicates within 0.05 s dropped,
   villagers/trade/fishing/transport/monks not army), age arrivals and the match length
   (each signal's hit rate on the published matches: `node scripts/verdict_check.cjs`). Fights, losses and what was alive are not in a replay, so it names the biggest recorded
   difference — never a cause it cannot see. Every match gets a line (a reason line when there is no data). */
(function(root){
 'use strict';
 const AGES=[2,3,4],AGE_KEY={2:'봉건',3:'성주',4:'왕정'};
 const NON_MIL=new Set(['Villager','Trade Cart','Trade Cog','Fishing Ship','Transport Ship','Monk','Missionary']);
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
 function endingRows(ending){
  const rows=[];
  if(ending?.gg_seconds!=null){
   rows.push({seconds:ending.gg_seconds,text:T(ending.side==='mine'?'verdict.endgameGgMine':'verdict.endgameGgTheirs')});
  }
  if(ending?.resign_seconds!=null){
   rows.push({seconds:ending.resign_seconds,text:T(ending.side==='mine'?'verdict.battleResignMine':'verdict.battleResignTheirs')});
  }
  return rows;
 }
 function observedEnding(battle,title=T('verdict.even'),context=''){
  const summary=[context,T('verdict.pendingEvidence')].filter(Boolean).join(' ');
  return {kind:'endgame-observed',tone:'plain',title,short:title,text:title,summary,battle};
 }
 function pressureObservation(attacker,winner,ending,battle){
  const resigned=winner&&attacker!==winner&&ending?.side===attacker&&Number.isFinite(ending.resign_seconds);
  const title=resigned?T(attacker==='mine'?'verdict.pressureThenResignMine':'verdict.pressureThenResignTheirs'):undefined;
  return observedEnding(battle,title);
 }
 function pressureReview(a,other,dur,winner){
  const p=endgame()?.pressure(a,other,dur);
  if(!p){
   const raid=a.battle_evidence?.home_pressure;
   if(!raid)return null;
   const own=raid.side==='mine', title=T(own?'verdict.endgameRaidMine':'verdict.endgameRaidTheirs');
   const text=T(own?'verdict.endgameRaidTargetsMine':'verdict.endgameRaidTargetsTheirs',
    {start:mmss(raid.first_seconds),end:mmss(raid.last_seconds),count:raid.count});
   const battle=[{text},...endingRows(a.replay_end)];
   if(raid.side!==winner)return pressureObservation(raid.side,winner,a.replay_end,battle);
   return {kind:'endgame-home',tone:'plain',title,short:title,text:title,battle};
  }
  const side=p.attacker==='mine'?'Mine':'Theirs';
  const name=site=>T('verdict.target.'+site.label);
  const rows=[{seconds:p.earlier.first,text:T('verdict.endgameTarget'+side,{building:name(p.earlier)})}];
  if(p.rebuild){
   rows.push({seconds:p.rebuild.built,text:T('verdict.endgameBuild'+side,{building:name(p.rebuild)})});
   rows.push({seconds:p.rebuild.first,text:T('verdict.endgameTarget'+side,{building:name(p.rebuild)})});
  }
  if(p.inside){
   const same=p.inside.label===p.earlier.label;
   rows.push({seconds:p.inside.first,text:T((same?'verdict.endgameOtherTarget':'verdict.endgameTarget')+side,{building:name(p.inside)})});
  }
  if(!p.rebuild&&!p.inside&&p.earlier.last-p.earlier.first>=5){
   rows.push({seconds:p.earlier.last,text:T('verdict.endgameTargetAgain'+side,{building:name(p.earlier)})});
  }
  rows.push(...endingRows(p.ending));
  rows.sort((a,b)=>a.seconds-b.seconds);
  if(p.both)return observedEnding(rows,undefined,T('verdict.endgameBoth'));
  if(p.attacker!==winner)return pressureObservation(p.attacker,winner,p.ending,rows);
  const key={rebuild:'Rebuild',breach:'Breach',economy:'Economy'}[p.kind];
  const title=T('verdict.endgame'+key+side);
  return {kind:'endgame-pressure',tone:winner==='mine'?'good':'bad',title,short:title,text:title,
   summary:T('verdict.endgameBasis'),battle:rows};
 }

 function undecided(a,other,dur,label){
  const long=dur>=LONG;
  const window=[Math.max(0,dur-180),dur];
  const aCount=army(queue(a.metrics),window),bCount=army(queue(other.metrics),window);
  const observed=aCount+bCount>0?T('verdict.endgameOrders',{a:aCount,b:bCount}):'';
  const text=[T('verdict.pendingEvidence'),observed].filter(Boolean).join(' ');
  return {tone:'plain',kind:long?'long':'even',short:T(long?'verdict.long':'verdict.even',{n:Math.round(dur/60)}),text,label};
 }

 function raidEvidence(match){
  const a=match?.analysis, raids=a?.villager_raids;
  if(!a)return {state:match?.analysis_status==='pending'?'pending':'unavailable'};
  if(!Object.hasOwn(a,'villager_raids'))return {state:'older'};
  if(!Array.isArray(raids))return {state:'unsupported'};
  if(!raids.length)return {state:'clear'};
  const choices=['mine','theirs'].flatMap(side=>{
   const matches=raids.filter(raid=>raid.side===side);
   const paired=raid=>raid.episodes.some(e=>e.other_side_pressure);
   matches.sort((a,b)=>Number(paired(b))-Number(paired(a))||b.targets-a.targets);
   return matches.length?[{...matches[0],sites:matches.length}]:[];
  });
  const end=a.replay_end?.gg_seconds??a.replay_end?.resign_seconds??a.duration_game_seconds;
  const window=[Math.max(0,end-300),end];
  const mine=army(queue(a.metrics),window),theirs=army(queue(a.opponents?.[0]?.metrics),window);
  return {state:'found',choices,end,mine,theirs};
 }

 function raidVerdict(match,raid,label){
  if(raid.state!=='found'||!['win','loss'].includes(match.result))return null;
  const side=match.result==='win'?'mine':'theirs';
  const area=raid.choices.find(x=>x.side===side);
  if(!area)return null;
  const last=area.episodes.at(-1).last_seconds;
  const prior=area.episodes.some(e=>e.other_side_pressure&&e.first_seconds<raid.end-300);
  const [strong,weak]=side==='mine'?[raid.mine,raid.theirs]:[raid.theirs,raid.mine];
  if(!prior||raid.end-last>1200||strong<15||strong<weak*1.5)return null;
  const short=T(side==='mine'?'verdict.raidLeadMine':'verdict.raidLeadTheirs');
  return {tone:side==='mine'?'good':'bad',kind:'villager-raids',short,text:short,label};
 }

 function battleReview(a,mine,theirs,winner){
  const {conversion:transfer,withdrawal}=a.battle_evidence||{};
  if(!transfer&&!withdrawal)return null;
  const phase=[];
  if(transfer){
   const home=transfer.side==='mine';
   const ownAge=reachOf(mine,3),opponentAge=reachOf(theirs,3);
   if(ownAge!=null&&opponentAge!=null&&Math.abs(ownAge-opponentAge)>=60&&
      Math.max(ownAge,opponentAge)<=transfer.first_seconds){
    phase.push({text:T('verdict.battleAges',{mine:mmss(ownAge),theirs:mmss(opponentAge)})});
   }
   if(Number.isFinite(transfer.workshop_seconds)){
    phase.push({seconds:transfer.workshop_seconds,text:T(home?'verdict.battleWorkshopTheirs':'verdict.battleWorkshopMine')});
   }
   phase.push({seconds:transfer.first_seconds,
    text:T(home?'verdict.battleTransferMine':'verdict.battleTransferTheirs',{count:transfer.first_count})});
   if(transfer.last_seconds>transfer.first_seconds){
    phase.push({seconds:transfer.last_seconds,text:T('verdict.battleTransferTotal',{count:transfer.count})});
   }
  }
  if(withdrawal){
   const home=withdrawal.side==='mine';
   phase.push({seconds:withdrawal.delete_seconds,
    text:T(home?'verdict.battleDeleteMine':'verdict.battleDeleteTheirs',{count:withdrawal.count})});
   phase.push({seconds:withdrawal.resign_seconds,text:T(home?'verdict.battleResignMine':'verdict.battleResignTheirs')});
  }else{
   phase.push(...endingRows(a.replay_end));
  }
  phase.sort((a,b)=>(a.seconds??-1)-(b.seconds??-1));
  const winnerConverted=transfer?.side===winner;
  const loserWithdrew=withdrawal?.side===(winner==='mine'?'theirs':winner==='theirs'?'mine':null);
  if(!winnerConverted&&!loserWithdrew)return observedEnding(phase);
  const mineBenefits=winner==='mine';
  const title=T(winnerConverted?(mineBenefits?'verdict.battleTitleMine':'verdict.battleTitleTheirs'):'verdict.battleTitleWithdrawal',
   {count:transfer?.count});
  const short=winnerConverted?T(mineBenefits?'verdict.battleShortMine':'verdict.battleShortTheirs',{count:transfer.count}):title;
  const pressureBroke=winnerConverted&&loserWithdrew&&
   withdrawal.delete_seconds>=transfer.last_seconds&&withdrawal.delete_seconds-transfer.last_seconds<=90;
  const summary=pressureBroke?T(mineBenefits?'verdict.battleDefenseMine':'verdict.battleDefenseTheirs'):'';
  return {tone:mineBenefits?'good':'bad',kind:'battle-evidence',title,short,text:title,summary,battle:phase};
 }

 // {tone: 'good' | 'bad' | 'plain', kind, short, text, label}; language: 'ko' | 'en' (default: the page's)
 function of(match,language){
  LANG=language||null;
  try{return verdictOf(match);}finally{LANG=null;}
 }
 function verdictOf(match){
  const a=match?.analysis,result=T(RESULT[match?.result]||'result.unknown'),label=T('verdict.label',{result});
  const reason=text=>({tone:'plain',kind:'none',short:text,text,label});
  if(!a)return reason(T({unavailable:'verdict.noReplay',parser_error:'verdict.failed'}[match?.analysis_status]||'verdict.pending'));
  const other=a.opponents?.length===1?a.opponents[0]:null,dur=Number(a.duration_game_seconds);
  if(!other)return reason(T('verdict.no1v1'));
  if(!(dur>0))return reason(T('verdict.noLength'));
  const want=match.result==='loss'?true:match.result==='win'?false:null;
  const winner=want===null?null:want?'theirs':'mine';
  const battle=battleReview(a,a.metrics,other.metrics,winner);
  if(battle)return {...battle,label};
  const all=signals(a,other,dur);
  const pick=all.find(s=>s.worse!==null&&(want===null||s.worse===want));
  const raid=pick?.kind!=='castle-delay'&&raidVerdict(match,raidEvidence(match),label);
  if(raid)return raid;
  const pressure=pick?.kind!=='castle-delay'&&pressureReview(a,other,dur,winner);
  if(pressure)return {...pressure,label};
  if(pick)return {tone:pick.worse?'bad':'good',kind:pick.kind,short:pick.short,text:pick.text,label,evidence:pick.evidence};
  const opposite=all.find(s=>s.worse!==null);
  if(opposite){
   const tail=T(match.result==='loss'?'verdict.stillLost':'verdict.stillWon');
   return {tone:'plain',kind:opposite.kind,short:T('verdict.despite',{short:opposite.short,result}),text:`${opposite.text}. ${tail}`,label};
  }
  if(dur<600)return {tone:'plain',kind:'short',short:T('verdict.shortGame',{n:Math.max(1,Math.round(dur/60))}),text:T('verdict.shortGameText',{t:mmss(dur)}),label};
  return undecided(a,other,dur,label);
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
