/* Resource totals interpreted from recording checkpoints. */
(function(global){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // APP-34: the texts come from i18n.js (the page's language)
  const I18N=()=>global.SSAPOI18n||(typeof module==='object'&&typeof require==='function'?require('./i18n.js'):null);
  const T=(key,params)=>{const i=I18N();return i?i.t(key,params):key;};
  const TERM=word=>{const i=I18N();return i?i.term(word):word;};
  const LOC=()=>{const i=I18N();return i?i.locale():'ko-KR';};
  const clock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  const pointsOf=curve=>curve.points.map(p=>p.length===5?[p[0],p[1],p[3]]:p);
  const valid=curve=>!!(curve&&Array.isArray(curve.points)&&curve.points.length>=2&&curve.points.every((p,i)=>Array.isArray(p)&&(p.length===3||p.length===5)&&[p[0],p[1],p[p.length===5?3:2]].every(v=>Number.isFinite(v)&&v>=0)&&(i===0||p[0]>curve.points[i-1][0])));
  const MAX_GAP=30;
  // Left-hold estimates only between nearby observations, never across missing data.
  function stats(points,index,start,end){
    let covered=0,weighted=0,floating=0;
    for(let i=0;i<points.length-1;i++){
      const a=points[i],b=points[i+1];
      if(b[0]-a[0]>MAX_GAP)continue;
      const dt=Math.max(0,Math.min(end,b[0])-Math.max(start,a[0]));
      covered+=dt;weighted+=dt*a[index];if(a[index]>=1000)floating+=dt;
    }
    return covered?{mean:Math.round(weighted/covered),floating:Math.round(floating),covered:Math.round(covered)}:null;
  }
  function ageStats(curve,metrics,index){
    if(!valid(curve)||!metrics||metrics.recording_restored)return [];
    const points=pointsOf(curve),end=points.at(-1)[0];
    const ages=['암흑','봉건','성주','왕정'];
    const starts=ages.map((age,i)=>i===0?0:metrics.age_checkpoints?.[age]?.reached_seconds);
    return ages.flatMap((age,i)=>{
      const start=starts[i],next=starts[i+1];
      if(!Number.isFinite(start)||start<0||start>=end)return [];
      if(!Number.isFinite(next)&&starts.slice(i+2).some(Number.isFinite))return [];
      const stop=Number.isFinite(next)?Math.min(next,end):end;
      if(stop<=start)return [];
      const value=stats(points,index,start,stop);
      return value?[{age,start,end:stop,...value}]:[];
    });
  }
  const resourceIcons='<span class="resource-icons" aria-hidden="true"><svg viewBox="0 0 24 24" class="food"><path d="M12 21V4M12 9C4 9 4 2 4 2s8 0 8 7Zm0 6c-8 0-8-7-8-7s8 0 8 7Zm0-3c8 0 8-7 8-7s-8 0-8 7Z"/></svg><svg viewBox="0 0 24 24" class="wood"><path d="m5 18 10-13 5 4-10 13Z"/><ellipse cx="6" cy="19" rx="4" ry="3"/><path d="m11 13 5-6M4 19h4"/></svg><svg viewBox="0 0 24 24" class="gold"><path d="m3 18 4-11h10l4 11Zm4-11 3 4h8M10 11l-3 7"/></svg><svg viewBox="0 0 24 24" class="stone"><path d="m3 18 2-10 8-5 7 6 1 9-9 3Zm2-10 8 4 7-3M13 12l-1 9"/></svg></span>';
  function ageTable(curve,mine,theirs){
    const own=ageStats(curve,mine,1),opp=ageStats(curve,theirs,2);
    const names=['암흑','봉건','성주','왕정']; // APP-20: every age row in every match ('—' when not reached)
    const cell=p=>p?`${T('sc.avg',{v:`<strong>${p.mean.toLocaleString(LOC())}</strong>`})}<small class="cell-meta">${clock(p.start)}–${clock(p.end)} · ${T('sc.counted',{t:clock(p.covered)})}</small>`:'—';
    return `<details class="age-resource-details"><summary>${T('sc.byAge')}</summary><div class="table-scroll"><table class="timeline comparison"><thead><tr><th scope="col">${T('sc.age')}</th><th scope="col">${T('common.me')}</th><th scope="col">${T('common.opp')}</th></tr></thead><tbody>${names.map(age=>`<tr><th scope="row">${TERM(age)}</th><td>${cell(own.find(p=>p.age===age))}</td><td>${cell(opp.find(p=>p.age===age))}</td></tr>`).join('')}</tbody></table></div></details>`;
  }
  function niceMax(v){
    if(v<=0)return 1;
    const step=10**Math.floor(Math.log10(v)),n=v/step;
    return ([1,1.5,2,2.5,3,4,5,6,8,10].find(k=>n<=k))*step;
  }
  function summary(curve){
    if(!valid(curve))return null;
    const points=pointsOf(curve),end=points.at(-1)[0],a=stats(points,1,300,end),b=stats(points,2,300,end),lines=[];
    if(a&&b){
      lines.push(T('sc.after5',{a:a.mean.toLocaleString(LOC()),b:b.mean.toLocaleString(LOC())}));

    }
    return {lines};
  }
  function chart(points,mineIndex,theirsIndex,title){
    const W=420,H=150,left=40,right=410,y0=10,base=124;
    const end=points[points.length-1][0];
    const top=niceMax(Math.max(...points.map(p=>Math.max(p[mineIndex],p[theirsIndex]))));
    const x=t=>left+t/end*(right-left),y=v=>base-v/top*(base-y0);
    const path=i=>points.map((p,k)=>`${k&&p[0]-points[k-1][0]<=MAX_GAP?'L':'M'}${x(p[0]).toFixed(1)},${y(p[i]).toFixed(1)}`).join(' ');
    const ticks=[0,top/2,top];
    const minutes=[];for(let m=0;m*60<=end;m+=end>1800?10:5)minutes.push(m*60);
    const last=points[points.length-1];
    return `<figure class="state-chart"><figcaption><strong>${esc(title)}</strong><span><b class="mine">━ ${T('common.me')} ${last[mineIndex].toLocaleString(LOC())}</b> <b class="theirs">━ ${T('common.opp')} ${last[theirsIndex].toLocaleString(LOC())}</b> <small>${T('sc.atEnd')}</small></span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${ticks.map(v=>`<line x1="${left}" x2="${right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="state-grid"/><text x="${left-5}" y="${(y(v)+3.5).toFixed(1)}" text-anchor="end" class="state-axis">${Math.round(v).toLocaleString(LOC())}</text>`).join('')}${minutes.map(t=>`<text x="${x(t).toFixed(1)}" y="${base+15}" text-anchor="middle" class="state-axis">${clock(t)}</text>`).join('')}<path d="${path(theirsIndex)}" class="state-line theirs"/><path d="${path(mineIndex)}" class="state-line mine"/></svg></figure>`;
  }
  function render(curve,mine,theirs){
    if(!valid(curve))return '';
    const s=summary(curve);
    const points=curve.points.map(p=>p.length===5?[p[0],p[1],p[3]]:p);
    return `<section class="state-curve" data-section="state-curve"><h3 class="detail-heading">${T('curve.title')} </h3>${s.lines.length?`<ul class="state-lines">${s.lines.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:''}<div class="state-charts">${chart(points,1,2,T('sc.banked'))}</div>${ageTable(curve,mine,theirs)}</section>`;
  }
  const api={summary,render,valid,stats,ageStats,resourceIcons};if(typeof module==='object'&&module.exports)module.exports=api;else global.SSAPOStateCurve=api;
})(typeof window==='undefined'?globalThis:window);
