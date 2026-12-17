/* APP-37: "what should I have done at this moment?" — the state observed up to a chosen time, three options
   (keep pushing / go around / switch to economy) with what each needs, and what really happened afterwards.

   Everything comes from data already stored with the match: state_curve (resource totals the recording keeps),
   metrics.full_timeline (production, build, research and market commands), age_checkpoints and
   map_view (start buildings, unit commands with the size of the selected group). Rules kept here:
   - nothing later than the chosen time goes into the state or the options; later events are listed apart;
   - a production order is an order, never a unit that exists; a selected group is a count seen at one time,
     and a smaller group later is not a number of losses;
   - the resource total cannot say a cost is affordable: below the cost it is "short", otherwise the
     per-resource stock still has to be checked (the stored data has no verified per-resource stock);
   - what the opponent did is known from the replay, not from what the player saw then: it is tagged;
   - no win rates. */
(function(global){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const I18N=()=>global.SSAPOI18n||(typeof module==='object'&&typeof require==='function'?require('./i18n.js'):null);
  const T=(key,params)=>{const i=I18N();return i?i.t(key,params):key;};
  const TERM=word=>{const i=I18N();return i?i.term(word):word;};
  const LOC=()=>{const i=I18N();return i?i.locale():'ko-KR';};
  const clock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  const num=v=>Number(v).toLocaleString(LOC());
  const AGES=['암흑','봉건','성주','왕정'];
  const CIVILIAN=new Set(['Villager','Trade Cart','Trade Cog','Fishing Ship','Transport Ship']);
  // wood / gold cost of siege units and wood / stone of a Town Center (standard values of the game)
  const SIEGE={'Bombard Cannon':[225,225],'Houfnice':[225,225],'Trebuchet':[200,200],'Battering Ram':[160,75],'Capped Ram':[160,75],'Siege Ram':[160,75],
    'Mangonel':[160,135],'Onager':[160,135],'Siege Onager':[160,135],'Scorpion':[75,75],'Heavy Scorpion':[75,75]};
  const TOWN_CENTER=[275,100];
  const KEY_BUILDINGS=new Set(['Town Center','Castle','Krepost','Donjon','Siege Workshop','Bombard Tower','Keep','Guard Tower','Watch Tower']);
  const WALLS=/Wall|Gate/;
  const timeline=metrics=>metrics?.full_timeline||metrics?.timeline||[];
  const finite=Number.isFinite;

  function ageAt(metrics,at){
    let age=AGES[0],since=0,basis='start',clicking=null;
    for(const name of AGES.slice(1)){
      const point=metrics?.age_checkpoints?.[name]||{},reached=point.reached_seconds,clicked=point.command_seconds??metrics?.age_commands?.[name];
      if(finite(reached)&&reached<=at){age=name;since=reached;basis='reached';clicking=null;}
      else if(finite(clicked)&&clicked<=at){clicking={age:name,seconds:clicked};break;}
      else break;
    }
    return {age,index:AGES.indexOf(age),since,basis,clicking};
  }
  // the observation at or just before the chosen time; a 5-column curve also carries object counts
  function resourcesAt(curve,at){
    if(!curve||!Array.isArray(curve.points))return null;
    let found=null;
    // same clock second counts as "at": 1805.2 s is shown as 30:05, like the chosen 30:05
    for(const p of curve.points){if(!Array.isArray(p)||!finite(p[0]))continue;if(Math.floor(p[0])>at)break;found=p;}
    if(!found)return null;
    const wide=found.length===5;
    return {seconds:found[0],own:found[1],opponent:found[wide?3:2]};
  }
  function orders(metrics,from,to,military){
    const out={};
    for(const e of timeline(metrics)){
      if(e.kind!=='QUEUE'||!(e.seconds>from&&e.seconds<=to)||!(e.amount>0))continue;
      if(military&&CIVILIAN.has(e.label))continue;
      out[e.label]=(out[e.label]||0)+e.amount;
    }
    return Object.entries(out).sort((a,b)=>b[1]-a[1]).map(([label,amount])=>({label,amount}));
  }
  const builds=(metrics,from,to,filter)=>timeline(metrics).filter(e=>e.kind==='BUILD'&&e.seconds>from&&e.seconds<=to&&filter(e.label));
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  // one row per selected group seen in the window: its latest command
  function groups(activity,side,from,to){
    const seen=new Map();
    for(const e of activity||[]){
      if(e.side!==side||!(e.seconds>from&&e.seconds<=to)||!Number.isInteger(e.selected_count)||!Number.isInteger(e.group))continue;
      seen.set(e.group,e);
    }
    return [...seen.values()].sort((a,b)=>b.selected_count-a.selected_count||b.seconds-a.seconds);
  }
  function affordable(total,cost){
    const sum=cost.reduce((a,b)=>a+b,0);
    return !finite(total)?'unknown':total<sum?'short':'check';
  }

  // Compare the players using only evidence available at the selected game time.
  // Pressure, income and age access describe different advantages, not win odds.
  const fieldControl=global.SSAPOFieldControl||(typeof require==='function'?require('./field-control.js'):null);
  const endgame=global.SSAPOEndgame||(typeof require==='function'?require('./endgame.js'):null);
  const sideKey=index=>index===0?'Mine':'Theirs';
  function incomeEdge(income,now){
    if(!finite(income?.verified_until_seconds)||income.verified_until_seconds<now||
       !Array.isArray(income.points))return null;
    const to=income.points.findLast(p=>p[0]<=now);
    if(!to||now-to[0]>10)return null;
    const from=income.points.findLast(p=>p[0]<=to[0]-180);
    if(!from||to[0]-from[0]!==180||[from,to].some(p=>p.length!==9||!p.every(finite)))return null;
    const gains=to.map((value,i)=>value-from[i]);
    if(gains.some(v=>v<0))return null;
    const total=offset=>gains.slice(offset,offset+4).reduce((sum,n)=>sum+n,0);
    const mine=total(1),theirs=total(5);
    if(Math.abs(mine-theirs)<150||Math.max(mine,theirs)<1.2*Math.min(mine,theirs))return null;
    return {index:mine>theirs?0:1,kind:'income',reason:T('edge.income',{mine:num(mine),theirs:num(theirs)})};
  }

  function pressureEdge(a,other,now){
    const view=a.map_view;
    if(!view?.command_activity?.length)return null;
    const from=Math.max(0,now-180);
    const base=endgame?.basePressure?.(a,other,from,now);
    const orders=base?.counts;
    const activity=view.command_activity.filter(e=>e.seconds>=from&&e.seconds<=now);
    let field=fieldControl?.summarize({...view,command_activity:activity},now);
    const sparse=field&&field.total<30&&now>=300&&!orders?.some(n=>n>=2);
    if(sparse){
      const longer=view.command_activity.filter(e=>e.seconds>=now-300&&e.seconds<=now);
      field=fieldControl.summarize({...view,command_activity:longer},now);
    }
    const {away=0,home=0,middle=0}=field?.seconds||{};
    const minutes=sparse?5:3;
    // A longer lookback can describe earlier pressure, but not who leads now.
    const threshold=sparse?70:40;
    const concentrated=field&&Math.max(home,away)>=threshold&&Math.max(home,away)>=field.total*0.7;
    const contact=concentrated?(away>home?0:1):null;
    const contactReason=()=>T('edge.contact'+sideKey(contact),
      {minutes,part:Math.round(Math.max(home,away)),total:Math.round(field.total)});
    if(orders&&Math.max(...orders)>=2){
      const [mine,theirs]=orders;
      const index=mine>theirs?0:1;
      const conflict=contact!=null&&contact!==index;
      const disputed=conflict||Math.min(mine,theirs)*2>=Math.max(mine,theirs);
      const reason=T('edge.targets',{mine,theirs});
      if(disputed)return {index:null,kind:'pressure',reason:reason+(conflict?' '+contactReason():'')};
      if(base.economic[index])return {index,kind:'economic',reason:reason+' '+T('edge.risk'+sideKey(index))};
      return {index,kind:'pressure',reason};
    }
    if(field&&middle>=threshold&&middle>=field.total*0.7&&!orders?.some(n=>n>0)){
      return {index:null,kind:'central',reason:T('edge.center',{minutes,part:Math.round(middle),total:Math.round(field.total)})};
    }
    if(contact==null||(!sparse&&orders?.[1-contact]))return null;
    return {index:contact,kind:sparse?'earlier':'initiative',reason:contactReason()};
  }

  function forwardSiege(a,other,now){
    const bases=['mine','theirs'].map(side=>a.map_view?.initial_buildings?.filter(b=>b.side===side&&b.label==='Town Center'));
    if(bases.some(rows=>rows?.length!==1))return null;
    const forward=[a.metrics,other.metrics].map((metrics,i)=>builds(metrics,now-180,now,name=>name==='Siege Workshop')
      .some(b=>distance(b,bases[1-i][0])+8<distance(b,bases[i][0])));
    if(forward[0]===forward[1])return null;
    const index=forward[0]?0:1;
    return {index,reason:T('edge.forward'+sideKey(index))};
  }

  // When the age gap is the only clear edge, explain how the other player
  // is using that time. Construction and research orders can still be cancelled.
  function ageContext(metrics,ages,index,now){
    const behind=1-index,leader=ages[index],trailer=ages[behind];
    if(leader.index!==3||trailer.index!==2)return null;
    const side=sideKey(index);
    if(trailer.clicking?.age===leader.age){
      return {title:T('edge.closing'+side),reason:T('edge.click'+side,{time:clock(Math.round(trailer.clicking.seconds))})};
    }
    const upgrading=timeline(metrics[behind]).some(e=>e.kind==='RESEARCH'&&e.seconds>=leader.since&&
      e.seconds>now-180&&e.seconds<=now&&['Elite Skirmisher','Cavalier','Hussar','Paladin','Onager'].includes(e.label));
    if(upgrading)return {title:T('edge.response'+side),reason:T('edge.tech'+side)};
    const sites=metrics.map(m=>new Set(builds(m,0,now,name=>name==='Town Center')
      .filter(e=>finite(e.x)&&finite(e.y)).map(e=>[e.x,e.y].join(','))).size);
    if(sites[behind]-sites[index]>=2){
      return {title:T('edge.expand'+side),reason:T('edge.towns'+side,{n:sites[behind]-sites[index]})};
    }
    return null;
  }

  function advantageAt(a,seconds){
    const other=a?.opponents?.length===1?a.opponents[0]:null;
    const unknown={side:'unknown',title:T('edge.unknown'),reason:T('edge.sparse')};
    if(!a?.metrics||!other?.metrics||!finite(seconds)||seconds<0||
       a.metrics.recording_restored||other.metrics.recording_restored)return unknown;
    const end=a.replay_end?.gg_seconds??a.replay_end?.resign_seconds??a.duration_game_seconds;
    const now=finite(end)?Math.min(seconds,end):seconds;
    const ages=[a.metrics,other.metrics].map(s=>ageAt(s,now));
    const [me,them]=ages;
    const pressure=pressureEdge(a,other,now);
    const c=a.battle_evidence?.conversion;
    if(c&&['mine','theirs'].includes(c.side)&&finite(c.first_seconds)&&now>=c.first_seconds&&now-c.first_seconds<=90){
      const count=finite(c.last_seconds)&&now>=c.last_seconds?c.count:c.first_count;
      if(finite(count)&&count>=2){
        const index=c.side==='mine'?0:1;
        const defending=pressure?.index===1-index&&pressure.kind!=='earlier';
        const title=T('edge.'+(defending?'defense':'conversion')+sideKey(index));
        const reason=T('edge.transfer'+sideKey(index),{count});
        return {side:c.side,title,reason:defending?pressure.reason+' '+reason:reason};
      }
    }
    const edges=[];
    if(me.index!==them.index&&me.index>0&&them.index>0){
      const index=me.index>them.index?0:1;
      const elapsed=Math.round(now-ages[index].since);
      const m=Math.floor(elapsed/60),s=elapsed%60;
      const advantage=elapsed>=60?T('edge.window',{time:T(s?'verdict.gapMS':'verdict.gapM',{m,s})}):'';
      edges.push({index,kind:'age',reason:T('edge.ages',{mine:TERM(me.age),theirs:TERM(them.age)})+advantage});
    }
    const income=incomeEdge(a.engine_income,now);
    if(income)edges.push(income);
    if(pressure&&!['central','earlier'].includes(pressure.kind))edges.push(pressure);
    if(edges.length){
      const first=edges[0];
      const counter=edges.find(e=>e.index!==null&&e.index!==first.index);
      const reason=edges.map(e=>e.reason).join(' ');
      if(counter){
        const labels=[first,counter].map(e=>T('edge.'+e.kind+sideKey(e.index)));
        return {side:'mixed',title:labels.join(' · '),reason};
      }
      if(first.index===null)return {side:'mixed',title:T('edge.both'),reason};
      const kind=edges.filter(e=>e.index!==null).length>1?'ahead':first.kind;
      const side=first.index===0?'mine':'theirs';
      const context=kind==='age'&&ageContext([a.metrics,other.metrics],ages,first.index,now);
      if(context)return {side,title:context.title,reason:reason+' '+context.reason};
      return {side,title:T('edge.'+kind+sideKey(first.index)),reason};
    }
    const prep=forwardSiege(a,other,now);
    if(prep)return {side:prep.index===0?'mine':'theirs',title:T('edge.siege'+sideKey(prep.index)),reason:prep.reason};
    if(me.index===them.index&&me.index>0&&now-Math.max(me.since,them.since)<=120&&Math.abs(me.since-them.since)>=60){
      const index=me.since<them.since?0:1;
      return {side:'mixed',title:T('edge.caught'+sideKey(index)),reason:T('edge.sameAge',{age:TERM(me.age)})};
    }
    if(pressure?.kind==='central')return {side:'mixed',title:T('edge.centerTitle'),reason:pressure.reason};
    if(pressure?.kind==='earlier')return {side:'mixed',title:T('edge.earlier'+sideKey(pressure.index)),reason:pressure.reason};
    if(me.index===them.index&&me.index>0){
      return {...unknown,reason:T('edge.level',{age:TERM(me.age)})};
    }
    return unknown;
  }

  function advantageHtml(edge){
    if(!edge)return '';
    return `<div class="position-edge edge-${edge.side}"><strong>${esc(edge.title)}</strong><span>${esc(edge.reason)}</span></div>`;
  }

  function at(analysis,seconds){
    const other=analysis?.opponents?.length===1?analysis.opponents[0]:null;
    if(!analysis||!other)return null;
    const mine=analysis.metrics||{},theirs=other.metrics||{},view=analysis.map_view||null,activity=view?.command_activity||null;
    const now=Math.max(0,Number(seconds)||0);
    const ages=[ageAt(mine,now),ageAt(theirs,now)];
    const resources=resourcesAt(analysis.state_curve,now);
    const made=analysis.units_made&&finite(analysis.units_made.until_seconds)&&now<=analysis.units_made.until_seconds?analysis.units_made:null;
    const army=[mine,theirs].map((m,i)=>({
      ordered:orders(m,-1,now,true),recent:orders(m,now-120,now,true),main:orders(m,now-300,now,true)[0]||null,
      groups:groups(activity,i?'theirs':'mine',now-60,now+0.999).slice(0,5),
    }));
    const key=label=>KEY_BUILDINGS.has(label);
    const start=(view?.initial_buildings||[]);
    const buildings=[mine,theirs].map((m,i)=>{
      const side=i?'theirs':'mine',rows=builds(m,-1,now,key);
      const home=start.find(b=>b.side===side&&b.label==='Town Center')||null;
      return {home,orders:rows,extraTc:rows.filter(e=>e.label==='Town Center').length,
        walls:start.filter(b=>b.side===side&&/Wall/.test(b.label)).length,gates:start.filter(b=>b.side===side&&/Gate/.test(b.label)).length,
        wallOrders:builds(m,-1,now,label=>WALLS.test(label)).length};
    });
    const siegeOrders=timeline(mine).filter(e=>e.kind==='QUEUE'&&e.amount>0&&e.seconds<=now&&Object.hasOwn(SIEGE,e.label));
    const lastSiege=siegeOrders.at(-1)||null;
    const siege=lastSiege?{label:lastSiege.label,cost:SIEGE[lastSiege.label],ordered:siegeOrders
      .filter(e=>e.label===lastSiege.label).reduce((a,e)=>a+e.amount,0)}:null;
    const market=timeline(mine).filter(e=>(e.kind==='SELL'||e.kind==='BUY')&&e.seconds<=now);
    const stoneSold=market.filter(e=>e.kind==='SELL'&&e.label==='돌');
    // my commands on a point where the opponent ordered a key building (within 2 tiles), last minute
    const targets=theirs?builds(theirs,-1,now,key):[];
    const onTarget=(from,to)=>(activity||[]).filter(e=>e.side==='mine'&&e.seconds>from&&e.seconds<=to&&e.kind!=='MOVE'&&Number.isInteger(e.selected_count))
      .map(e=>({e,target:targets.find(b=>finite(b.x)&&distance(b,e)<=2)})).filter(row=>row.target);
    const pressing=onTarget(now-60,now);
    // the nearest key building of the opponent to my biggest recent group
    const lead=army[0].groups[0]||null;
    const front=lead&&targets.length?targets.filter(b=>finite(b.x)).map(b=>({b,d:distance(b,lead)})).sort((a,b)=>a.d-b.d)[0]:null;
    const state={seconds:now,duration:analysis.duration_game_seconds,ages,resources,made,army,buildings,siege,market,stoneSold,pressing,front,
      farms:builds(theirs,now-300,now,label=>label==='Farm').length,restored:!!(mine.recording_restored||theirs.recording_restored),hasMap:!!activity};
    // The scrubber displays full seconds. Include events stamped within that second,
    // consistent with the stockpile and selected-group readout above.
    state.edge=advantageAt(analysis,Number.isInteger(now)?now+0.999:now);
    state.options=options(state);
    state.priority=priority(state);
    state.after=after(analysis,state,targets);
    return state;
  }

  function options(s){
    const [me,them]=s.ages,total=s.resources?.own;
    const push={key:'push',need:null,status:'unknown',cost:null};
    if(s.siege){push.cost=s.siege.cost;push.status=affordable(total,s.siege.cost);}
    else if(me.index<2)push.status='age';
    const flank={key:'flank',status:'scout'};
    const boom={key:'boom',cost:TOWN_CENTER,status:me.index<2?'age':affordable(total,TOWN_CENTER)};
    return [push,flank,boom];
  }
  // a first option only when the recorded state supports it; otherwise the conditions alone are shown
  function priority(s){
    const [me,them]=s.ages,own=s.army[0];
    const active=(own.groups[0]?.selected_count||0)>=8||own.recent.reduce((a,o)=>a+o.amount,0)>=5;
    const idle=!own.groups.length&&!own.recent.length;
    if(me.index>them.index&&active)return {key:'push',why:'lead'};
    if(me.index>=2&&me.index<=them.index&&idle&&s.buildings[0].extraTc<s.buildings[1].extraTc)return {key:'boom',why:'behindEconomy'};
    return null;
  }
  // what the recording shows after the chosen time: listed apart, never used above
  function after(analysis,s,targets){
    const other=analysis.opponents[0],mine=analysis.metrics||{},theirs=other.metrics||{},activity=analysis.map_view?.command_activity||[];
    const now=s.seconds,until=now+300,rows=[];
    const before=new Set(s.army[0].groups.map(g=>g.group));
    const seen=new Set();let shown=0;
    for(const e of activity){
      if(e.seconds<=now+0.999)continue;
      if(e.side!=='mine'||!(e.seconds>now&&e.seconds<=until)||!Number.isInteger(e.selected_count)||!Number.isInteger(e.group))continue;
      const target=e.kind!=='MOVE'?targets.find(b=>finite(b.x)&&distance(b,e)<=2):null;
      if(target&&e.selected_count>=2&&!seen.has('t'+e.group+target.label+target.x)){seen.add('t'+e.group+target.label+target.x);rows.push({seconds:e.seconds,kind:'target',count:e.selected_count,label:target.label,built:target.seconds});}
      if(e.selected_count>=5&&!before.has(e.group)&&!seen.has('g'+e.group)&&shown<4){seen.add('g'+e.group);shown++;rows.push({seconds:e.seconds,kind:'group',count:e.selected_count});}
    }
    // a market trade followed within 20 s by a siege order
    const mineLine=timeline(mine).filter(e=>e.seconds>now&&e.seconds<=until);
    let last=-1e9;
    for(const e of mineLine){
      if(e.kind!=='QUEUE'||!SIEGE[e.label]||e.seconds-last<30)continue;
      const trades=mineLine.filter(x=>(x.kind==='SELL'||x.kind==='BUY')&&x.seconds<=e.seconds&&x.seconds>e.seconds-20);
      const amount=mineLine.filter(x=>x.kind==='QUEUE'&&x.label===e.label&&x.seconds>=e.seconds&&x.seconds<e.seconds+10).reduce((a,x)=>a+(x.amount||0),0);
      rows.push({seconds:trades[0]?.seconds??e.seconds,kind:trades.length?'tradeSiege':'siege',label:e.label,amount,trades:trades.length});
      last=e.seconds;
    }
    for(const e of builds(mine,now,until,label=>label==='Town Center'))rows.push({seconds:e.seconds,kind:'myTc'});
    [[mine,'mine'],[theirs,'theirs']].forEach(([m,side])=>AGES.slice(1).forEach(age=>{
      const reached=m.age_checkpoints?.[age]?.reached_seconds;
      if(finite(reached)&&reached>now)rows.push({seconds:reached,kind:'age',side,age});
    }));
    return rows.sort((a,b)=>a.seconds-b.seconds);
  }

  /* ---------- screen ---------- */
  const seek=(seconds,text)=>`<button type="button" class="moment-at" data-moment-seek="${Number(seconds).toFixed(2)}" title="${esc(T('moment.seekTitle'))}">${esc(text??clock(seconds))}</button>`;
  const replayOnly=()=>`<span class="moment-tag" title="${esc(T('moment.replayOnlyTitle'))}">${esc(T('moment.replayOnly'))}</span>`;
  const costText=cost=>cost?T(cost===TOWN_CENTER?'moment.costWoodStone':'moment.costWoodGold',{a:num(cost[0]),b:num(cost[1]),wood:TERM('목재'),gold:TERM('금'),stone:TERM('돌')}):'';
  function statusText(status,total,cost,at){
    const sum=cost?cost[0]+cost[1]:0;
    if(status==='short')return T('moment.statusShort',{t:clock(at),total:num(total),sum:num(sum)});
    if(status==='check')return T('moment.statusCheck',{t:clock(at),total:num(total),sum:num(sum)});
    if(status==='age')return T('moment.statusAge');
    return T('moment.statusUnknown');
  }
  function sideCell(s,i,name){
    const age=s.ages[i],army=s.army[i],b=s.buildings[i],other=i===1;
    const ageLine=`${esc(TERM(age.age))}${age.basis==='reached'?` · ${T('moment.since',{t:''})}${seek(age.since)}`:''}${age.clicking?` · ${T('moment.clicking',{age:esc(TERM(age.clicking.age)),t:''})}${seek(age.clicking.seconds)}`:''}`;
    const total=s.resources?(other?s.resources.opponent:s.resources.own):null;
    const res=s.resources?`${seek(s.resources.seconds)} ${T('moment.total',{n:num(total)})}`:T('moment.noTotal');
    const groupLine=army.groups.length?army.groups.map(g=>`${seek(g.seconds)} ${T('moment.group',{n:num(g.selected_count)})}`).join(' · '):T(s.hasMap?'moment.noGroup':'moment.noMap');
    const madeSide=s.made?(other?s.made.opponent:s.made.own):null;
    const madeLine=madeSide?Object.entries(madeSide).filter(([k])=>!CIVILIAN.has(k)).map(([k,v])=>`${esc(name(k))} ${num(v)}`).join(' · '):'';
    const orderLine=army.ordered.length?army.ordered.slice(0,4).map(o=>`${esc(name(o.label))} ${num(o.amount)}`).join(' · '):T('moment.noOrders');
    const buildLine=b.orders.length?b.orders.slice(-4).map(e=>`${seek(e.seconds)} ${esc(name(e.label))}`).join(' · '):T('moment.noBuilds');
    return `<div class="moment-side"><h5>${T(other?'common.opp':'common.me')}${other?' '+replayOnly():''}</h5><dl>`
      +`<dt>${T('moment.rowAge')}</dt><dd>${ageLine}</dd>`
      +`<dt>${T('moment.rowResources')}</dt><dd>${res}</dd>`
      +`<dt>${T('moment.rowGroups')}</dt><dd>${groupLine}</dd>`
      +(madeLine?`<dt>${T('moment.rowMade',{t:clock(s.made.until_seconds)})}</dt><dd>${madeLine}</dd>`:'')
      +`<dt>${T('moment.rowOrders')}</dt><dd>${orderLine}</dd>`
      +`<dt>${T('moment.rowBuilds')}</dt><dd>${buildLine}</dd></dl></div>`;
  }
  function optionCard(s,o,name){
    const [me,them]=s.ages,own=s.army[0],enemy=s.army[1],total=s.resources?.own,at=s.resources?.seconds;
    const first=s.priority?.key===o.key;
    const lines=[];
    const list=rows=>rows.slice(0,3).map(r=>`${esc(name(r.label))} ${num(r.amount)}`).join(' · ');
    if(o.key==='push'){
      lines.push(['need',s.siege?`${T('moment.pushNeed',{unit:esc(name(s.siege.label)),cost:costText(s.siege.cost)})} ${statusText(o.status,total,o.cost,at)}`:T(o.status==='age'?'moment.statusAge':'moment.noSiegeOrder')]);
      const gain=[];
      if(me.index>them.index)gain.push(T('moment.gainLead',{a:esc(TERM(me.age)),b:esc(TERM(them.age))}));
      if(s.front)gain.push(`${T('moment.gainTarget',{label:esc(name(s.front.b.label)),d:Math.round(s.front.d)})} ${seek(s.front.b.seconds)} ${replayOnly()}`);
      if(s.pressing.length)gain.push(`${T('moment.gainPressing',{n:num(s.pressing.at(-1).e.selected_count),label:esc(name(s.pressing.at(-1).target.label))})} ${seek(s.pressing.at(-1).e.seconds)}`);
      lines.push(['gain',gain.join(' ')||T('moment.gainNone')]);
      lines.push(['risk',(enemy.recent.length?`${T('moment.riskEnemyOrders',{list:list(enemy.recent)})} ${replayOnly()}`:T('moment.riskEnemyQuiet'))+(s.buildings[1].orders.some(e=>e.label==='Castle')?' '+T('moment.riskCastle'):'')]);
      if(first&&s.siege)lines.push(['do',T(own.main?'moment.pushDo':'moment.pushDoPlain',{unit:own.main?esc(name(own.main.label)):'',siege:esc(name(s.siege.label)),cost:costText(s.siege.cost)})]);
      else lines.push(['when',T('moment.pushWhen')]);
    }else if(o.key==='flank'){
      const b=s.buildings[1];
      lines.push(['need',b.walls||b.gates||b.wallOrders?T('moment.flankNeedWalls',{w:num(b.walls),g:num(b.gates),o:num(b.wallOrders)}):T(s.hasMap?'moment.flankNeedOpen':'moment.flankNeedNoMap')]);
      const gain=[];
      if(b.extraTc)gain.push(T('moment.flankGainTc',{n:num(b.extraTc)}));
      if(s.farms)gain.push(T('moment.flankGainFarms',{n:num(s.farms)}));
      lines.push(['gain',gain.length?`${gain.join(' ')} ${replayOnly()}`:T('moment.flankGainNone')]);
      lines.push(['risk',T(s.siege?'moment.flankRiskSiege':'moment.flankRisk')]);
      lines.push(['when',T('moment.flankWhen')]);
    }else{
      lines.push(['need',o.status==='age'?T('moment.boomAge'):`${T('moment.boomNeed',{cost:costText(TOWN_CENTER)})} ${statusText(o.status,total,o.cost,at)}`]);
      if(s.stoneSold.length){const sold=s.stoneSold.reduce((a,e)=>a+(e.amount||0),0);lines.push(['note',`${seek(s.stoneSold[0].seconds)} ${T('moment.boomStoneSold',{n:num(sold),stone:TERM('돌'),t:clock(s.seconds)})}`]);}
      lines.push(['gain',`${T('moment.boomGain',{a:num(s.buildings[0].extraTc),b:num(s.buildings[1].extraTc)})} ${replayOnly()}`]);
      lines.push(['risk',T(me.index>them.index?'moment.boomRiskLead':'moment.boomRisk')]);
      if(first)lines.push(['do',T('moment.boomDo',{cost:costText(TOWN_CENTER)})]);
      else lines.push(['when',T('moment.boomWhen',{cost:costText(TOWN_CENTER)})]);
    }
    const action=o.key==='push'&&s.siege?T('moment.brief.pushSiege',{unit:esc(name(s.siege.label))}):T('moment.brief.'+o.key);
    const condition=o.status==='age'?T(o.key==='boom'?'moment.boomAge':'moment.statusAge'):
      o.status==='short'?T('moment.brief.short'):T(`moment.brief.${o.key}When`,{cost:costText(o.cost)});
    return `<article class="moment-option${first?' first':''}" data-moment-option="${o.key}"><h5>${T('moment.opt.'+o.key)}${first?` <span class="moment-first">${T('moment.first')}</span>`:''}</h5>`
      +`${o.status==='age'?'':`<p class="moment-action">${action}</p>`}<p class="moment-condition">${condition}</p>`
      +`<details data-moment-details="${o.key}"><summary>${T('moment.details')}</summary><dl>${lines.map(([k,v])=>`<dt>${T('moment.line.'+k)}</dt><dd>${v}</dd>`).join('')}</dl></details></article>`;
  }
  function afterRow(r,name){
    const text=r.kind==='group'?T('moment.afterGroup',{n:num(r.count)})
      :r.kind==='target'?T('moment.afterTarget',{n:num(r.count),label:esc(name(r.label))})
      :r.kind==='tradeSiege'?T('moment.afterTradeSiege',{unit:esc(name(r.label)),n:num(r.amount)})
      :r.kind==='siege'?T('moment.afterSiege',{unit:esc(name(r.label)),n:num(r.amount)})
      :r.kind==='myTc'?T('moment.afterMyTc')
      :T(r.side==='mine'?'moment.afterAgeMine':'moment.afterAgeTheirs',{age:esc(TERM(r.age))});
    return `<li>${seek(r.seconds)} ${text}</li>`;
  }
  function afterSummary(rows,name){
    if(!rows.length)return `<p class="section-why">${T('moment.afterNone')}</p>`;
    const highlights=new Map();
    for(const r of rows){
      const kind=r.kind==='tradeSiege'?'siege':r.kind;
      if(kind!=='group'&&!highlights.has(kind))highlights.set(kind,r);
    }
    const key=[...highlights.values()].slice(0,3);
    if(!key.length)key.push(rows[0]);
    const rest=rows.filter(r=>!key.includes(r));
    const more=rest.length?T('moment.afterMore',{n:num(rest.length)}):T('moment.details');
    const list=items=>`<ul>${items.map(r=>afterRow(r,name)).join('')}</ul>`;
    return list(key)+`<details data-moment-details="after"><summary>${more}</summary>${rest.length?list(rest):''}<p class="moment-basis">${T('moment.afterBasis')}</p></details>`;
  }
  // the part that changes with the chosen time
  function body(state,name=x=>x){
    if(!state)return `<p class="section-why">${T('moment.none')}</p>`;
    const s=state,p=s.priority;
    const head=T(p?'moment.priority.'+p.why:'moment.noPriority');
    const ages=T('moment.stateAges',{a:esc(TERM(s.ages[0].age)),b:esc(TERM(s.ages[1].age))});
    return `${advantageHtml(s.edge)}<div class="moment-state" data-moment-seconds="${Math.round(s.seconds)}"><details data-moment-details="state"><summary><strong>${T('moment.stateTitle',{t:clock(s.seconds)})}</strong> <span>${ages}</span></summary><div class="moment-sides">${sideCell(s,0,name)}${sideCell(s,1,name)}</div>`
      +`<p class="moment-basis">${T('moment.basis')}</p></details></div>`
      +`<div class="moment-options"><h4>${T('moment.optionsTitle')}</h4><p class="moment-priority${p?'':' none'}">${head}</p><div class="moment-option-list">${s.options.map(o=>optionCard(s,o,name)).join('')}</div></div>`
      +`<div class="moment-after"><h4>${T('moment.afterTitle')} <span class="moment-tag">${T('moment.afterTag')}</span></h4>${afterSummary(s.after,name)}</div>`;
  }
  // a sensible first time: my last age arrival, else the middle of the match
  function initial(analysis){
    const duration=analysis?.duration_game_seconds||0,points=analysis?.metrics?.age_checkpoints||{};
    const reached=AGES.slice(1).map(a=>points[a]?.reached_seconds).filter(finite);
    return Math.round(reached.length?Math.min(duration,reached.at(-1)+60):duration/2);
  }
  // the whole section: the same in every match; `reason` says why when there is nothing to compute
  function section(analysis,reason,name){
    const title=`<h3 class="detail-heading">${T('moment.title')}</h3>`;
    const usable=analysis&&analysis.opponents?.length===1;
    if(!usable)return `<section class="moment" data-section="moment">${title}<p class="section-why">${esc(reason||T('moment.only1v1'))}</p></section>`;
    const start=initial(analysis),end=Math.floor(analysis.duration_game_seconds||0);
    return `<section class="moment" data-section="moment">${title}<p class="moment-lead">${T('moment.lead')}</p>`
      +`<div class="moment-controls"><button type="button" data-moment-step="-30" aria-label="${T('moment.back30')}">−30s</button><input type="range" id="moment-seek" min="0" max="${end}" step="1" value="${start}" aria-label="${T('moment.seekLabel')}"><button type="button" data-moment-step="30" aria-label="${T('moment.forward30')}">+30s</button><label class="moment-time">${T('moment.timeLabel')} <input type="text" id="moment-time" inputmode="numeric" size="6" value="${clock(start)}" aria-label="${T('moment.timeInput')}"></label></div>`
      +`<div id="moment-body" aria-live="polite">${body(at(analysis,start),name)}</div></section>`;
  }
  // "30:05" or "1805" → seconds
  function parseTime(text){
    const m=String(text||'').trim().match(/^(\d{1,5})(?::(\d{1,2}))?$/);
    if(!m)return null;
    return m[2]===undefined?Number(m[1])*(Number(m[1])>180?1:60):Number(m[1])*60+Number(m[2]);
  }
  const api={at,body,section,initial,parseTime,ageAt,resourcesAt,clock,advantageAt,advantageHtml};
  if(typeof module==='object'&&module.exports)module.exports=api;else global.SSAPOMoment=api;
})(typeof window==='undefined'?globalThis:window);
