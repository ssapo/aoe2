'use strict';
(() => {
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const repo = 'ssapo/aoe2';
  let report = {profile:null, matches:[]}, filter = 'all', kindFilter = 'all', visible = 12;
  let rankedData=null,rankedLoad=null,rankedLoadedAt=0;
  // Which site code, analysis revision and engine made the published data (scripts/site_version.py).
  const versionText=v=>!v||v.schema_version!==1?'':[t('version.revision',{n:Number(v.analysis_revision)||'?'}),
    v.engine&&v.engine.research_commit?t('version.engine',{c:v.engine.research_commit}):'',v.site_commit?t('version.site',{c:v.site_commit}):''].join('');
  let siteVersion=null;
  async function loadVersion(){
    try{
      const response=await fetch('data/version.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
      if(response.ok){siteVersion=await response.json();$('#site-version').textContent=versionText(siteVersion);}
    }catch{}
  }
  async function loadRankedBenchmarks(){
    if(rankedLoad)return rankedLoad;
    if(Date.now()-rankedLoadedAt<120000)return rankedData;
    rankedLoad=(async()=>{
      try{
        const response=await fetch('data/ranked-benchmarks.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(response.ok){const data=await response.json();if(data.schema_version===1&&Array.isArray(data.samples))rankedData=data;}
      }catch{}
      finally{rankedLoadedAt=Date.now();rankedLoad=null;}
      return rankedData;
    })();
    return rankedLoad;
  }
  let toastTimer;
  let selectedProfile=window.SSAPOPlayers.profileId(new URL(location.href).searchParams.get('profile'))||26260702;
  let featured=[{id:199325,name:'Hera'},{id:506898,name:'Liereyy'}];
  const knownName=id=>id===26260702?'ssapo':(featured.find(f=>f.id===id)||{}).name||window.SSAPOI18n.t('profile.fallback',{id});
  let selectedName=knownName(selectedProfile);
  let catalog=null,searchSequence=0,collectBusy=false,collectionRequestSerial=0,collectionShown=null,collectionLast=null,collectionTick=null,collectionBegan=0,collectionEnded=0;
  const liveReports=new Map();
  const Stored=window.SSAPOReportStore,reportStore=Stored.createStore();
  const dataPath=(id,file)=>id===26260702?`data/${file}`:`data/profiles/${id}/${file}`;
  const fmtTime = (s) => Number.isFinite(s) ? `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}` : '—';
  // APP-34: screen text from site/i18n.js; data keys (ages, resources) stay Korean and are shown through ageName/term
  const I18N=window.SSAPOI18n,t=(key,params)=>I18N.t(key,params),ageName=age=>I18N.age(age),english=()=>I18N.lang()==='en';
  const date = (stamp) => stamp ? new Date(typeof stamp === 'number' ? stamp*1000 : stamp).toLocaleString(I18N.locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : t('date.never');
  const number = (n) => Number.isFinite(n) ? n.toLocaleString(I18N.locale()) : '—';
  const names = {
    'Villager':'주민','Scout Cavalry':'정찰 기병','Knight':'기사','Cavalier':'고급 기병','Paladin':'팔라딘',
    'Archer':'궁사','Crossbowman':'석궁병','Arbalester':'철석궁병','Skirmisher':'척후병',
    'Elite Skirmisher':'정예 척후병','Spearman':'창병','Pikeman':'장창병','Halberdier':'미늘창병',
    'Cavalry Archer':'기마 궁사','Monk':'수도사','Mangonel':'망고넬','Battering Ram':'공성추',
    'Town Center':'마을 회관','House':'집','Farm':'농장','Mill':'제분소','Lumber Camp':'제재목 캠프',
    'Mining Camp':'채광 캠프','Barracks':'보병 양성소','Archery Range':'궁사 양성소','Stable':'기병 양성소',
    'Blacksmith':'대장간','Market':'시장','Monastery':'수도원','Siege Workshop':'공성 무기 제조소',
    'Castle':'성','University':'대학','Dock':'항구','Loom':'베틀',
    'Double-Bit Axe':'나무 1단계','Bow Saw':'나무 2단계','Two-Man Saw':'나무 3단계',
    'Horse Collar':'농장 1단계','Heavy Plow':'농장 2단계','Crop Rotation':'농장 3단계',
    'Wheelbarrow':'수레 1단계','Hand Cart':'수레 2단계','Gold Mining':'금 채광 1단계','Stone Mining':'돌 채광 1단계','Gold Shaft Mining':'금 채광 2단계','Stone Shaft Mining':'돌 채광 2단계',
    'Fletching':'원거리 공격 1단계','Bodkin Arrow':'원거리 공격 2단계','Bracer':'원거리 공격 3단계',
    'Forging':'근접 공격 1단계','Iron Casting':'근접 공격 2단계','Blast Furnace':'근접 공격 3단계',
    'Scale Barding Armor':'기병 방어 1단계','Chain Barding Armor':'기병 방어 2단계',
    'Plate Barding Armor':'기병 방어 3단계','Bloodlines':'혈통','Husbandry':'사육술','Ballistics':'탄도학',
    'Feudal Age':'봉건 시대','Castle Age':'성주 시대','Imperial Age':'왕정 시대',
    'Champion':'챔피언','Militia':'시민군','Man-at-Arms':'무장 병사','Long Swordsman':'장검병','Two-Handed Swordsman':'양손 검병',
    'Longbowman':'장궁병','Elite Longbowman':'정예 장궁병','Petard':'폭파병','Ghulam':'굴람','Elite Ghulam':'정예 굴람',
    'Mounted Crossbowman':'기마 석궁병','Onager':'아너저 투석기','Trebuchet':'트레뷰셋 투석기','Scorpion':'스콜피온',
    'Bombard Cannon':'사석포','Hand Cannoneer':'총통병','Armored Elephant':'장갑 코끼리','Battle Elephant':'전투 코끼리',
    'Elephant Archer':'코끼리 궁사','Berserk':'버서커','Camel Scout':'낙타 정찰병','Chu Ko Nu':'연노병',
    'Mangudai':'만구다이','Elite Mangudai':'정예 만구다이','Fire Lancer':'화창기병','Genoese Crossbowman':'제노바 석궁병',
    'Hei Guang Cavalry':'흑광 기병','Hussar':'후사르','Light Cavalry':'경기병','Janissary':'예니체리','Kona':'코나',
    'Konnik':'콘니크','Leitis':'레이티스','Ratha':'라타 전차','Rocket Cart':'로켓 수레','Samurai':'사무라이',
    'Shotel Warrior':'쇼텔 전사','Throwing Axeman':'도끼투척병','Trade Cart':'교역 마차','Varangian Guard':'바랑인 친위대',
    'Imperial Skirmisher':'제국 척후병',
    'Livestock':'가축','King':'왕',
    'Eagle Scout':'독수리 정찰병','Eagle Warrior':'독수리 전사','Elite Eagle Warrior':'정예 독수리 전사',
    'Camel Rider':'낙타 기수','Heavy Camel Rider':'중낙타 기수','Steppe Lancer':'초원 창기병',
    'Capped Ram':'중형 공성추','Siege Ram':'대형 공성추',
    'Fishing Ship':'어선','Transport Ship':'수송선','Trade Cog':'무역선','Galley':'갤리선','Fire Galley':'화공 갤리선','Demolition Ship':'폭파선',
    'Watch Tower':'망루','Outpost':'감시 초소','Gate':'성문','Palisade Gate':'나무 성문','Krepost':'크레포스트',
    'Fortified Wall':'대형 성벽',
    'Padded Archer Armor':'궁사 방어 1단계','Leather Archer Armor':'궁사 방어 2단계','Ring Archer Armor':'궁사 방어 3단계',
    'Scale Mail Armor':'보병 방어 1단계','Chain Mail Armor':'보병 방어 2단계','Plate Mail Armor':'보병 방어 3단계',
    'Gold Shaft Mining':'금 수직갱 채광','Stone Shaft Mining':'석재 수직갱 채광',
    'Town Watch':'마을 감시','Town Patrol':'마을 순찰','Thumb Ring':'손가락 보호대','Squires':'종자','Yeomen':'요먼',
    'Arson':'방화','Chemistry':'화학','Conscription':'징병','Treadmill Crane':'기중기','Fervor':'신앙심',
    'Murder Holes':'살인 구멍','Sanctity':'신성','Siege Engineers':'공성 기술자','Chieftains':'족장',
    'Chivalry':'기사도','Drill':'훈련','Gambesons':'갬비슨','Grand Trunk Road':'그랜드 트렁크 로드',
    'Masonry':'석공술','Redemption':'구원','Shatagni':'화승총','Warwolf':'워울프'
  };
  const label = value => english()?value:names[value] || value;
  const ageList = ['봉건','성주','왕정'];
  const quantities = counts => Object.entries(counts||{}).filter(([,v])=>v>0).map(([k,v])=>`${label(k)} ${number(v)}`).join(' · ') || t('common.noOrders');
  function compareTable(rows, other) {
    return `<div class="table-scroll"><table class="timeline comparison"><thead><tr><th scope="col">${t('common.item')}</th><th scope="col" title="${esc(report.profile?.name||'ssapo')}">${t('common.me')}</th><th scope="col" title="${esc(other?.name||t('common.unknown'))}${other?.civilization?' · '+esc(other.civilization):''}">${t('common.opp')}</th></tr></thead><tbody>${rows.map(([title,left,right])=>`<tr><th scope="row">${esc(title)}</th><td>${esc(left)}</td><td>${esc(right)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // APP-20 (user rule 11-17): every section is in every match, in the same order. A part with nothing to show
  // keeps its place and says why in one line; each section root carries a stable data-section id.
  const why=text=>`<p class="section-why">${esc(text)}</p>`;
  const emptySection=(id,cls,title,text)=>`<section class="${cls}" data-section="${id}"><h3 class="detail-heading">${esc(title)}</h3>${why(text)}</section>`;
  const revOf=a=>Number(a?.analysis_revision)||0;
  const reachedAge=(metrics,age)=>Number.isFinite(checkpoint(metrics,age).reached_seconds)||Number.isFinite(checkpoint(metrics,age).command_seconds);
  // "이 경기는 양쪽 모두 왕정시대에 가지 않았어요" — '' when both went
  function notReached(mine,theirs,age){
    const a=reachedAge(mine,age),b=reachedAge(theirs,age);
    return a&&b?'':t(!a&&!b?'age.neither':!a?'age.notMine':'age.notTheirs',{age:ageName(age)});
  }
  const agesIn = (mine,theirs) => ageList.filter(age=>mine.age_checkpoints?.[age]||theirs.age_checkpoints?.[age]||Number.isFinite(mine.age_commands?.[age])||Number.isFinite(theirs.age_commands?.[age]));
  const checkpoint = (metrics,age) => metrics.age_checkpoints?.[age] || {command_seconds:metrics.age_commands?.[age]};
  function ageDifference(mine,theirs,age) {
    const left=checkpoint(mine,age),right=checkpoint(theirs,age);
    const reached=[left.reached_seconds,right.reached_seconds].every(Number.isFinite);
    const a=reached?left.reached_seconds:left.command_seconds,b=reached?right.reached_seconds:right.command_seconds;
    const delta=Number.isFinite(a)&&Number.isFinite(b)?Math.floor(a)-Math.floor(b):null;
    return {a,b,reached,delta,text:delta===null?t('diff.noData'):delta===0?t('diff.same'):t(delta<0?'diff.secEarlier':'diff.secLater',{n:Math.abs(delta)})};
  }
  function renderAgePanel(mine,theirs,other,ranked,housing,none,a) {
    const housingWhy=none||(revOf(a)<11?t('why.oldNoEstimate',{rev:revOf(a)||'?'}):t('why.noEstimate'));
    return `<div data-section="ageup"><div class="panel-toolbar"><div class="segments" role="group" aria-label="${t('ages.label')}">${ageList.map((age,i)=>`<button data-ageup="${age}" aria-pressed="${i===0}">${ageName(age)}</button>`).join('')}</div><span class="toolbar-note">${t('ages.meVsOpp')}</span></div>`+ageList.map((age,i)=>{
      const left=checkpoint(mine,age),right=checkpoint(theirs,age),diff=ageDifference(mine,theirs,age);
      const gone=none||notReached(mine,theirs,age);
      const reference=ranked?.ages?.find(r=>r.age===age);
      const rankedText=reference?'':none?'':window.SSAPORankedBenchmarks?.shortageText(ranked)||(!reachedAge(mine,age)?t('ranked.noCompareMine',{r:ranked?.minRating||2000}):t('ranked.noCompare',{r:ranked?.minRating||2000,why:ranked?.why||t('ranked.lackRefs')}));
      const rankedLine=reference?`<p class="ranked-age-reference">${t('ranked.ageRef',{r:ranked.minRating,time:fmtTime(reference.reference.median),diff:t(reference.delta>0?'diff.secLater':reference.delta<0?'diff.secEarlier':'diff.sec0',{n:Math.round(Math.abs(reference.delta))})})}${window.SSAPORankedBenchmarks?.basis(reference.reference)?` · ${esc(window.SSAPORankedBenchmarks.basis(reference.reference))}`:''}</p>`:rankedText?`<p class="ranked-age-reference">${esc(rankedText)}</p>`:'';
      const requests=p=>Number.isFinite(p.command_seconds)&&p.unit_requests_before_click&&!p.unknown_unit_request_amounts?.includes('Villager')?number(p.unit_requests_before_click.Villager??0):'—';
      const recent=p=>p.unit_requests_previous_120s?quantities(p.unit_requests_previous_120s):'—';
      const prior=p=>p.unit_requests_before_click?quantities(Object.fromEntries(Object.entries(p.unit_requests_before_click).filter(([k])=>k!=='Villager'))):'—';
      return `<section data-age-panel="${age}" ${i?'hidden':''}><div class="panel-title"><h3>${t(diff.reached?'age.reached':'age.clicked',{age:ageName(age)})}</h3><span class="difference ${diff.delta===null||diff.delta===0?'':diff.delta<0?'ahead':'behind'}">${esc(diff.text)}</span></div>${gone?why(gone):''}${rankedLine}`+compareTable([
        [t('ages.clickedAt'),fmtTime(left.command_seconds),fmtTime(right.command_seconds)],
        [t('ages.reachedAt'),fmtTime(left.reached_seconds),fmtTime(right.reached_seconds)],
        [t('ages.vilReq'),requests(left),requests(right)],
        [t('ages.otherReq'),prior(left),prior(right)],
        [t('ages.recentReq'),recent(left),recent(right)],
        ...(age==='봉건'?window.SSAPOHousing?.rows(housing)||[]:[])
      ],other)+(age==='봉건'?window.SSAPOHousing?.note(housing,housingWhy)||'':'')+'</section>';
    }).join('')+'</div>';
  }
  function renderProductionPanel() {
    return `<div data-section="production"><div class="panel-toolbar"><div class="segments" role="group" aria-label="${t('prod.kindLabel')}"><button data-category="unit_orders" aria-pressed="true">${t('prod.units')}</button><button data-category="research_orders" aria-pressed="false">${t('prod.upgrades')}</button><button data-category="building_orders" aria-pressed="false">${t('prod.buildings')}</button></div></div><div class="search-row"><input id="production-search" type="search" aria-label="${t('prod.searchLabel')}" placeholder="${t('prod.searchPlaceholder')}" autocomplete="off"><span id="production-count" class="toolbar-note" role="status"></span></div><p id="production-basis" class="production-basis"></p><div id="production-table"></div></div>`;
  }
  function timelineRows(events) {
    const rows=new Map();
    for(const e of events){const second=Math.floor(e.seconds);if(!rows.has(second))rows.set(second,{second,mine:[],theirs:[]});rows.get(second)[e.side].push(e);}
    return [...rows.values()];
  }
  function splitTimeline(rows,civs=[],randoms=[]) {
    const types={QUEUE:t('flow.produce'),DE_QUEUE:t('flow.produce'),MULTIQUEUE:t('flow.produce'),BUILD:t('flow.build'),RESEARCH:t('flow.research'),BUY:t('flow.buy'),SELL:t('flow.sell')};
    const cell=events=>events.length?[...events].sort((a,b)=>a.seconds-b.seconds).map(e=>`<div class="timeline-order"><span>${esc(label(e.label))}${Number.isFinite(e.amount)?' × '+number(e.amount):''}</span><small>${esc(types[e.kind]||e.kind)}</small></div>`).join(''):`<span class="no-order" aria-label="${t('flow.noOrder')}">—</span>`;
    return `<table class="timeline event-table split-timeline"><colgroup><col class="time-col"><col><col></colgroup><thead><tr><th scope="col">${t('common.time')}</th><th scope="col" class="mine-col">${civBadge(civs[0],'나',randoms[0])}</th><th scope="col" class="theirs-col">${civBadge(civs[1],'상대',randoms[1])}</th></tr></thead><tbody>${rows.map(r=>`<tr><th scope="row">${fmtTime(r.second)}</th><td class="mine-col">${cell(r.mine)}</td><td class="theirs-col">${cell(r.theirs)}</td></tr>`).join('')}</tbody></table>`;
  }
  function renderTimelinePanel(analysis,none) {
    const field=window.SSAPOFieldControl.summarize(analysis.map_view,analysis.duration_game_seconds);
    const fieldWhy=none||t(!analysis.map_view?'flow.noMap':!field?'flow.noTc':'flow.noOverlap');
    const statistics=field?renderFieldControl(field):'';
    const activity=field?.total?renderFieldTimeline(field,analysis.duration_game_seconds):'';
    return `<div class="timeline-workspace">
      <div class="timeline-dock" role="group" aria-label="${t('flow.controls')}">
        <div class="player-controls"><button id="record-play" aria-label="${t('flow.play')}" title="${t('flow.play')}" aria-pressed="false"><svg class="play-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 20 12 9 19Z"/></svg><svg class="pause-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm7 0h4v14h-4z"/></svg></button><button id="record-prev" aria-label="${t('flow.prevLabel')}">${t('common.prev')}</button><button id="record-next" aria-label="${t('flow.nextLabel')}">${t('common.next')}</button><button id="record-moment" title="${t('moment.fromTimelineTitle')}">${t('moment.fromTimeline')}</button><label>${t('flow.speed')} <select id="record-speed"><option value="1">1×</option><option value="4">4×</option><option value="16" selected>16×</option><option value="64">64×</option></select></label><output id="record-clock" aria-label="${t('flow.clock')}"></output></div>
        <input id="record-seek" type="range" min="0" step="0.01" value="0" aria-label="${t('flow.seek')}">
        ${activity||`<details class="field-windows flow-overview" data-section="field-activity" open><summary>${t('flow.activity')} </summary>${why(fieldWhy)}</details>`}
      </div>
      <div class="timeline-stage" data-section="map"><div id="building-map-host"></div></div>
      <details class="flow-statistics" data-section="field-stats"><summary>${t('flow.stats')}</summary>${statistics||why(fieldWhy)}</details>
      <details class="timeline-history" data-section="history"><summary id="timeline-history-title">${t('flow.history')}</summary><div class="panel-toolbar"><div class="segments" role="group" aria-label="${t('flow.sideLabel')}"><button data-side="both" aria-pressed="true">${t('flow.both')}</button><button data-side="mine" aria-pressed="false">${t('common.me')}</button><button data-side="theirs" aria-pressed="false">${t('common.opp')}</button></div><label class="select-label">${t('flow.command')}<select id="timeline-kind"><option value="all">${t('common.all')}</option><option value="QUEUE">${t('flow.produce')}</option><option value="BUILD">${t('flow.build')}</option><option value="RESEARCH">${t('flow.research')}</option><option value="BUY">${t('flow.buy')}</option><option value="SELL">${t('flow.sell')}</option></select></label><label class="select-label">${t('common.time')}<select id="timeline-range"></select></label></div><div class="timeline-pagination"><span id="timeline-count" role="status"></span><div><button id="timeline-prev" aria-label="${t('flow.prevPage')}">${t('common.prev')}</button><span id="timeline-page"></span><button id="timeline-next" aria-label="${t('flow.nextPage')}">${t('common.next')}</button></div></div><div id="timeline-table"></div></details>
    </div>`;
  }
  function renderBasics(mine,theirs,other) {
    const controlled=p=>p.food_evidence?.livestock_control?t('basics.animals',{n:number(p.food_evidence.livestock_control.observed_targets)}):'—';
    const berry=p=>(p.berry_switches?.windows||[]).map(w=>`${fmtTime(w.start_seconds)}${w.end_seconds>w.start_seconds?'–'+fmtTime(w.end_seconds):''} ${t('basics.workers',{a:w.workers,b:w.observed_berry_workers})}`).join('; ')||t('basics.noSwitch');
    const rows=[['eAPM',number(mine.eapm),number(theirs.eapm)],[t('basics.firstFarm'),fmtTime(mine.first_build_commands?.Farm),fmtTime(theirs.first_build_commands?.Farm)],[t('basics.farms'),number(mine.building_orders?.Farm?.commands??mine.command_counts?.Farm),number(theirs.building_orders?.Farm?.commands??theirs.command_counts?.Farm)],[t('basics.livestock'),controlled(mine),controlled(theirs)],[t('basics.berries'),mine.berry_switches?berry(mine):'—',theirs.berry_switches?berry(theirs):'—']];
    return `<details class="basic-comparison" data-section="basics"><summary>${t('basics.title')}</summary>${compareTable(rows,other)}</details>`;
  }
  function bindWorkspace(root,mine,theirs,other,review,mapData,match) {
    const body=root.querySelector('.review-body');
    // only the analysis tabs: the matchup card has its own age tabs and panels (role="tab"/"tabpanel" too)
    const tabs=[...root.querySelectorAll('.review-tabs [role="tab"]')];
    const activate=id=>{
      if(!id)return;
      tabs.forEach(t=>{const selected=t.dataset.panel===id;t.setAttribute('aria-selected',String(selected));t.tabIndex=selected?0:-1;});
      root.querySelectorAll('[role="tabpanel"][id^="panel-"]').forEach(p=>p.hidden=p.id!==`panel-${id}`);
      body.classList.toggle('timeline-active',id==='timeline');
      body.scrollTop=0;
    };
    // Sub-tabs inside an analysis tab keep the reader's place: the pressed bar stays where it was on screen
    // (APP-18). When the new panel is shorter the page can only scroll up to its end; the bar then stays in view.
    const keepPlace=(button,change)=>{
      const bar=button.closest?.('.segments,[role="group"]')||button,before=bar.getBoundingClientRect?.().top;
      change();
      if(!Number.isFinite(before))return;
      const moved=bar.getBoundingClientRect().top-before;
      if(moved)body.scrollTop+=moved;
    };
    tabs.forEach((tab,i)=>{
      tab.addEventListener('click',()=>activate(tab.dataset.panel));
      tab.addEventListener('keydown',e=>{
        let next;
        if(e.key==='ArrowRight')next=(i+1)%tabs.length;
        else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;
        else if(e.key==='Home')next=0;
        else if(e.key==='End')next=tabs.length-1;
        if(next!==undefined){e.preventDefault();activate(tabs[next].dataset.panel);tabs[next].focus();}
      });
    });
    root.querySelectorAll('[data-open-panel]').forEach(b=>b.addEventListener('click',()=>{
      activate(b.dataset.openPanel);
      if(b.dataset.openAge)root.querySelector(`[data-ageup="${b.dataset.openAge}"]`)?.click();
      tabs.find(t=>t.dataset.panel===b.dataset.openPanel)?.focus();
    }));
    root.querySelectorAll('[data-review-stage]').forEach(b=>b.addEventListener('click',()=>keepPlace(b,()=>{
      root.querySelectorAll('[data-review-stage]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
      const select=items=>items.filter(f=>b.dataset.reviewStage==='전체'||f.stage===b.dataset.reviewStage);
      if(review.comparisons){root.querySelector('#comparison-findings').innerHTML=comparisonCards(select(review.comparisons));return;}
      root.querySelector('#own-findings').innerHTML=findingSide('나',select(review.own_findings));
      root.querySelector('#opponent-findings').innerHTML=findingSide('상대',select(review.opponent_findings));
    })));
    root.querySelectorAll('[data-numbers]').forEach(b=>b.addEventListener('click',()=>keepPlace(b,()=>{
      root.querySelectorAll('[data-numbers]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
      root.querySelectorAll('[data-number-panel]').forEach(p=>p.hidden=p.dataset.numberPanel!==b.dataset.numbers);
    })));
    // 시대업 segments use data-ageup: the matchup card's age tabs and panels carry data-age (numbers), and a
    // [data-age] binding here used to catch them — every press or click in the card scrolled to the top and hid all 시대업 panels
    root.querySelectorAll('[data-ageup]').forEach(b=>b.addEventListener('click',()=>keepPlace(b,()=>{
      root.querySelectorAll('[data-ageup]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
      root.querySelectorAll('[data-age-panel]').forEach(p=>p.hidden=p.dataset.agePanel!==b.dataset.ageup);
    })));
    let category='unit_orders';
    const search=root.querySelector('#production-search');
    // Units: what really came out (analysis.units_made, the engine's object lists up to the verified time) beside
    // the requests. A request is not a unit: refused, cancelled and still queued ones are in the recording too.
    const a=match?.analysis,made=a?.units_made&&Number.isFinite(a.units_made.until_seconds)&&a.units_made.own&&a.units_made.opponent?a.units_made:null;
    const madeWhy=()=>{
      const rev=Number(a?.analysis_revision)||0,build=Number(a?.game_build);
      if(!a)return t('why.noAnalysis');
      if(build&&build!==188329)return t('why.otherBuild',{build});
      if(rev<46)return t('why.oldRev',{rev:rev||'?'});
      if((a.opponents||[]).length!==1)return t('why.not1v1');
      return t('why.noEngineSpan');
    };
    const basis=()=>category==='unit_orders'
      ?(made?t('prod.madeBasis',{until:`<b>${fmtTime(made.until_seconds)}</b>`,total:Number.isFinite(a.duration_game_seconds)?t('prod.matchLen',{d:fmtTime(a.duration_game_seconds)}):''})
        :t('prod.reqBasis',{why:esc(madeWhy())}))
      :category==='building_orders'?t('prod.buildBasis')
      :t('prod.researchBasis');
    const renderProduction=()=>{
      const query=search.value.trim().toLocaleLowerCase();
      root.querySelector('#production-basis').innerHTML=basis();
      const madeKeys=category==='unit_orders'&&made?[...Object.keys(made.own),...Object.keys(made.opponent)]:[];
      const keys=[...new Set([...Object.keys(mine[category]||{}),...Object.keys(theirs[category]||{}),...madeKeys])]
        .filter(k=>(category!=='research_orders'||!['Feudal Age','Castle Age','Imperial Age'].includes(k))&&`${k} ${label(k)}`.toLocaleLowerCase().includes(query))
        .sort((x,y)=>Math.min(mine[category]?.[x]?.first_seconds??Infinity,theirs[category]?.[x]?.first_seconds??Infinity)-Math.min(mine[category]?.[y]?.first_seconds??Infinity,theirs[category]?.[y]?.first_seconds??Infinity));
      const unitCell=(v,k,side)=>{
        // one kind of number per table (user 12-04): what came out as a bare number, or a request labelled as a request
        if(made){const real=made[side?'opponent':'own'][k]??0;return !v&&!real?'<span class="no-record">—</span>':`<strong class="cell-value">${number(real)}</strong>`;}
        if(!v)return '<span class="no-record">—</span>';
        return `<strong class="cell-value">${t('prod.req',{n:number(v.requested_amount)})}</strong><small class="cell-meta">${t('prod.firstReq',{time:fmtTime(v.first_seconds)})}</small>${v.unknown_amount_commands?`<small class="cell-meta">${t('prod.unreadable')}</small>`:''}`;
      };
      const cell=(v,k,side)=>{
        if(category==='unit_orders')return unitCell(v,k,side);
        if(!v)return '<span class="no-record">—</span>';
        const value=category==='unit_orders'?t('prod.req',{n:number(v.requested_amount)}):category==='building_orders'?t('common.times',{n:number(v.commands)}):fmtTime(v.first_seconds);
        const meta=category==='research_orders'?t('prod.reqTimes',{n:number(v.commands)}):t('prod.firstReq',{time:fmtTime(v.first_seconds)})+(category==='unit_orders'?' · '+t('common.times',{n:number(v.commands)}):'');
        return `<strong class="cell-value">${value}</strong><small class="cell-meta">${meta}</small>${v.negative_amount?`<small class="cell-meta">${t('prod.negative',{n:number(v.negative_amount)})}</small>`:''}${v.unknown_amount_commands?`<small class="cell-meta">${t('prod.unreadable')}</small>`:''}`;
      };
      root.querySelector('#production-count').textContent=t('prod.kinds',{n:keys.length});
      root.querySelector('#production-table').innerHTML=keys.length?`<table class="timeline comparison data-table"><thead><tr><th scope="col">${t('common.item')}</th><th scope="col">${t('common.me')}</th><th scope="col">${t('common.opp')}</th></tr></thead><tbody>${keys.map(k=>`<tr><th scope="row">${esc(label(k))}</th><td>${cell(mine[category]?.[k],k,0)}</td><td>${cell(theirs[category]?.[k],k,1)}</td></tr>`).join('')}</tbody></table>`:'<p class="panel-empty">'+t(query?'prod.noResults':'prod.noRecords')+'</p>';
    };
    root.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>keepPlace(b,()=>{
      category=b.dataset.category;search.value='';
      root.querySelectorAll('[data-category]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
      renderProduction();
    })));
    search.addEventListener('input',renderProduction);
    renderProduction();
    const events=[...[mine,theirs].flatMap((metrics,side)=>(metrics.full_timeline||metrics.timeline||[]).map(e=>({...e,side:side?'theirs':'mine'})))].sort((a,b)=>a.seconds-b.seconds);
    const seek=root.querySelector('#record-seek'),play=root.querySelector('#record-play');
    const civs=[match.analysis?.civilization||match.civilization,other?.civilization];
    const choice=match.civ_choice||{},pids=[(match.players||[]).find(p=>p.is_self)?.profile_id,(match.players||[]).find(p=>!p.is_self)?.profile_id],fromChoice=Number(match.analysis?.analysis_revision)>=30,civRandoms=[0,1].map(i=>Object.hasOwn(choice,String(pids[i]))?choice[String(pids[i])]===true:fromChoice&&[match.analysis?.random_civ,other?.random_civ][i]===true);
    const mapHost=root.querySelector('#building-map-host');
    mapHost.innerHTML=mapData?`<div class="map-toolbar"><div class="map-legend">${civBadge(civs[0],'나',civRandoms[0])}${civBadge(civs[1],'상대',civRandoms[1])}</div><div class="map-focus"><button data-map-focus="all" aria-pressed="true">${t('flow.wholeMap')}</button><button data-map-focus="mine" aria-pressed="false">${t('flow.myBase')}</button><button data-map-focus="theirs" aria-pressed="false">${t('flow.theirBase')}</button>${Array.isArray(mapData.command_activity)?`<button id="map-activity" aria-pressed="true">${t('flow.unitCommands')}</button>`:''}<button class="map-expand" data-map-expand aria-pressed="false">${t('flow.enlarge')}</button></div></div><canvas id="building-map" width="720" height="420" role="img" aria-label="${t('flow.mapLabel')}"></canvas><p id="building-map-info" class="compact-note" aria-live="polite">${Array.isArray(mapData.command_activity)?t('flow.mapInfo')+(Number.isFinite(mapData.command_units_until)?t('flow.mapUnits',{time:fmtTime(mapData.command_units_until)}):''):t('flow.mapLater')}</p>`:`<p class="compact-note">${t('flow.noMapData')}</p>`;
    // Enlarged map: hide everything but the replay controls and the map; Esc or the button returns.
    const dialog=document.querySelector('#match-dialog');
    dialog?.classList?.remove('map-full');
    root.querySelector('[data-map-expand]')?.addEventListener('click',e=>{
      const on=!dialog?.classList?.contains('map-full');
      dialog?.classList?.toggle('map-full',on);
      e.currentTarget.setAttribute('aria-pressed',String(on));e.currentTarget.textContent=t(on?'flow.shrink':'flow.enlarge');
      const body=root.querySelector('.review-body');if(on&&body)body.scrollTop=0;
    });
    // The map takes the height left under the sticky controls (measured, so it fits whatever the header and strip take).
    const fitMap=()=>{const body=root.querySelector('.review-body'),dock=root.querySelector('.timeline-dock'),stage=root.querySelector('.timeline-stage');
      if(!body||!dock||!stage||!body.clientHeight||!stage.style?.setProperty)return;
      stage.style.setProperty('--map-room',`${Math.max(180,body.clientHeight-dock.offsetHeight-110)}px`);};
    // the body changes size when the flow tab opens (the match header hides), so the observer also covers tab switches
    fitMap();if(typeof ResizeObserver==='function'){const b=root.querySelector('.review-body');if(b)new ResizeObserver(fitMap).observe(b);}
    const mapPlayer=mapData?window.SSAPOBuildingMap.mount(root.querySelector('#building-map'),root.querySelector('#building-map-info'),mapData,events,label,fmtTime):null;
    root.querySelectorAll('[data-map-focus]').forEach(b=>b.addEventListener('click',()=>{
      root.querySelectorAll('[data-map-focus]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
      mapPlayer?.focus(b.dataset.mapFocus);
    }));
    root.querySelector('#map-activity')?.addEventListener('click',e=>{
      const button=e.currentTarget,show=button.getAttribute('aria-pressed')!=='true';
      button.setAttribute('aria-pressed',String(show));mapPlayer?.activity(show);
    });
    const end=(mapData?.command_activity||[]).reduce((last,e)=>Math.max(last,e.seconds),Math.max(match.analysis?.duration_game_seconds||0,events.length?events[events.length-1].seconds:0));
    const first=Math.min(events[0]?.seconds??Infinity,mapData?.command_activity?.[0]?.seconds??Infinity);
    const start=(mine.recording_restored||theirs.recording_restored)&&Number.isFinite(first)?first:0;
    seek.min=String(start);seek.max=String(end);seek.value=String(start);
    let cursor=start,timer=null,lastTick=0;
    const showPlaying=playing=>{const text=t(playing?'flow.pause':'flow.play');play.setAttribute('aria-pressed',String(playing));play.setAttribute('aria-label',text);play.title=text;};
    const stop=()=>{if(timer!==null)clearInterval(timer);timer=null;showPlaying(false);};
    let syncFieldClock=()=>{};
    const drawPlayer=()=>{
      mapPlayer?.draw(cursor);seek.value=String(cursor);root.querySelector('#record-clock').textContent=`${fmtTime(cursor)} / ${fmtTime(end)}`;
      seek.style.setProperty('--replay-progress',`${end>start?(cursor-start)/(end-start)*100:0}%`);
      seek.setAttribute('aria-valuetext',`${fmtTime(cursor)} / ${fmtTime(end)}`);
      syncFieldClock(cursor);
    };
    play.disabled=!events.length;
    play.addEventListener('click',()=>{
      if(timer!==null){stop();return;}if(cursor>=end)cursor=start;
      lastTick=performance.now();showPlaying(true);
      timer=setInterval(()=>{
        if(!play.isConnected||!document.querySelector('#match-dialog')?.open||root.querySelector('#panel-timeline').hidden||document.hidden){stop();return;}
        const now=performance.now();cursor=Math.min(end,cursor+(now-lastTick)/1000*Number(root.querySelector('#record-speed').value));lastTick=now;drawPlayer();if(cursor>=end)stop();
      },100);
    });
    seek.addEventListener('input',()=>{stop();cursor=Number(seek.value);drawPlayer();});
    root.querySelector('#record-prev').addEventListener('click',()=>{stop();cursor=[...events].reverse().find(e=>e.seconds<cursor)?.seconds??start;drawPlayer();});
    root.querySelector('#record-next').addEventListener('click',()=>{stop();cursor=events.find(e=>e.seconds>cursor)?.seconds??end;drawPlayer();});
    drawPlayer();
    const seekFromReview=e=>{
      const button=e.target.closest?.('[data-moment-seek]');if(!button)return;
      stop();cursor=Math.max(start,Math.min(end,Number(button.dataset.momentSeek)));activate('timeline');drawPlayer();
      tabs.find(tab=>tab.dataset.panel==='timeline')?.focus();
    };
    root.querySelector('.verdict-card')?.addEventListener('click',seekFromReview);
    root.querySelector('.moment')?.addEventListener('click',seekFromReview);
    // APP-37: the moment review (복기 tab). Its time and the timeline's position are tied both ways: an evidence
    // time opens the timeline there, and the timeline's button opens the review at the current position.
    const M=window.SSAPOMoment,momentBody=root.querySelector('#moment-body'),momentSeek=root.querySelector('#moment-seek'),momentTime=root.querySelector('#moment-time');
    if(M&&momentBody&&momentSeek&&momentTime){
      const showMoment=seconds=>{
        const at=Math.max(0,Math.min(Number(momentSeek.max)||0,Math.round(seconds)));
        momentSeek.value=String(at);momentTime.value=M.clock(at);
        const openDetails=new Set([...momentBody.querySelectorAll('details[open]')].map(d=>d.dataset.momentDetails));
        momentBody.innerHTML=M.body(M.at(match.analysis,at),label);
        for(const detail of momentBody.querySelectorAll('details[data-moment-details]'))detail.open=openDetails.has(detail.dataset.momentDetails);
      };
      momentSeek.addEventListener('input',()=>showMoment(Number(momentSeek.value)));
      momentTime.addEventListener('change',()=>{const v=M.parseTime(momentTime.value);showMoment(v===null?Number(momentSeek.value):v);});
      momentTime.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();momentTime.blur();}});
      root.querySelectorAll('[data-moment-step]').forEach(b=>b.addEventListener('click',()=>showMoment(Number(momentSeek.value)+Number(b.dataset.momentStep))));
      root.querySelector('#record-moment')?.addEventListener('click',()=>{
        stop();showMoment(cursor);activate('summary');
        root.querySelector('.moment')?.scrollIntoView?.({block:'start'});momentTime.focus?.();
      });
    }
    const fieldPlot=root.querySelector('#field-time-plot');
    if(fieldPlot){
      const maximum=Number(fieldPlot.dataset.duration);
      syncFieldClock=time=>{
        const selected=Math.max(0,Math.min(maximum,time));
        fieldPlot.style.setProperty('--field-cursor',`${maximum?selected/maximum*100:0}%`);
      };
      seek.setAttribute('aria-describedby','field-time-hint');
      const seekTo=(track,event)=>{
        const bounds=track.getBoundingClientRect();if(!bounds.width)return;
        const time=Math.round(Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width))*maximum);
        stop();cursor=Math.max(start,Math.min(end,time));drawPlayer();
      };
      // Dragging on the strip moves the time with the pointer (mouse or touch), not only on release.
      root.querySelectorAll('[data-field-track]').forEach(track=>{
        let dragging=false;
        track.addEventListener('click',event=>seekTo(track,event));
        track.addEventListener('pointerdown',event=>{dragging=true;track.setPointerCapture?.(event.pointerId);seekTo(track,event);event.preventDefault?.();});
        track.addEventListener('pointermove',event=>{if(dragging)seekTo(track,event);});
        const release=event=>{dragging=false;track.releasePointerCapture?.(event.pointerId);};
        track.addEventListener('pointerup',release);track.addEventListener('pointercancel',release);
      });
      syncFieldClock(cursor);
    }
    const range=root.querySelector('#timeline-range');
    const intervals=[...new Set(events.map(e=>Math.floor(e.seconds/300)))];
    range.innerHTML=`<option value="all">${t('flow.wholeTime')}</option>`+intervals.map(i=>`<option value="${i}">${t('flow.minRange',{a:i*5,b:(i+1)*5})}</option>`).join('');
    let side='both',page=0;
    const kind=root.querySelector('#timeline-kind'),size=15;
    const renderTimeline=()=>{
      const filtered=events.filter(e=>(side==='both'||e.side===side)&&(kind.value==='all'||(e.kind===kind.value)||(kind.value==='QUEUE'&&['DE_QUEUE','MULTIQUEUE'].includes(e.kind)))&&(range.value==='all'||Math.floor(e.seconds/300)===Number(range.value)));
      const rows=timelineRows(filtered);
      const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);
      root.querySelector('#timeline-count').textContent=t('flow.count',{n:number(filtered.length)});
      root.querySelector('#timeline-page').textContent=`${page+1} / ${pages}`;
      root.querySelector('#timeline-prev').disabled=page===0;
      root.querySelector('#timeline-next').disabled=page>=pages-1;
      const visible=rows.slice(page*size,(page+1)*size);
      root.querySelector('#timeline-table').innerHTML=visible.length?splitTimeline(visible,civs,civRandoms):`<p class="panel-empty">${t('flow.noCommands')}</p>`;
    };
    root.querySelectorAll('[data-side]').forEach(b=>b.addEventListener('click',()=>{
      side=b.dataset.side;page=0;
      root.querySelectorAll('[data-side]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));renderTimeline();
    }));
    [range,kind].forEach(select=>select.addEventListener('change',()=>{page=0;renderTimeline();}));
    root.querySelector('#timeline-prev').addEventListener('click',()=>{page--;renderTimeline();});
    root.querySelector('#timeline-next').addEventListener('click',()=>{page++;renderTimeline();});
    renderTimeline();
  }
  function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,4000); }
  // eAPM medians over the selected player's analysed matches: [own, opponents', count].
  function eapmMedians(){
    const med=xs=>{const v=xs.filter(x=>Number.isFinite(x)&&x>0).sort((a,b)=>a-b);if(!v.length)return null;const h=v.length>>1;return v.length%2?v[h]:(v[h-1]+v[h])/2;};
    const done=(report.matches||[]).filter(m=>m.analysis?.metrics);
    return [med(done.map(m=>m.analysis.metrics.eapm)),med(done.flatMap(m=>(m.analysis.opponents||[]).map(o=>o.metrics?.eapm))),done.filter(m=>Number.isFinite(m.analysis.metrics.eapm)&&m.analysis.metrics.eapm>0).length];
  }
  function render() {
    const matches = Array.isArray(report.matches) ? report.matches : [];
    const known = matches.filter(m=>['win','loss'].includes(m.result));
    const wins = known.filter(m=>m.result==='win').length;
    const latestRated = matches.find(m=>Number.isFinite(m.rating_after));
    $('#player-name').textContent = report.profile?.name || selectedName;
    $('#stat-games').textContent = number(matches.length);
    $('#stat-win').textContent = known.length ? `${Math.round(wins/known.length*100)}%` : '—';
    $('#stat-record').textContent = known.length ? t('stats.record',{w:wins,l:known.length-wins}) : t('stats.knownBasis');
    $('#stat-rating').textContent = number(latestRated?.rating_after);
    const delta = latestRated && Number.isFinite(latestRated.rating_before) ? latestRated.rating_after-latestRated.rating_before : null;
    $('#stat-delta').textContent = delta !== null ? t('stats.delta',{d:`${delta>0?'+':''}${delta}`}) : t('stats.noRating');
    $('#stat-analysis').textContent = number(matches.filter(m=>m.analysis_status==='complete').length);
    const [eapmOwn,eapmOpp,eapmCount]=eapmMedians();
    $('#stat-eapm').textContent = number(eapmOwn===null?null:Math.round(eapmOwn));
    $('#stat-eapm-note').textContent = eapmCount ? t('stats.eapmNote',{n:eapmCount,m:number(Math.round(eapmOpp))}) : t('stats.noAnalysed');
    $('#match-count').textContent=number(matches.length);
    $('#updated').textContent = t('stats.updated',{date:date(report.updated_at)});
    const c = $('#connection');
    c.className = 'connection'+(report.sync_error?' error':'');
    if(report.sync_error) c.innerHTML=`<div class="text"><strong>${t('conn.failed')}</strong><p>${esc(t('conn.lastChecked',{error:report.sync_error,date:date(report.last_checked_at)}))}</p></div><button class="connect">${t('conn.check')}</button>`;
    else if(report.pending_profile)c.innerHTML=`<div class="text"><strong>${esc(selectedName)}</strong> <small class="profile-context">${t('conn.viewing')}</small><p>${t('conn.noMatches')}</p></div><button class="connect">${t('conn.account')}</button>`;
    else if(report.profile?.id) c.innerHTML=`<div class="text"><strong>${esc(report.profile.name)}</strong> <small class="profile-context">${t('conn.viewing')}</small></div><button class="connect">${t('conn.account')}</button>`;
    else c.innerHTML=`<div class="text"><strong>${t('conn.waiting')}</strong><p>${t('conn.firstRun')}</p></div><button class="connect">${t('conn.account')}</button>`;
    const collectLink=document.createElement('button');
    collectLink.className='collect-now';collectLink.textContent=t(collectBusy?'conn.collecting':'conn.collect');collectLink.disabled=collectBusy;
    collectLink.addEventListener('click',requestCollection);
    c.insertBefore(collectLink,c.querySelector('.connect'));
    c.querySelector('.connect')?.addEventListener('click',openSettings);
    $('#source-link').href=`https://github.com/${repo}`;
    renderMatches();
  }
  const civNames={Achaemenids:'아케메네스',Armenians:'아르메니아',Athenians:'아테네',Aztecs:'아즈텍',Bengalis:'벵골',Berbers:'베르베르',Bohemians:'보헤미아',Britons:'브리튼',Bulgarians:'불가리아',Burgundians:'부르고뉴',Burmese:'버마',Byzantines:'비잔틴',Celts:'켈트',Chinese:'중국',Cumans:'쿠만',Danes:'덴마크',Dravidians:'드라비다',Ethiopians:'에티오피아',Franks:'프랑크',Georgians:'조지아',Goths:'고트',Gurjaras:'구르자라',Hindustanis:'힌두스탄',Huns:'훈',Incas:'잉카',Italians:'이탈리아',Japanese:'일본',Jurchens:'여진',Khitans:'거란',Khmer:'크메르',Koreans:'한국',Lithuanians:'리투아니아',Macedonians:'마케도니아',Magyars:'마자르',Malay:'말레이',Malians:'말리',Mapuche:'마푸체',Maya:'마야',Mongols:'몽골',Muisca:'무이스카',Persians:'페르시아',Poles:'폴란드',Portuguese:'포르투갈',Puru:'푸루',Romans:'로마',Saracens:'사라센',Saxons:'색슨',Shu:'촉',Sicilians:'시칠리아',Slavs:'슬라브',Spanish:'스페인',Spartans:'스파르타',Tatars:'타타르',Teutons:'튜턴',Thracians:'트라키아',Tupi:'투피',Turks:'투르크',Varangians:'바랑기아',Vietnamese:'베트남',Vikings:'바이킹',Wei:'위',Wu:'오'};
  window.SSAPOCivNames=civNames; // Korean civilization names for the 2000+ comparison labels
  const civIconFiles={Maya:'mayans'};
  // random_civ before analysis revision 30 was the lobby's random-preference setting (prefer_random),
  // not whether the civ was drawn at random; from 30 it is the header's civ choice (1 = Random).
  const randomMark=()=>`<span class="civ-random" title="${t('civ.randomTitle')}"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3"/><circle cx="5.2" cy="5.2" r="1.25"/><circle cx="10.8" cy="10.8" r="1.25"/><circle cx="8" cy="8" r="1.25"/></svg>${t('civ.random')}</span>`;
  // civ_choice ({profile id: drawn at random}) is read from the replay header for every stored match;
  // an analysis of revision 30+ holds the same for a 1v1. Older values were the lobby preference.
  const drawnAtRandom=(m,pid,value)=>{const c=m?.civ_choice;if(c&&pid!=null&&Object.hasOwn(c,String(pid)))return c[String(pid)]===true;return Number(m?.analysis?.analysis_revision)>=30&&value===true;};
  // why the resource charts of the numbers tab are empty — said inside each chart's own section (APP-20)
  function curveWhy(a){
    const rev=revOf(a);
    return rev<10?t('why.oldNoCurve',{rev:rev||'?'}):t('why.noCurve');
  }
  function incomeWhy(a){
    const rev=revOf(a),build=Number(a?.game_build);
    if(build&&build!==188329)return t('why.otherBuildIncome',{build});
    if(rev<15)return t('why.oldRev',{rev:rev||'?'});
    return t('why.shortEngine');
  }
  function noAnalysis(m){
    const text={unavailable:t('why.unavailable'),parser_error:t('why.parserError')}[m.analysis_status];
    // APP-32: a failed analysis also shows the recorded cause (from 12-06 on)
    const cause=m.analysis_status==='parser_error'&&m.analysis_error?t('why.cause',{e:m.analysis_error}):m.analysis_status==='parser_error'?t('why.causeMissing'):'';
    return (m.analysis_note||text||t('why.pending'))+cause;
  }
  function civBadge(civ,side,random){
    const name=(english()?civ:civNames[civ]||civ)||t('civ.unknown');
    const icon=Object.hasOwn(civNames,civ)?`<img src="assets/civs/${civIconFiles[civ]||civ.toLowerCase()}.png" alt="" width="28" height="28" loading="lazy"${window.SSAPOCivInfo?.lines(civ)?` data-civ="${esc(civ)}" data-civ-name="${esc(name)}" aria-label="${esc(t('civ.traits',{name}))}"`:''}>`:'';
    return `<span class="civ-badge ${side==='나'?'own-civ':'opponent-civ'}"${window.SSAPOCivInfo?.lines(civ)?'':` title="${esc(civ||name)}"`}><small>${esc(side==='나'?t('common.me'):side==='상대'?t('common.opp'):side)}</small>${icon}<span>${esc(name)}</span>${random===true?randomMark():''}</span>`;
  }
  // 경기 종류: 게임 서버 match type 번호. GetAvailableLeaderboards의 leaderboardmap과 aoe2companion의 경기별 순위표 이름으로 확인(2026-11-26).
  // 랭크 = 순위표가 걸린 경기, 빠대 = 빠른 대전(Quick Play 자동 매칭), 이벤트 = Red Bull Wololo 이벤트 매칭, 일반 = 순위 없는 방.
  const MATCH_KINDS={6:['rank','kind.6'],26:['rank','kind.26'],2:['rank','kind.2'],60:['rank','kind.60'],120:['rank','kind.120'],18:['quick','kind.18'],11:['quick','kind.11'],122:['event','kind.rbw'],124:['event','kind.rbw'],0:['custom','kind.0']};
  const kindLabel=key=>t('kind.'+key);
  function matchKind(m){const k=MATCH_KINDS[m.match_type_id];return k?{key:k[0],title:t(k[1])}:{key:'other',title:Number.isFinite(m.match_type_id)?t('kind.number',{n:m.match_type_id}):t('kind.unknown')};}
  function kindBadge(m){const k=matchKind(m);return `<span class="kind-tag kind-${k.key}" title="${esc(k.title)}">${kindLabel(k.key)}</span>`;}
  // The opponent's ranked 1v1 rating, read when the match was stored (not at match time): shown for quick play too.
  function rankedText(m,long) {
    const others=(m.players||[]).filter(p=>!p.is_self);
    if(others.length!==1)return '';
    const r=others[0].ranked_1v1;
    if(!r)return t(long?'elo.notYet':'elo.notYetShort');
    if(!Number.isFinite(r.rating))return t(long?'elo.none':'elo.noneShort');
    const when=Date.parse(r.checked_at);
    return long?t('elo.long',{r:number(r.rating),g:number(r.games)})+(Number.isFinite(when)?t('elo.checked',{d:date(when/1000).split(' ').slice(0,2).join(' ').replace(/,$/,'')}):''):t('elo.short',{r:number(r.rating)});
  }
  function matchCivs(m){
    const own=m.analysis?.civilization||m.civilization;
    const opponents=m.analysis?.opponents||[];
    const fallback=(m.players||[]).filter(p=>!p.is_self);
    const self=(m.players||[]).find(p=>p.is_self)?.profile_id;
    return `<span class="match-civs">${civBadge(own,'나',drawnAtRandom(m,self,m.analysis?.random_civ))}${opponents.length?opponents.map((p,i)=>civBadge(p.civilization,'상대',drawnAtRandom(m,fallback[i]?.profile_id,p.random_civ))).join(''):fallback.map(p=>civBadge(p.civilization,'상대',drawnAtRandom(m,p.profile_id))).join('')}</span>`;
  }
  function renderMatches() {
    const matches=(report.matches||[]).filter(m=>(filter==='all'||m.result===filter)&&(kindFilter==='all'||matchKind(m).key===kindFilter));
    const list=$('#matches');
    if(!matches.length) {
      list.innerHTML = `<div class="empty"><h3>${t(filter==='all'&&kindFilter==='all'?'list.empty':'list.emptyFilter')}</h3>${kindFilter!=='all'?`<p class="compact-note">${t('list.emptyKind',{kind:kindLabel(kindFilter)})}</p>`:''}</div>`;
    } else {
      const labels=Object.fromEntries(['complete','unavailable','parser_error','pending'].map(k=>[k,t('status.'+k)]));
      list.innerHTML=matches.slice(0,visible).map(m=>{
        const opponent=(m.players||[]).filter(p=>!p.is_self).map(p=>p.name).join(', ');
        const status=Object.hasOwn(labels,m.analysis_status)?m.analysis_status:'pending';
        return `<button class="match" data-match="${Number(m.id)}" aria-label="${esc(t('list.aria',{map:m.map,result:t(m.result==='win'?'result.win':m.result==='loss'?'result.loss':'result.unknown')}))}"><span class="result ${m.result==='loss'?'loss':m.result==='win'?'':'unknown'}">${m.result==='win'?'W':m.result==='loss'?'L':'?'}</span><span class="match-info"><h3>${kindBadge(m)}${esc(m.map)}${window.SSAPOHousing?.badge(m.analysis?.housing)||''}</h3>${matchCivs(m)}<span class="match-opponent">vs ${esc(opponent||t('list.noOpponent'))}${rankedText(m)?` <span class="ranked-elo">${rankedText(m)}</span>`:''} · ${esc(date(m.started_at))} <small class="match-id">#${Number(m.id)}</small></span>${verdictLine(m)}</span><span class="match-right"><span class="rating" title="${t('list.ratingTitle')}">${number(m.rating_before)} → ${number(m.rating_after)}</span><span class="tag ${status}">${labels[status]}</span></span></button>`;
      }).join('');
      list.querySelectorAll('[data-match]').forEach(b=>b.addEventListener('click',()=>openMatch(Number(b.dataset.match))));
    }
    $('#pagination').hidden=matches.length<=visible;
  }
  // APP-31: every list card says, in one line, my Feudal arrival · the biggest recorded difference · how far the
  // engine matched (site/verdict.js); a match without analysis says why instead
  function verdictLine(m){
    const V=window.SSAPOVerdict;if(!V)return '';
    const v=V.of(m,I18N.lang(),label);
    return `<span class="match-verdict verdict-${v.tone}"><span>${esc(V.feudal(m))}</span><b>${esc(v.short)}</b><span>${esc(V.engine(m))}</span></span>`;
  }
  function verdictTime(seconds){
    const at=Math.round(seconds),label=fmtTime(at);
    return `<button type="button" class="verdict-time" data-moment-seek="${at}" aria-label="${esc(t('verdict.cardOpenTime',{time:label}))}">${label}</button>`;
  }
  function edgeAt(analysis,seconds){
    const moments=window.SSAPOMoment;
    if(!moments||!Number.isFinite(seconds))return '';
    return moments.advantageHtml(moments.advantageAt(analysis,seconds));
  }
  function castleVerdict(e,analysis){
    const imperial=t(e.mineAttacks?'verdict.cardImperialMine':'verdict.cardImperialTheirs');
    const response=t(e.mineAttacks?'verdict.cardResponseMine':'verdict.cardResponseTheirs');
    return `<p class="verdict-summary">${esc(t(e.mineAttacks?'verdict.cardLeadMine':'verdict.cardLeadTheirs',{gap:e.lead,span:e.span}))}</p>
      <ol class="verdict-flow">
        <li class="verdict-phase">
          <h4>${imperial}</h4>
          <div class="verdict-time-row">${verdictTime(e.imperial)}</div>
          <div class="verdict-time-row">${verdictTime(e.first)}<span>${t('verdict.cardFirstTarget')}</span></div>
          ${edgeAt(analysis,e.imperial)}
        </li>
        <li class="verdict-phase">
          <h4>${response}</h4>
          ${e.response.map(r=>`<div class="verdict-time-row">${verdictTime(r.seconds)}<span>${esc(t('verdict.cardResearch',{unit:r.unit}))}</span></div>`).join('')}
          ${edgeAt(analysis,e.response.at(-1).seconds)}
        </li>
        <li class="verdict-phase verdict-phase-focus">
          <h4>${t('verdict.cardCastle')}</h4>
          <div class="verdict-time-row">${verdictTime(e.last)}<span>${t('verdict.cardWindow')}</span></div>
          ${edgeAt(analysis,e.last)}
        </li>
      </ol><small>${t('verdict.cardTimeHint')}</small>`;
  }
  function raidDetails(m){
    const info=window.SSAPOVerdict.raidEvidence(m);
    if(info.state!=='found'){
      return `<div class="verdict-raids"><p>${t('verdict.raidsStatus.'+info.state)}</p></div>`;
    }
    const clock=seconds=>fmtTime(Math.floor(seconds));
    const rows=info.choices.map(raid=>{
      const own=raid.side==='mine';
      const times=raid.episodes.map(e=>clock(e.first_seconds));
      const shown=times.length<=6?times.join(' · '):[...times.slice(0,2),'…',...times.slice(-3)].join(' · ');
      const evidence=t(own?'verdict.raidsMine':'verdict.raidsTheirs',{
        rounds:raid.episodes.length,count:raid.targets,x:raid.site[0],y:raid.site[1],
      });
      const paired=raid.episodes.find(e=>e.other_side_pressure)?.other_side_pressure;
      const tail=raid.sites>1?` <span>${esc(t('verdict.raidsMore',{count:raid.sites-1}))}</span>`:'';
      const front=paired?`<p>${esc(t(own?'verdict.raidsFrontTheirs':'verdict.raidsFrontMine',{
        from:clock(paired.first_seconds),to:clock(paired.last_seconds),castles:paired.castles,tcs:paired.town_centers,
      }))}</p>`:'';
      return `<li>${esc(evidence)}${tail}<p class="verdict-raid-times">${esc(shown)}</p>${front}</li>`;
    }).join('');
    const production=info.mine!=null&&info.theirs!=null&&info.mine+info.theirs>0?`<p>${esc(info.counts.text)}</p>`:'';
    return `<div class="verdict-raids"><ul>${rows}</ul>${production}</div>`;
  }
  function matchFlowHtml(flow,analysis){
    const phases=flow.phases.map(phase=>{
      const until=Number.isFinite(phase.until)?`<span>–</span>${verdictTime(phase.until)}`:'';
      return `<li class="verdict-phase">
        <div class="verdict-time-row">${verdictTime(phase.seconds)}${until}</div>
        ${edgeAt(analysis,phase.until??phase.seconds)}
        <p>${esc(phase.text)}</p>
      </li>`;
    });
    const summary=flow.summary?`<p class="verdict-summary">${esc(flow.summary)}</p>`:'';
    return `${summary}<ol class="verdict-flow match-flow">${phases.join('')}</ol>`;
  }

  function verdictCard(m){
    const v=window.SSAPOVerdict?.of(m,I18N.lang(),label);if(!v)return '';
    const outcome=m.result==='win'?'win':m.result==='loss'?'loss':'unknown';
    const heading=v.flow||v.kind==='castle-delay'?'flow.label':'verdict.observedLabel';
    const observation=v.kind==='none'?'':`<span class="verdict-label">${t(heading)}</span>`;
    const headline=v.title||v.evidence?.title||v.short;
    const battle=v.battle?.map(row=>`<li>${Number.isFinite(row.seconds)?verdictTime(row.seconds)+' ':''}${esc(row.text)}</li>`).join('');
    const details=battle?`${v.summary?`<p class="verdict-summary">${esc(v.summary)}</p>`:''}<ul class="verdict-battle">${battle}</ul>`:v.evidence?castleVerdict(v.evidence,m.analysis):
      `${v.text!==v.short?`<p class="verdict-summary">${esc(v.text)}</p>`:''}${v.kind!=='none'?`<small>${t('verdict.note')}</small>`:''}`;
    const end=m.analysis?.replay_end?.gg_seconds??m.analysis?.replay_end?.resign_seconds??m.analysis?.duration_game_seconds;
    const at=v.battle?.find(row=>Number.isFinite(row.seconds)&&row.seconds<end)?.seconds??end;
    const comparison=v.battle&&!v.flow&&Number.isFinite(at)?
      `<div class="verdict-position">${verdictTime(at)}${edgeAt(m.analysis,at)}</div>`:'';
    const content=v.flow?`${matchFlowHtml(v.flow,m.analysis)}<details><summary>${t('flow.evidence')}</summary>${details}</details>`:comparison+details;
    const method=v.kind==='none'?'':`<details class="edge-method"><summary>${t('edge.method')}</summary><p>${t('edge.limit')}</p></details>`;
    return `<section class="verdict-card verdict-${v.tone}" data-section="verdict" aria-labelledby="verdict-heading">
      <div class="verdict-meta"><span class="verdict-label">${t('verdict.cardLabel')}</span>${observation}<span class="verdict-outcome verdict-outcome-${outcome}">${t('result.'+outcome)}</span></div>
      <h3 id="verdict-heading">${esc(headline)}</h3>${content}<details><summary>${t('verdict.raidsLabel')}</summary>${raidDetails(m)}</details>${method}
    </section>`;
  }
  function openSettings() {
    $('#settings-profile').textContent=`${report.profile?.name||selectedName} · ID ${selectedProfile} · 1v1`;
    $('#settings-profile-link').textContent=t(selectedProfile===26260702?'settings.insights':'settings.companion');
    $('#settings-profile-link').href=selectedProfile===26260702?'https://www.aoe2insights.com/user/13810994/':`https://www.aoe2companion.com/players/${selectedProfile}`;
    $('#settings-collection-note').textContent=t('settings.collectNote');
    $('#lang-select').value=I18N.lang();
    if(!$('#settings-dialog').open)$('#settings-dialog').showModal();
  }
  function reviewSignals(match) {
    const a=match.analysis, other=a?.opponents?.length===1?a.opponents[0]:null;
    if(!other)return [];
    const mine=a.metrics||{}, theirs=other.metrics||{}, signals=[];
    const add=(positive,title,evidence,meaning,stage='전체')=>signals.push({positive,title,evidence,meaning,stage});
    const ages=['봉건','성주','왕정'];
    for(const age of ages){
      const hasArrival=Number.isFinite(mine.age_checkpoints?.[age]?.reached_seconds)&&Number.isFinite(theirs.age_checkpoints?.[age]?.reached_seconds);
      const left=hasArrival?mine.age_checkpoints[age].reached_seconds:mine.age_commands?.[age],right=hasArrival?theirs.age_checkpoints[age].reached_seconds:theirs.age_commands?.[age];
      if(!Number.isFinite(left)||!Number.isFinite(right)||Math.abs(right-left)<10)continue;
      const lead=right-left;
      add(lead>0,t('sig.age',{age:ageName(age),what:t(hasArrival?'sig.reach':'sig.cmd'),n:Math.round(Math.abs(lead)),dir:t(lead>0?'sig.ahead':'sig.behind')}),
        t('common.meOpp',{a:fmtTime(left),b:fmtTime(right)}),
        t(hasArrival?(lead>0?'sig.m1':'sig.m2'):(lead>0?'sig.m3':'sig.m4')),age);
    }
    const compareArrivals=['봉건','성주'].every(age=>[mine,theirs].every(p=>Number.isFinite(p.age_checkpoints?.[age]?.reached_seconds)));
    const comparisonTime=(p,age)=>compareArrivals?p.age_checkpoints[age].reached_seconds:p.age_commands?.[age];
    const f1=comparisonTime(mine,'봉건'),f2=comparisonTime(theirs,'봉건');
    const c1=comparisonTime(mine,'성주'),c2=comparisonTime(theirs,'성주');
    if([f1,f2,c1,c2].every(Number.isFinite)&&f1>f2+10&&c1<c2){
      add(true,t('sig.rev',{what:t(compareArrivals?'sig.reach':'sig.cmd')}),
        t('sig.revEv',{a:Math.round(f1-f2),b:Math.round(c2-c1)}),
        t('sig.revM',{basis:t(compareArrivals?'sig.basisNotice':'sig.basisCmd')}),'봉건');
    }
    const combatTechs={'Scale Barding Armor':'기병 방어 1단계','Chain Barding Armor':'기병 방어 2단계','Plate Barding Armor':'기병 방어 3단계','Scale Mail Armor':'보병 방어 1단계','Chain Mail Armor':'보병 방어 2단계','Plate Mail Armor':'보병 방어 3단계','Padded Archer Armor':'궁사 방어 1단계','Leather Archer Armor':'궁사 방어 2단계','Ring Archer Armor':'궁사 방어 3단계','Fletching':'원거리 공격 1단계','Bodkin Arrow':'원거리 공격 2단계','Bracer':'원거리 공격 3단계','Forging':'근접 공격 1단계','Iron Casting':'근접 공격 2단계','Blast Furnace':'근접 공격 3단계','Bloodlines':'혈통','Ballistics':'탄도학'};
    const upgrades=[];
    for(const [tech,label] of Object.entries(combatTechs)){
      const left=mine.first_research_commands?.[tech],right=theirs.first_research_commands?.[tech];
      if(!Number.isFinite(left)||!Number.isFinite(right)||Math.abs(right-left)<30)continue;
      upgrades.push({label:english()?tech:label,left,right,gap:right-left});
    }
    upgrades.sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap));
    for(const u of upgrades.slice(0,2))add(u.gap>0,t('sig.tech',{name:u.label,n:Math.round(Math.abs(u.gap)),dir:t(u.gap>0?'sig.ahead':'sig.behind')}),
      t('common.meOpp',{a:fmtTime(u.left),b:fmtTime(u.right)}),
      t(u.gap>0?'sig.t1':'sig.t2'));
    return signals;
  }
  const reviewCopy=(value,fallback)=>window.SSAPOReviewCopy?.display(value,fallback)??value;
  function findingCard(f,opponent=false) {
    const evidence=opponent?f.evidence.replace(/나 (?=\d)/g,'__PLAYER__ ').replace(/상대 (?=\d)/g,'나 ').replace(/__PLAYER__ /g,'상대 '):f.evidence;
    return `<article class="signal-card ${f.kind==='review'?'negative':f.kind==='advantage'?'positive':'investment'}"><span class="finding-stage">${esc(ageName(f.stage))} · ${t(f.kind==='review'?'review.kindReview':f.kind==='advantage'?'review.kindAhead':'review.kindProduction')}</span><h4>${esc(reviewCopy(f.title))}</h4><p>${esc(reviewCopy(evidence))}</p><details><summary>${t(opponent?'review.oppTip':'review.tip')}</summary><p>${esc(reviewCopy(f.action))}</p></details></article>`;
  }
  // One card per comparison, told once from my side (review revision 3): the same cards in the same order in every
  // match; a card with nothing to compare says why instead of disappearing.
  function comparisonCard(c) {
    const tone={ahead:['positive',t('tone.ahead')],behind:['negative',t('tone.behind')],even:['investment',t('tone.even')],split:['investment',t('tone.split')],none:['investment none',t('tone.none')]}[c.verdict]||['investment',''];
    // One row per comparison: what it is, my number and theirs side by side, the verdict as a chip; under it one
    // sentence saying what the difference means. The numbers behind it and the tip are folded away.
    const lead=c.verdict==='ahead'?0:c.verdict==='behind'?1:-1;
    const value=(text,who,i)=>`<span class="cmp-value${lead===i?' lead':''}"><small>${who}</small>${esc(reviewCopy(text,"—"))}</span>`;
    const values=c.mine!=null&&c.theirs!=null?`<div class="cmp-values">${value(c.mine,t('common.me'),0)}${value(c.theirs,t('common.opp'),1)}</div>`:'<div class="cmp-values"></div>';
    const more=c.evidence||c.rows?.length||c.action;
    // APP-29: cards saved before 12-05 call the ranged attack line 궁사 공격; the line names are the same everywhere
    const rowText=r=>c.key==='upgrades'?String(r).replace(/궁사 공격/g,'원거리 공격'):r;
    return `<article class="comparison-card cmp-row ${tone[0]}" data-comparison="${esc(c.key)}"><div class="cmp-head"><h4>${esc(reviewCopy(c.title))}</h4>${values}<span class="cmp-chip" title="${tone[1]}">${esc(reviewCopy(c.headline))}</span></div>${c.insight?`<p class="cmp-insight">${esc(reviewCopy(c.insight))}</p>`:''}${more?`<details><summary>${t('review.evidenceTip')}</summary>${c.evidence?`<p>${esc(reviewCopy(c.evidence))}</p>`:''}${c.rows?.length?`<ul class="comparison-rows">${c.rows.map(r=>`<li${c.key==='upgrades'&&(r==='전투'||r==='경제')?' class="cmp-subhead"':''}>${esc(reviewCopy(rowText(r)))}</li>`).join('')}</ul>`:''}${c.action?`<p class="cmp-tip">${esc(reviewCopy(c.action))}</p>`:''}</details>`:''}</article>`;
  }
  // APP-35 (user 12-06): villager-production pauses decide little on their own (53–58% on 683 matches), and many
  // are on purpose (saving for an age-up, a rush). So the card no longer says who was ahead: it lists my pauses
  // of a minute or more (20 minutes in, not during an age-up or TC research — the collector's review_candidate),
  // what I ordered meanwhile, and asks me whether it was intended.
  let gapMatch=null;
  function pauseCard(c){
    const a=gapMatch?.analysis,gaps=(a?.review?.own?.villager_command_gaps||[]).filter(g=>g.review_candidate).sort((x,y)=>x.start-y.start);
    const tl=a?.metrics?.full_timeline||[],market=a?.metrics?.market?.events||[];
    const during=g=>{
      const n={build:0,army:0,research:0,age:0,market:0};
      for(const e of tl){
        if(!(e.seconds>=g.start&&e.seconds<=g.end))continue;
        if(e.kind==='BUILD')n.build++;
        else if((e.kind==='QUEUE'||e.kind==='TRAIN')&&e.label!=='Villager'&&e.amount>0)n.army+=e.amount;
        else if(e.kind==='RESEARCH'){if(/ Age$/.test(e.label))n.age++;else n.research++;}
      }
      n.market=market.filter(e=>e.seconds>=g.start&&e.seconds<=g.end).length;
      const parts=[n.age&&t('pause.age'),n.build&&t('pause.build',{n:n.build}),n.army&&t('pause.army',{n:n.army}),n.research&&t('pause.research',{n:n.research}),n.market&&t('pause.market',{n:n.market})].filter(Boolean);
      return parts.length?parts.join(' · '):t('pause.nothing');
    };
    const longest=gaps.reduce((x,g)=>g.seconds>(x?.seconds||0)?g:x,null);
    const head=gaps.length?t('pause.head',{n:gaps.length,longest:`${Math.round(longest.seconds)}`}):t('pause.none');
    const rows=gaps.map(g=>`<li>${fmtTime(g.start)}–${fmtTime(g.end)} · ${t('pause.sec',{n:Math.round(g.seconds)})} — ${esc(during(g))}</li>`).join('');
    return `<article class="comparison-card cmp-row investment" data-comparison="${esc(c.key)}"><div class="cmp-head"><h4>${t('pause.title')}</h4><div class="cmp-values"></div><span class="cmp-chip">${t('pause.chip')}</span></div><p class="cmp-insight">${esc(head)}</p>${gaps.length?`<ul class="comparison-rows pause-rows">${rows}</ul><p class="cmp-tip">${t('pause.ask')}</p>`:''}</article>`;
  }
  function comparisonCards(items) {
    return items.length?items.map(c=>c.key==='villager-gap'?pauseCard(c):comparisonCard(c)).join(''):`<p class="compact-note">${t('review.noCards')}</p>`;
  }
  function findingSide(title,items,empty=t('review.notEnough')) {
    const render=f=>findingCard(f,title==='상대');
    return `<section class="signal-group"><h3>${esc(title==='나'?t('common.me'):title==='상대'?t('common.opp'):title)}<span>${items.length}</span></h3>${items.length?items.slice(0,2).map(render).join(''):`<p class="compact-note">${esc(empty)}</p>`}${items.length>2?`<details class="more-signals"><summary>${t('review.moreN',{n:items.length-2})}</summary>${items.slice(2).map(render).join('')}</details>`:''}</section>`;
  }
  function renderOpenings(match,none) {
    const a=match.analysis||{};
    return `<section class="opening-pair" data-section="openings" aria-label="${t('opening.label')}">${[[t('common.me'),a.metrics,a.review?.own],[t('common.opp'),a.opponents?.[0]?.metrics,a.review?.opponent]].map(([title,metrics,summary])=>{
      const opening=metrics?window.SSAPOOpening?.classify(metrics,a.duration_game_seconds):null;
      const first=summary?.first_military_unit,at=summary?.first_military_seconds;
      const firstWhy=none?'—':!a.review?t('opening.oldNone'):t('opening.noMilitary');
      return `<div class="opening-player"><h3>${title}</h3><p><span>${t('opening.firstUnit')}</span>${first?`<b>${esc(label(first))}</b><time>${fmtTime(at)}</time>`:`<b class="opening-none">${esc(firstWhy)}</b>`}</p><p><span>${t('opening.opening')}</span>${opening?.opening_label?`<strong>${esc(openingName(opening))}</strong>`:`<b class="opening-none">${none?'—':t('opening.undecided')}</b>`}</p></div>`;
    }).join('')}</section>`;
  }
  // opening.js keeps Korean labels (parity with scripts/opening.py); English builds the name from the opening key
  function openingName(o){
    if(!english()||!o.opening)return o.opening_label;
    const parts=o.opening.split('_then_');
    if(parts.length===1&&['spears','skirmishers'].includes(parts[0])&&/중심$/.test(o.opening_label||''))return t('opening.focus',{name:t('opening.'+parts[0])});
    return parts.map(k=>I18N.dict['opening.'+k]?t('opening.'+k):k).join(' → ');
  }
  // an analysis before the review cards (or none): the old signals go into my column so the layout stays
  function legacyReview(match){
    const own=match.analysis?reviewSignals(match).map(s=>({kind:s.positive?'advantage':'review',stage:s.stage,title:s.title,evidence:s.evidence,action:s.meaning})):[];
    return {own_findings:own,opponent_findings:[],legacy:true};
  }
  function renderEvidenceReview(match,none) {
    const a=match.analysis,review=a?.review||legacyReview(match);
    const stages=['전체','암흑','봉건','성주','왕정'];
    const feudal=['봉건'].every(age=>[a?.metrics,a?.opponents?.[0]?.metrics].every(p=>Number.isFinite(p?.age_checkpoints?.[age]?.reached_seconds)));
    const practiceWhy=none||(!a.review?t('review.practiceOld',{rev:revOf(a)||'?'}):t(feudal?'review.practiceNone':'review.practiceNeeds'));
    const practice=review.practice?`<details class="practice-card" data-section="practice"><summary><strong>${esc(reviewCopy(review.practice.title))}</strong><span>${t('review.practiceRange',{a:fmtTime(review.practice.current_seconds),b:fmtTime(review.practice.target_seconds)})}</span></summary><p>${esc(reviewCopy(review.practice.evidence))}</p><p>${esc(reviewCopy(review.practice.action))}</p></details>`
      :`<section class="practice-none" data-section="practice"><strong>${t('review.practice')}</strong><span>${esc(practiceWhy)}</span></section>`;
    const emptyOwn=none||t('review.notEnough'),emptyTheirs=none||t(review.legacy?'review.oldTheirs':'review.notEnough');
    return `${practice}${renderOpenings(match,none)}<div class="findings" data-section="findings"><div class="panel-toolbar"><div class="segments stage-segments" role="group" aria-label="${t('review.stageLabel')}">${stages.map((s,i)=>`<button data-review-stage="${s}" aria-pressed="${i===0}">${ageName(s)}</button>`).join('')}</div><button class="subtle" data-open-panel="numbers">${t('review.toNumbers')}</button></div>${review.comparisons?`<div id="comparison-findings" class="comparison-cards">${comparisonCards(review.comparisons)}</div>`:`<div class="signal-columns"><div id="own-findings">${findingSide('나',review.own_findings,emptyOwn)}</div><div id="opponent-findings">${findingSide('상대',review.opponent_findings,emptyTheirs)}</div></div>`}</div>`;
  }
  function renderFieldTimeline(field,duration) {
    const {end,lanes}=window.SSAPOFieldControl.timeline(field,duration);
    if(!end)return '';
    const names={home:t('flow.home'),middle:t('flow.middle'),away:t('flow.away')};
    return `<details class="field-windows flow-overview" data-section="field-activity" open><summary>${t('flow.activity')} </summary><div class="field-time-chart"><div class="field-time-labels" aria-hidden="true">${lanes.map(l=>`<span>${names[l.zone]}</span>`).join('')}</div><div id="field-time-plot" class="field-time-plot" data-duration="${end}" style="--field-cursor:0%"><div class="field-time-lanes" aria-hidden="true">${lanes.map(l=>`<div class="field-lane-track" data-field-track="${l.zone}" title="${t('flow.trackTitle')}">${l.marks.map(m=>`<span class="field-time-mark field-${l.zone}" style="left:${m.left}%;width:${m.width}%"></span>`).join('')}</div>`).join('')}</div><span class="field-time-cursor" aria-hidden="true"></span><div class="field-time-axis" aria-hidden="true">${[0,.25,.5,.75,1].map(t=>`<span style="left:${t*100}%">${fmtTime(end*t)}</span>`).join('')}</div></div></div><p id="field-time-hint" class="field-time-hint">${t('flow.trackHint')}</p></details>`;
  }
  function renderFieldControl(field) {
    if(!field)return '';
    const zones=[['home',t('flow.home')],['middle',t('flow.middle')],['away',t('flow.away')]];
    const names=Object.fromEntries(zones);
    const largest=zones.filter(([id])=>field.seconds[id]===Math.max(...Object.values(field.seconds))).map(([id])=>id);
    const lead=!field.total?t('flow.noOverlap'):!field.enough?t('field.short'):largest.length===1?t('field.most',{zone:names[largest[0]]}):t('field.several');
    return `<section class="field-control" aria-labelledby="field-title"><div class="field-heading"><h3 id="field-title">${t('field.title')}</h3></div><p class="field-lead">${lead}</p>${field.total?`<p class="field-caption">${t('field.caption',{t:fmtTime(Math.round(field.total)),n:field.bins})}${field.enough?t('field.share'):''}</p>${field.enough?`<div class="field-bar" role="img" aria-label="${zones.map(([id,name])=>name+' '+field.percentages[id]+'%').join(', ')}">${zones.map(([id])=>`<span class="field-${id}" style="flex:${field.percentages[id]}"></span>`).join('')}</div>`:''}<div class="field-stats">${zones.map(([id,name])=>`<div><span>${name}</span>${field.enough?`<strong>${field.percentages[id]}<small>%</small></strong>`:''}<time>${fmtTime(Math.round(field.seconds[id]))}</time></div>`).join('')}</div>`:''}</section>`;
  }
  function renderNumbersPanel(review,mine,theirs,other,reason) {
    // APP-20: the same six segments in every match; without the review numbers each says why
    const panels=['core','requests','checkpoints','phases','market','benchmark'].map(id=>[id,t('num.'+id)]);
    const segments=`<div class="segments numbers-segments" role="group" aria-label="${t('num.label')}">${panels.map(([id,name],i)=>`<button data-numbers="${id}" aria-pressed="${i===0}">${name}</button>`).join('')}</div>`;
    if(!review)return `<div data-section="numbers">${segments}${panels.map(([id],i)=>`<section data-number-panel="${id}"${i?' hidden':''}>${why(reason)}</section>`).join('')}</div>`;
    const a=review.own,b=review.opponent;
    const at15=s=>s.checkpoints.find(p=>p.seconds===900)?.villager_requests;
    const longest=s=>s.villager_command_gaps.length?Math.max(...s.villager_command_gaps.map(g=>g.seconds)):null;
    const core=[
      ['eAPM',number(mine.eapm),number(theirs.eapm)],
      (()=>{const [o,p,n]=typeof eapmMedians==='function'?eapmMedians():[null,null,0];return n>=3?[t('num.eapmMedian',{n}),number(Math.round(o)),t('num.opponents',{x:number(Math.round(p))})]:[t('num.eapmMedian',{n}),t('num.from3'),'—'];})(),
      ...ageList.map(age=>[t('age.reached',{age:ageName(age)}),fmtTime(checkpoint(mine,age).reached_seconds),fmtTime(checkpoint(theirs,age).reached_seconds)]),
    ];
    const requests=[
      [t('num.firstArmy'),fmtTime(a.first_military_seconds),fmtTime(b.first_military_seconds)],
      [t('num.feudalToArmy'),Number.isFinite(a.after_feudal_first_military_seconds)?t('common.sec',{n:Math.round(a.after_feudal_first_military_seconds)}):'—',Number.isFinite(b.after_feudal_first_military_seconds)?t('common.sec',{n:Math.round(b.after_feudal_first_military_seconds)}):'—'],
      [t('num.vil15'),number(at15(a)),number(at15(b))],
      [t('num.vilAll'),number(a.villager_requests),number(b.villager_requests)],
      [t('num.armyAll'),number(a.military_requests),number(b.military_requests)],
      [t('num.armyTypes'),number(a.military_types),number(b.military_types)],
      [t('num.researchKinds'),number(a.research_kinds),number(b.research_kinds)],
      [t('num.extraTc'),t('common.times',{n:number(a.additional_tc_build_commands)}),t('common.times',{n:number(b.additional_tc_build_commands)})],
      [t('num.vilGap'),fmtTime(longest(a)),fmtTime(longest(b))]
    ];
    const points=[...new Set([...a.checkpoints,...b.checkpoints].map(p=>p.seconds))].sort((x,y)=>x-y);
    const point=(s,at)=>{const p=s.checkpoints.find(p=>p.seconds===at);return p?t('num.point',{v:number(p.villager_requests),m:number(p.military_requests)}):'—';};
    const phase=s=>t('num.phase',{s:fmtTime(s.start),e:fmtTime(s.end),v:number(s.villager_requests),m:number(s.military_requests),r:number(s.research_kinds),b:number(s.building_commands)});
    const phases=[...new Set([...a.phases,...b.phases].map(p=>p.stage))];
    let html=`<div data-section="numbers">${segments}<section data-number-panel="core">${compareTable(core,other)}</section><section data-number-panel="requests" hidden>${compareTable(requests,other)}</section><section data-number-panel="checkpoints" hidden>${points.length?'':why(t('num.noPoints'))}${compareTable(points.map(s=>[t('num.minTotal',{n:Math.round(s/60)}),point(a,s),point(b,s)]),other)}</section><section data-number-panel="phases" hidden>${phases.length?'':why(t('num.noPhases'))}${compareTable(phases.map(stage=>{const l=a.phases.find(p=>p.stage===stage),r=b.phases.find(p=>p.stage===stage);return [ageName(stage),l?phase(l):'—',r?phase(r):'—'];}),other)}</section>`;
    if(!mine.market&&!theirs.market)html+=`<section data-number-panel="market" hidden>${why(t('num.noMarket'))}</section>`;
    else{
      const total=(m,kind,resource)=>m.market?number(m.market.events.filter(e=>e.kind===kind&&e.label===resource).reduce((n,e)=>n+e.amount,0)):'—';
      const rows=['식량','목재','돌'].flatMap(resource=>['BUY','SELL'].map(kind=>[t('num.marketReq',{res:ageName(resource),act:t(kind==='BUY'?'num.buy':'num.sell')}),total(mine,kind,resource),total(theirs,kind,resource)]));
      const before=(m,age)=>{const p=checkpoint(m,age);if(!m.market||!Number.isFinite(p.command_seconds))return '—';const ev=p.market_previous_120s||[];return `${fmtTime(Math.max(0,p.command_seconds-120))}–${fmtTime(p.command_seconds)}\n`+(ev.length?ev.map(e=>`${fmtTime(e.seconds)} ${esc(ageName(e.label))} ${number(e.amount)} ${t(e.kind==='BUY'?'num.buy':'num.sell')}`).join('\n'):t('num.noTrade'));};
      html+=`<section data-number-panel="market" hidden>${compareTable(rows,other)}<h3>${t('num.before2')}</h3>${compareTable(ageList.filter(age=>Number.isFinite(checkpoint(mine,age).command_seconds)||Number.isFinite(checkpoint(theirs,age).command_seconds)).map(age=>[ageName(age),before(mine,age),before(theirs,age)]),other)}</section>`;
    }
    if(!review.personal_benchmarks.length)html+=`<section data-number-panel="benchmark" hidden>${why(t('num.noBenchmark'))}</section>`;
    else{
      html+=`<section data-number-panel="benchmark" hidden><p class="compact-note">${t('num.benchmarkNote')}</p><table class="timeline comparison"><thead><tr><th>${t('common.item')}</th><th>${t('num.thisMatch')}</th><th>${t('num.pastMedian')}</th></tr></thead><tbody>${review.personal_benchmarks.map(p=>`<tr><th scope="row">${esc(reviewCopy(p.label,t("common.item")))}</th><td>${fmtTime(p.current_seconds)}<small class="cell-meta">${t(p.delta_seconds<0?'diff.secEarlier':p.delta_seconds>0?'diff.secLater':'diff.sec0b',{n:Math.round(Math.abs(p.delta_seconds))})}</small></td><td>${fmtTime(p.median_seconds)}<small class="cell-meta">${t('common.games',{n:p.samples})}</small></td></tr>`).join('')}</tbody></table></section>`;
    }
    return html+'</div>';
  }

  function renderReview(match,none) {
    return renderEvidenceReview(match,none);
  }
  // the 복기 tab's age strip: 봉건 / 성주 / 왕정 in every match
  function ageGaps(mine,theirs,none){
    return `<div class="highlights" data-section="age-gaps">${ageList.map(age=>{
      const d=ageDifference(mine,theirs,age),a=Number.isFinite(d.a),b=Number.isFinite(d.b);
      const text=none?t('gaps.noRecord'):a&&b?d.text:t(!a&&!b?'gaps.neither':!a?'gaps.notMine':'gaps.notTheirs');
      return `<button class="highlight ${!a||!b||d.delta===0?'':d.delta<0?'ahead':'behind'}" data-open-panel="ages" data-open-age="${age}"><span>${t(d.reached?'age.reached':'age.clicked',{age:ageName(age)})}</span><strong>${esc(text)}</strong><small>${t('common.meOpp',{a:fmtTime(d.a),b:fmtTime(d.b)})}</small></button>`;
    }).join('')}</div>`;
  }
  // the whole analysis window body: header, five tabs and every section — the same list for every match (APP-20)
  function workspaceHtml(m) {
    gapMatch=m;
    const a=m.analysis,other=a?.opponents?.length===1?a.opponents[0]:null,mine=a?.metrics||{},theirs=other?.metrics||{};
    const none=a?'':noAnalysis(m);
    const result=t(m.result==='win'?'result.win':m.result==='loss'?'result.loss':'result.unknown');
    const opponent=other?.name||(m.players||[]).filter(p=>!p.is_self).map(p=>p.name).join(', ')||t('list.noOpponent');
    const header=`<header class="review-header"><div class="review-heading-row"><span class="outcome ${m.result==='loss'?'loss':''}">${result}</span><h2 id="review-title">${esc(m.map)}</h2></div>${matchCivs(m)}<p class="review-opponent">vs ${esc(opponent)}${rankedText(m,true)?` <span class="ranked-elo">${rankedText(m,true)}</span>`:''}</p><div class="review-meta"><span>${esc(date(m.started_at))} · ${fmtTime(a?.duration_game_seconds)}</span><span class="review-rating">${number(m.rating_before)} → ${number(m.rating_after)}</span></div></header>`;
    const links=`<footer class="review-footer"><a href="https://aoe.ms/replay/?gameId=${Number(m.id)}&amp;profileId=${Number(report.profile?.id||selectedProfile)}&amp;lang=${I18N.lang()}" target="_blank" rel="noopener noreferrer">${t('link.replay')}</a><a href="replay/?gameId=${Number(m.id)}&amp;profileId=${Number(report.profile?.id||selectedProfile)}&amp;lang=${I18N.lang()}" target="_blank" rel="noopener">${t('link.engine')}</a><a href="https://www.aoe2insights.com/match/${Number(m.id)}/" target="_blank" rel="noopener noreferrer">AoE2 Insights ↗</a><a href="https://aoe2.gg/matches/${Number(m.id)}?tab=insights" target="_blank" rel="noopener noreferrer">AoE2.GG ↗</a></footer>`;
    const ranked=a?window.SSAPORankedBenchmarks?.compare(m,selectedProfile,rankedData,window.SSAPOStateCurve):null;
    const R=window.SSAPORankedBenchmarks,H=window.SSAPOHousing;
    const housingWhy=none||(revOf(a)<11?t('why.oldNoEstimate',{rev:revOf(a)||'?'}):t('why.noEstimate'));
    const curve=a&&window.SSAPOStateCurve?.valid(a.state_curve)?window.SSAPOStateCurve.render(a.state_curve,mine,theirs):'';
    const income=a&&window.SSAPOEngineIncome?.valid(a.engine_income)?window.SSAPOEngineIncome.render(a.engine_income,[a.metrics?.full_timeline,a.opponents?.[0]?.metrics?.full_timeline]):'';
    const matchup=window.SSAPOCivMatchup?.mount(a?.civilization||m.civilization,other?.civilization||(m.players||[]).find(p=>!p.is_self)?.civilization,a?{duration:a.duration_game_seconds,mine:a.metrics,theirs:other?.metrics,result:m.result}:null)||'';
    const tabs=['summary','numbers','ages','production','timeline'].map(id=>[id,t('tab.'+id)]);
    return header+`<nav class="review-tabs" role="tablist" aria-label="${t('tab.label')}">${tabs.map(([id,title],i)=>`<button role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${i===0}" tabindex="${i===0?0:-1}" data-panel="${id}">${title}</button>`).join('')}</nav><div class="review-body">`
      +`<section id="panel-summary" role="tabpanel" aria-labelledby="tab-summary" tabindex="0">${verdictCard(m)}${H?.section(a?.housing,housingWhy)||''}${ageGaps(mine,theirs,none)}${window.SSAPOMoment?.section(a,none,label)||''}${R?.render(ranked,true,none)||''}${renderReview(m,none)}${matchup}${renderBasics(mine,theirs,other)}</section>`
      +`<section id="panel-numbers" role="tabpanel" aria-labelledby="tab-numbers" tabindex="0" hidden>${R?.render(ranked,false,none)||''}${curve||emptySection('state-curve','state-curve',t('curve.title'),none||curveWhy(a))}${income||window.SSAPOEngineIncome?.renderEmpty(none||incomeWhy(a))||''}${renderNumbersPanel(a?.review,mine,theirs,other,none||t('why.oldNumbers',{rev:revOf(a)||'?'}))}</section>`
      +`<section id="panel-ages" role="tabpanel" aria-labelledby="tab-ages" tabindex="0" hidden>${renderAgePanel(mine,theirs,other,ranked,a?.housing,none,a)}</section>`
      +`<section id="panel-production" role="tabpanel" aria-labelledby="tab-production" tabindex="0" hidden>${renderProductionPanel()}</section>`
      +`<section id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline" tabindex="0" hidden>${renderTimelinePanel(a||{},none)}</section></div>`+links;
  }
  let openMatchId=null;
  function openMatch(id) {
    const m=(report.matches||[]).find(m=>m.id===id);if(!m)return;
    const a=m.analysis,other=a?.opponents?.length===1?a.opponents[0]:null,mine=a?.metrics||{},theirs=other?.metrics||{};
    const context=(report.matches||[]).filter(row=>filter==='all'||row.result===filter),index=context.findIndex(row=>row.id===id);
    const newer=$('#match-newer'),older=$('#match-older');
    newer.disabled=index<=0;older.disabled=index<0||index>=context.length-1;
    newer.onclick=()=>{if(index>0)openMatch(context[index-1].id);};
    older.onclick=()=>{if(index>=0&&index<context.length-1)openMatch(context[index+1].id);};
    $('#match-subtitle').textContent=t('match.position',{i:index>=0?index+1:'',n:context.length,id:m.id});
    openMatchId=id;
    const workspace=workspaceHtml(m);
    $('#match-detail').innerHTML=`<div class="review-workspace">${workspace}</div>`;
    bindWorkspace($('#match-detail .review-workspace'),mine,theirs,other,a?.review||legacyReview(m),a?.map_view,m);
    const dialog=$('#match-dialog');dialog.scrollTop=0;
    document.body.classList.add('review-open');
    if(!dialog.open)dialog.showModal();
  }
  let loadRequest=null;
  function load() {
    if(loadRequest?.id===selectedProfile)return loadRequest.promise;
    const job={id:selectedProfile};job.promise=loadReport(job.id).finally(()=>{if(loadRequest===job)loadRequest=null;});loadRequest=job;return job.promise;
  }
  async function loadReport(id) {
    const rankedJob=loadRankedBenchmarks();
    $('#refresh').disabled=true;
    try {
      if(window.SSAPO_BOOTSTRAP&&id===26260702){await rankedJob;if(id!==selectedProfile)return false;report=Stored.unpack(structuredClone(window.SSAPO_BOOTSTRAP));render();return true;}
      const savedJob=reportStore.get(id);
      const response=await fetch(`${dataPath(id,'report.json')}?t=${Date.now()}`,{cache:'no-store'});
      if(id!==selectedProfile)return false;
      if(response.status===404&&id!==26260702){const saved=await savedJob;if(id!==selectedProfile)return false;report=Stored.merge(id,liveReports.get(id),saved)||{schema_version:1,profile:{id,name:selectedName},matches:[],pending_profile:true};render();return true;}
      if(!response.ok)throw Error(`HTTP ${response.status}`);
      const incoming=await response.json();
      const saved=await savedJob;
      await rankedJob;
      if(id!==selectedProfile)return false;
      if(!Stored.valid(incoming,id))throw Error('Profile report mismatch');
      // Published, this tab's direct collection and the copy saved in this browser are combined match by match
      // (APP-18): a newer published report no longer drops the matches only a direct collection had or analysed.
      report=Stored.merge(id,incoming,liveReports.get(id),saved);selectedName=report.profile.name||selectedName;render();
      if(Stored.signature(report)!==Stored.signature(saved))reportStore.put(report);
      return true;
    } catch(error) {
      if(id!==selectedProfile)return false;
      // Keep what was shown or saved: a failed fetch (e.g. during a Pages deploy) must not empty the list.
      const kept=Stored.merge(id,report,liveReports.get(id),await reportStore.get(id));
      if(id!==selectedProfile)return false;
      report={...(kept||report),sync_error:t('load.failed')};render();console.warn('Report loading failed:',error.message);return false;
    } finally {if(id===selectedProfile)$('#refresh').disabled=false;}
  }
  async function selectProfile(id,name,writeUrl=true){
    id=window.SSAPOPlayers.profileId(id);if(!id)return;
    collectionWatch.stop();directCollection.stop();collectionRequestSerial++;collectBusy=false;hideCollection();
    $('#match-dialog').close();document.body.classList.remove('review-open');
    selectedProfile=id;selectedName=name||knownName(id);
    report={profile:{id,name:selectedName},matches:[]};filter='all';visible=12;syncFilter();
    if(writeUrl){const u=new URL(location.href);if(id===26260702)u.searchParams.delete('profile');else u.searchParams.set('profile',String(id));history.pushState({},'',u);}
    $('#profile-view-note').textContent=id===26260702?'':t('profile.selectedNote');
    render();await load();
  }
  const shortcuts=document.querySelector('.profile-shortcuts');
  shortcuts.addEventListener('click',e=>{const b=e.target.closest('[data-profile-id]');if(b)selectProfile(b.dataset.profileId,b.dataset.profileName);});
  function renderShortcuts(){
    shortcuts.querySelectorAll('[data-featured]').forEach(b=>b.remove());
    for(const f of featured){const b=document.createElement('button');b.dataset.featured='1';b.dataset.profileId=f.id;b.dataset.profileName=f.name;b.textContent=f.name;if(f.nickname&&f.nickname!==f.name)b.title=f.nickname;shortcuts.appendChild(b);}
  }
  renderShortcuts();
  fetch(`data/featured.json?t=${Date.now()}`,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
    const rows=(d&&Array.isArray(d.profiles)?d.profiles:[]).map(f=>({id:Number(f.id),name:String(f.name||'').slice(0,24),nickname:String(f.nickname||'')})).filter(f=>Number.isInteger(f.id)&&f.id>0&&f.id!==26260702&&f.name);
    if(!rows.length)return;
    featured=rows;renderShortcuts();
    if(selectedName===t('profile.fallback',{id:selectedProfile})&&knownName(selectedProfile)!==selectedName){selectedName=knownName(selectedProfile);render();}
  }).catch(()=>{});
  window.addEventListener('popstate',()=>selectProfile(window.SSAPOPlayers.profileId(new URL(location.href).searchParams.get('profile'))||26260702,null,false));
  $('#player-search-form').addEventListener('submit',async e=>{
    e.preventDefault();const seq=++searchSequence,q=$('#player-query').value.trim();if(!q)return;
    $('#player-search-submit').disabled=true;$('#player-search-status').textContent=t('search.searching');
    try{
      if(!catalog){const r=await fetch('data/players.json');if(!r.ok)throw Error('Index unavailable');const data=await r.json();if(!Array.isArray(data.players))throw Error('Invalid index');catalog=data;}
      if(seq!==searchSequence)return;
      const found=window.SSAPOPlayers.search(catalog.players,q),numeric=window.SSAPOPlayers.profileId(q);
      if(numeric&&!found.length)found.push({id:numeric,name:t('profile.fallback',{id:numeric})});
      $('#player-results').innerHTML=found.map(p=>`<button class="player-result" data-result-id="${p.id}"><strong>${esc(p.name)}</strong><span>ID ${p.id}${Number.isFinite(p.rating)?t('search.points',{n:number(p.rating)}):''}${Number.isFinite(p.rank)?t('search.rank',{n:number(p.rank)}):''}</span></button>`).join('');
      $('#player-results').querySelectorAll('[data-result-id]').forEach(b=>b.addEventListener('click',()=>{const p=found.find(p=>p.id===Number(b.dataset.resultId));selectProfile(p.id,p.name);}));
      $('#player-search-status').textContent=found.length?t('search.found',{n:found.length,date:date(catalog.updated_at)})+(catalog.complete?'':t('search.partial')):t('search.none');
    }catch(error){
      if(seq!==searchSequence)return;
      const id=window.SSAPOPlayers.profileId(q)||(featured.find(f=>[f.name,f.nickname].some(n=>n&&n.toLowerCase()===q.toLowerCase()))||{}).id||(['hera','헤라'].includes(q.toLowerCase())?199325:null);
      if(id){await selectProfile(id,null);$('#player-search-status').textContent=t('search.byId');}
      else $('#player-search-status').textContent=t('search.failed');
    }finally{if(seq===searchSequence)$('#player-search-submit').disabled=false;}
  });
  // APP-28: one box, the same parts in every state; the elapsed time ticks once a second while a collection runs
  function showCollection(state,info={}){
    if(!collectionShown||!collectionTick)collectionEnded=0;
    collectionShown=[state,info];
    if(['complete','failed'].includes(state)){collectionEnded=Date.now();clearInterval(collectionTick);collectionTick=null;}
    drawCollection();
  }
  function hideCollection(){collectionShown=null;collectionLast=null;clearInterval(collectionTick);collectionTick=null;$('#collection-feedback').hidden=true;}
  function drawCollection(){
    if(!collectionShown)return;
    const [state,info]=collectionShown,busy=!['complete','failed'].includes(state);
    const view=window.createCollectionClient.progressView(state,{...info,elapsedMs:(collectionEnded||Date.now())-collectionBegan,last:collectionLast});
    if(busy)collectionLast=view;
    const put=(selector,text)=>{const node=$(selector);if(node.textContent!==text)node.textContent=text;};
    const box=$('#collection-feedback');box.hidden=false;box.dataset.state=view.tone;
    put('#collection-title',view.title);put('#collection-elapsed',view.elapsed);put('#collection-hint',view.hint);
    const bar=$('#collection-bar'),percent=view.fraction===null?null:Math.round(view.fraction*100);
    bar.classList.toggle('indeterminate',percent===null);
    if(percent===null)bar.removeAttribute('aria-valuenow');else bar.setAttribute('aria-valuenow',percent);
    bar.setAttribute('aria-valuetext',percent===null?view.title:`${percent}% · ${view.title}`);
    bar.firstElementChild.style.width=percent===null?'':percent+'%';
    put('#collection-percent',percent===null?'':percent+'%');
    [...$('#collection-steps').children].forEach((item,i)=>{
      item.dataset.step=i===view.step?(view.tone==='failed'?'failed':'current'):i<view.done?'done':'todo';
      if(i===view.step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
    });
  }
  const directCollection=window.createCollectionClient({
    onState:(state,shared,info)=>showCollection(state,{shared,...info}),
    applyReport:async incoming=>{
      if(incoming.profile.id!==selectedProfile)return;
      const id=selectedProfile,saved=await reportStore.get(id);
      if(id!==selectedProfile)return;
      // keep every match already shown or saved; the direct collection only adds or upgrades matches (APP-18)
      const merged=Stored.merge(id,incoming,liveReports.get(id),report,saved)||Stored.unpack(incoming);
      liveReports.set(id,merged);report=merged;selectedName=merged.profile.name||selectedName;render();
      await reportStore.put(merged);
    }
  });
  async function requestCollection(){
    if(collectBusy)return;
    const serial=++collectionRequestSerial,requestedProfile=selectedProfile;
    collectBusy=true;render();
    hideCollection();collectionBegan=Date.now();collectionTick=setInterval(drawCollection,1000);showCollection('waking');
    try{
      const response=await fetch('collection-service.json',{cache:'no-store'});if(!response.ok)throw Error(t('collect.noConfig'));
      const config=await response.json();
      if(serial!==collectionRequestSerial||requestedProfile!==selectedProfile)return;
      if(!config.endpoint)throw Error(t('collect.noEndpoint'));
      await directCollection.start(config.endpoint,requestedProfile);
    }catch(error){if(serial===collectionRequestSerial)showCollection('failed',{message:error.message});}
    finally{if(serial===collectionRequestSerial){collectBusy=false;render();}}
  }
  const collectionWatch=window.createCollectionWatch({
    fetchStatus:async()=>{
      const r=await fetch(`${dataPath(selectedProfile,'status.json')}?t=${Date.now()}`,{cache:'no-store'});
      if(!r.ok)throw Error(`HTTP ${r.status}`);
      return r.json();
    },
    refreshReport:async status=>{
      const loaded=await load();
      return loaded&&Date.parse(report.last_checked_at)>=Date.parse(status.last_checked_at);
    },
    visible:()=>!document.hidden,
    onState:(state,detail)=>{
      const title=t('watch.'+state),hint=state==='failed'&&detail?detail:t('watch.'+state+'Hint');
      const box=$('#collection-feedback');box.hidden=false;box.dataset.state=state;
      if($('#collection-title').textContent!==title)$('#collection-title').textContent=title;
      if($('#collection-hint').textContent!==hint)$('#collection-hint').textContent=hint;
    }
  });
  $('#collection-dismiss').addEventListener('click',()=>{collectionWatch.stop();directCollection.stop();collectionRequestSerial++;collectBusy=false;render();hideCollection();});
  $('#match-dialog').addEventListener('close',()=>{document.body.classList.remove('review-open');$('#match-dialog').classList.remove('map-full');});
  $('#match-dialog').addEventListener('cancel',e=>{
    // Esc first leaves the enlarged map, a second Esc closes the window.
    if(!e.currentTarget.classList.contains('map-full'))return;
    e.preventDefault();e.currentTarget.classList.remove('map-full');
    const b=e.currentTarget.querySelector('[data-map-expand]');if(b){b.setAttribute('aria-pressed','false');b.textContent=t('flow.enlarge');}
  });
  $('#open-settings').addEventListener('click',openSettings);
  // APP-34: the language dropdown in the settings dialog switches at once: static text, the list, an open
  // settings dialog, the collection box and an open analysis window (same match, same tab) are drawn again
  function showLanguage(){
    I18N.apply(document);document.title=t('app.title');
    $('#lang-select').value=I18N.lang();
    $('#engine-demo-link').href=`replay/?demo=521084500&lang=${I18N.lang()}`;
    if(siteVersion)$('#site-version').textContent=versionText(siteVersion);
  }
  function switchLanguage(next){
    if(I18N.setLang(next)!==next)return;
    try{const u=new URL(location.href);if(u.searchParams.has('lang')){u.searchParams.set('lang',next);history.replaceState(history.state,'',u);}}catch{}
    showLanguage();render();
    if($('#settings-dialog').open)openSettings();
    if(collectionShown)drawCollection();
    $('#profile-view-note').textContent=selectedProfile===26260702?'':t('profile.selectedNote');
    const dialog=$('#match-dialog');
    if(dialog.open&&openMatchId!==null){
      const tab=dialog.querySelector('.review-tabs [aria-selected="true"]')?.dataset.panel;
      openMatch(openMatchId);
      if(tab)dialog.querySelector(`.review-tabs [data-panel="${tab}"]`)?.click();
    }
  }
  I18N.setLang(I18N.lang(),false);showLanguage();
  $('#lang-select').addEventListener('change',e=>switchLanguage(e.target.value));
  $('#refresh').addEventListener('click',()=>window.location.reload());
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>document.getElementById(b.dataset.close).close()));
  document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
  function syncFilter(){document.querySelectorAll('[data-filter]').forEach(b=>{b.classList.toggle('selected',b.dataset.filter===filter);b.setAttribute('aria-pressed',String(b.dataset.filter===filter));});}
  document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;visible=12;syncFilter();renderMatches();}));
  function syncKind(){document.querySelectorAll('[data-kind]').forEach(b=>{b.classList.toggle('selected',b.dataset.kind===kindFilter);b.setAttribute('aria-pressed',String(b.dataset.kind===kindFilter));});}
  document.querySelectorAll('[data-kind]').forEach(b=>b.addEventListener('click',()=>{kindFilter=b.dataset.kind;visible=12;syncKind();renderMatches();}));
  $('#load-more').addEventListener('click',()=>{visible+=12;renderMatches();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){load();collectionWatch.check();}});
  setInterval(()=>{if(!document.hidden)load();},120000);
  selectProfile(selectedProfile,selectedName,false);
  loadVersion();
})();
