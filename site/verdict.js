/* APP-30: one line that says what most set this match apart ("경기 한 줄 결론"), shown on top of the review
   and, short, on every match in the list (APP-31). It only reads recorded commands and arrivals: production
   commands per age (counted like the 병력 비교 box of civ-matchup.js: duplicates within 0.05 s dropped,
   villagers/trade/fishing/transport/monks not army), age arrivals, villager commands by 15 minutes and the
   match length. Fights, losses and what was alive are not in a replay, so it names the biggest recorded
   difference — never a cause it cannot see. Every match gets a line (a reason line when there is no data). */
(function(root){
 'use strict';
 const AGES=[2,3,4],AGE_KEY={2:'봉건',3:'성주',4:'왕정'};
 const NON_MIL=new Set(['Villager','Trade Cart','Trade Cog','Fishing Ship','Transport Ship','Monk','Missionary']);
 // the same thresholds as civ-matchup.js GAP (APP-19)
 const GAP={few:2,many:5,ratio:0.25,small:10,minSpan:120};
 // APP-33: a difference counts only while it is near enough to the end; long matches look at their last 15 minutes
 const HORIZON=1200,LONG=2400,LATE=900;
 const mmss=s=>Number.isFinite(s)?`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`:'—';
 const gap=s=>{s=Math.round(Math.abs(s));return s<60?`${s}초`:s%60?`${Math.floor(s/60)}분 ${s%60}초`:`${s/60}분`;};
 const reachOf=(m,a)=>{const v=m?.age_checkpoints?.[AGE_KEY[a]]?.reached_seconds;return Number.isFinite(v)?v:null;};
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
 const villagersAt=(side,t)=>side?.checkpoints?.find?.(p=>p.seconds===t)?.villager_requests;
 // every recorded difference big enough to name; worse: true when it is against me
 function signals(a,other,dur){
  const mine=a.metrics||{},theirs=other.metrics||{},out=[];
  const add=(worse,weight,short,text,kind)=>out.push({worse,weight,short,text,kind});
  const reach={mine:{},theirs:{}};
  for(const x of AGES){reach.mine[x]=reachOf(mine,x);reach.theirs[x]=reachOf(theirs,x);}
  // an age only one side reached (the highest such age)
  for(const x of [4,3,2]){
   const m=reach.mine[x]!=null,t=reach.theirs[x]!=null;
   if(m===t)continue;
   const age=AGE_KEY[x];
   add(!m,90,m?`나만 ${age}`:`상대만 ${age}`,m?`나는 ${age}시대에 갔고(${mmss(reach.mine[x])}) 상대는 못 갔어요`:`상대는 ${age}시대에 갔고(${mmss(reach.theirs[x])}) 나는 못 갔어요`,'age-missing');
   break;
  }
  // army in the deciding age
  const decided=decidedAge(mine,theirs,dur);
  if(decided!=null){
   const age=AGE_KEY[decided],qa=queue(mine),qb=queue(theirs);
   const wa=windowOf(reach.mine,dur,decided),wb=windowOf(reach.theirs,dur,decided);
   if(wa&&wb&&(qa.length||qb.length)){
    const n=[army(qa,wa),army(qb,wb)],span=[wa[1]-wa[0],wb[1]-wb[0]];
    const lacks=(x,y,t)=>t>=GAP.minSpan&&y>=GAP.many&&(x<=GAP.few||x<y*GAP.ratio&&x<=GAP.small);
    const counts=`군사 생산 명령 나 ${n[0]} · 상대 ${n[1]}`;
    if(lacks(n[0],n[1],span[0]))add(true,100,`${age} 병력 공백`,`이 경기를 가른 ${age}시대에 내 병력이 ${n[0]<=GAP.few?'거의 없었어요':'크게 모자랐어요'} — ${counts}`,'army-gap');
    else if(lacks(n[1],n[0],span[1]))add(false,100,`상대 ${age} 병력 공백`,`이 경기를 가른 ${age}시대에 상대 병력이 ${n[1]<=GAP.few?'거의 없었어요':'크게 모자랐어요'} — ${counts}`,'army-gap');
    else if(Math.max(...n)>=10&&Math.max(...n)>=2*Math.min(...n))
     add(n[0]<n[1],70,`${age} 병력 ${n[0]}:${n[1]}`,`이 경기를 가른 ${age}시대에 ${n[0]<n[1]?'상대':'내'} 병력 명령이 2배 넘게 많았어요 — ${counts}`,'army-ratio');
    else if(n[0]<=GAP.few&&n[1]<=GAP.few&&Math.min(...span)>=GAP.minSpan)
     add(null,20,`${age} 양쪽 병력 거의 없음`,`이 경기를 가른 ${age}시대엔 양쪽 모두 병력이 거의 없었어요 — ${counts}`,'army-both');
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
   const age=AGE_KEY[best.x],late=best.d>0;
   add(late,50+Math.min(30,Math.abs(best.d)/10),`${age} ${gap(best.d)} ${late?'늦음':'빠름'}`,`${age} 도달이 상대보다 ${gap(best.d)} ${late?'늦었어요':'빨랐어요'} — 나 ${mmss(best.m)} · 상대 ${mmss(best.t)}`,'age-time');
  }
  // villager production by 15 minutes (8 or more apart), in matches that ended within 20 minutes after that
  const v=[villagersAt(a.review?.own,900),villagersAt(a.review?.opponent,900)];
  if(dur>=900&&dur-900<=HORIZON&&v.every(Number.isFinite)&&Math.abs(v[0]-v[1])>=8)
   add(v[0]<v[1],40,`15분 주민 ${v[0]}:${v[1]}`,`15분까지 주민 생산 명령이 나 ${v[0]} · 상대 ${v[1]} — ${v[0]<v[1]?'상대':'내'} 경제가 컸어요`,'villagers');
  // long matches (40 minutes or more): army commands in the last 15 minutes, 1.5 times or more apart
  if(dur>=LONG){
   const w=[dur-LATE,dur],n=[army(queue(mine),w),army(queue(theirs),w)];
   if(Math.max(...n)>=20&&Math.max(...n)>=1.5*Math.min(...n))
    add(n[0]<n[1],60,`마지막 15분 병력 ${n[0]}:${n[1]}`,`마지막 15분 동안 ${n[0]<n[1]?'상대':'내'} 군사 생산 명령이 더 많았어요 — 나 ${n[0]} · 상대 ${n[1]}`,'late-army');
  }
  return out.sort((x,y)=>y.weight-x.weight);
 }
 const RESULT={win:'승리',loss:'패배'};
 // {tone: 'good' | 'bad' | 'plain', kind, short, text, label}
 function of(match){
  const a=match?.analysis,result=RESULT[match?.result]||'결과 미확인',label=`${result} · 가장 큰 차이`;
  const reason=text=>({tone:'plain',kind:'none',short:text,text,label});
  if(!a)return reason({unavailable:'리플이 없어 결론 없음',parser_error:'분석 실패라 결론 없음'}[match?.analysis_status]||'분석 전이라 결론 없음');
  const other=a.opponents?.length===1?a.opponents[0]:null,dur=Number(a.duration_game_seconds);
  if(!other)return reason('1대1 상대 기록이 없어 결론 없음');
  if(!(dur>0))return reason('경기 길이 기록이 없어 결론 없음');
  const all=signals(a,other,dur),want=match.result==='loss'?true:match.result==='win'?false:null;
  const pick=all.find(s=>s.worse!==null&&(want===null||s.worse===want));
  if(pick)return {tone:pick.worse?'bad':'good',kind:pick.kind,short:pick.short,text:pick.text,label};
  const opposite=all.find(s=>s.worse!==null);
  if(opposite){
   const tail=match.result==='loss'?'그런데도 진 경기예요 — 교전·컨트롤은 리플 기록에 없어요':'그런데도 이긴 경기예요 — 교전·컨트롤은 리플 기록에 없어요';
   return {tone:'plain',kind:opposite.kind,short:`${opposite.short}에도 ${result}`,text:`${opposite.text}. ${tail}`,label};
  }
  if(dur<600)return {tone:'plain',kind:'short',short:`${Math.max(1,Math.round(dur/60))}분 만에 끝남`,text:`${mmss(dur)}에 끝난 짧은 경기라 시대·병력 차이가 쌓이기 전에 갈렸어요`,label};
  if(all[0])return {tone:'plain',kind:all[0].kind,short:all[0].short,text:all[0].text,label};
  if(dur>=LONG)return {tone:'plain',kind:'long',short:`${Math.round(dur/60)}분 장기전 · 큰 차이 없음`,text:`${Math.round(dur/60)}분 넘게 이어진 긴 경기예요 — 초반 시대·주민 차이는 오래전 일이고, 마지막 15분 병력 명령도 비슷했어요. 교전·컨트롤은 리플 기록에 없어요`,label};
  return {tone:'plain',kind:'even',short:'큰 차이 없음',text:'시대 도달·병력·주민 명령에서 큰 차이를 찾지 못했어요 — 교전·컨트롤은 리플 기록에 없어요',label};
 }
 // the list line's other two parts: my Feudal arrival and how far the engine matched this match
 function feudal(match){
  const t=reachOf(match?.analysis?.metrics,2);
  return t!=null?`봉건 ${mmss(t)}`:match?.analysis?'봉건 기록 없음':'봉건 —';
 }
 function engine(match){
  const a=match?.analysis,until=Number(a?.engine_income?.verified_until_seconds),dur=Number(a?.duration_game_seconds);
  if(!(until>0))return '엔진 재현 없음';
  return dur>0&&until>=dur-1?'엔진 재현 끝까지':`엔진 재현 ${mmss(until)}까지`;
 }
 const api={of,feudal,engine,signals,decidedAge};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.SSAPOVerdict=api;
})(typeof window==='undefined'?globalThis:window);
