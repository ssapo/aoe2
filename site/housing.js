/* Population blocks before the Feudal click, estimated by replaying the recorded orders. */
(function(global){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  // APP-34: the texts come from i18n.js (the page's language)
  const I18N=()=>global.SSAPOI18n||(typeof module==='object'&&typeof require==='function'?require('./i18n.js'):null);
  const T=(key,params)=>{const i=I18N();return i?i.t(key,params):key;};
  const side=row=>row&&Array.isArray(row.blocks)&&Number.isFinite(row.blocked_seconds)?row:null;
  function valid(h){return !!(h&&(side(h.own)||side(h.opponent)));}
  function total(row){return side(row)?row.blocked_seconds:null;}
  function text(row){
    if(!side(row))return '—';
    if(!row.blocks.length)return T('common.none');
    return `${clock(row.blocked_seconds)} (${row.blocks.map(b=>`${clock(b.from_seconds)}~${clock(b.to_seconds)} ${b.population}`).join(', ')})`;
  }
  // One villager takes 25 s at a Town Center (DAT build 188329).
  function villagers(seconds){
    const v=seconds/25;
    return v>=1?T('housing.vilN',{n:Math.round(v)}):T('housing.vilPct',{p:Math.round(v*100)});
  }
  function warning(h){
    if(!valid(h)||!total(h.own))return '';
    const own=h.own,b=total(h.opponent);
    const rival=b===null?'':b?T('housing.rivalToo',{t:clock(b)}):T('housing.rivalNone');
    const spans=own.blocks.map(x=>`<li><time>${clock(x.from_seconds)}~${clock(x.to_seconds)}</time> ${T('housing.pop',{n:esc(x.population)})} · ${clock(x.seconds)}</li>`).join('');
    return `<section class="housing-alert" data-section="housing" aria-labelledby="housing-alert-title"><p class="housing-alert-label">${T('housing.fixLabel')} <small>${T('common.estimate')}</small></p><h3 id="housing-alert-title">${T('housing.stopped',{t:`<strong>${clock(own.blocked_seconds)}</strong>`})}</h3><p class="housing-alert-cost">${T('housing.lost',{v:villagers(own.blocked_seconds)})} ${rival}</p><ul class="housing-alert-spans">${spans}</ul><p class="housing-alert-action">${T('housing.action')}</p><button class="subtle" data-open-panel="ages" data-open-age="봉건">${T('housing.seeFeudal')}</button></section>`;
  }
  // APP-20: every match card carries the badge; only a block of my own is coloured
  function badge(h){
    const a=valid(h)?total(h.own):null;
    if(a)return `<span class="housing-badge" title="${T('housing.title')}">${T('housing.badge',{t:clock(a)})}</span>`;
    return a===0?`<span class="housing-badge housing-badge-none" title="${T('housing.title')}">${T('housing.badgeNone')}</span>`
      :`<span class="housing-badge housing-badge-none" title="${T('housing.badgeNoEstimate')}">${T('housing.badgeDash')}</span>`;
  }
  // APP-20: the 복기 tab's first section in every match — the alert when I was blocked, otherwise one line
  // (no block, or why there is no estimate)
  function section(h,reason){
    if(valid(h)&&total(h.own))return warning(h);
    const b=valid(h)?total(h.opponent):null;
    const body=valid(h)?T('housing.line',{b:b===null?'—':b?clock(b):T('common.none')}):esc(reason||T('housing.noEstimate'));
    return `<section class="housing-line" data-section="housing"><span class="housing-line-label">${T('housing.label')} <small>${T('common.estimate')}</small></span><span class="housing-line-body">${body}</span><button class="subtle" data-open-panel="ages" data-open-age="봉건">${T('housing.feudalView')}</button></section>`;
  }
  function highlight(h){
    if(!valid(h))return '';
    const a=total(h.own),b=total(h.opponent);
    if(!a&&!b)return '';
    if(a)return '';                     // the alert above the cards shows it
    const cls=a===null||b===null||a===b?'':a>b?'behind':'ahead';
    return `<button class="highlight ${cls}" data-open-panel="ages" data-open-age="봉건"><span>${T('housing.title')}</span><strong>${a?clock(a):T('common.none')}</strong><small>${T('housing.meOpp',{b:b?clock(b):b===0?T('common.none'):'—'})}</small></button>`;
  }
  // Villagers that had come out by the Feudal click: the start's plus those trained since
  // (`villagers`, analysis revision 20). Deaths are not taken off, so never "alive".
  const count=n=>Number.isInteger(n)&&n>=0;
  const out=row=>side(row)&&row.feudal_clicked!==false&&row.villagers&&count(row.villagers.start)&&count(row.villagers.trained)?row.villagers:null;
  function cameOut(row){
    const v=out(row);
    if(!v)return '—';
    const n=v.start+v.trained;
    if(v.counted!==true)return T('housing.cameEst',{n});
    // units in the checkpoint interval that holds the click: before or after it is not known
    return count(v.at_click)&&v.at_click?T('housing.cameRange',{a:n,b:n+v.at_click}):T('housing.came',{n});
  }
  // APP-20: both rows in every match ('—' where there is no estimate)
  function rows(h){
    const ok=valid(h);
    return [[T('housing.rowCame'),ok?cameOut(h.own):'—',ok?cameOut(h.opponent):'—'],[T('housing.title'),ok?text(h.own):'—',ok?text(h.opponent):'—']];
  }
  function note(h,reason){
    if(!valid(h))return `<p class="section-why">${T('housing.noteNone',{r:esc(reason||T('housing.noEstimate'))})}</p>`;
    const came=out(h.own)||out(h.opponent)?`<p>${T('housing.noteCame')}</p>`:'';
    return `<details class="method-note"><summary>${T(came?'housing.summaryBoth':'housing.summary')}</summary>${came}<p>${came?T('housing.m2pre'):''}${T('housing.m2',{n:Number.isFinite(h.min_block_seconds)?h.min_block_seconds:10})}</p><p>${T('housing.m3')}</p></details>`;
  }
  const api={valid,highlight,rows,note,text,warning,badge,section};if(typeof module==='object'&&module.exports)module.exports=api;else global.SSAPOHousing=api;
})(typeof window==='undefined'?globalThis:window);
