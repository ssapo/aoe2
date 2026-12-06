'use strict';
(() => {
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const repo = 'ssapo/aoe2';
  let report = {profile:null, matches:[]}, filter = 'all', kindFilter = 'all', visible = 12;
  let rankedData=null,rankedLoad=null,rankedLoadedAt=0;
  // Which site code, analysis revision and engine made the published data (scripts/site_version.py).
  const versionText=v=>!v||v.schema_version!==1?'':[` · 분석 개정 ${Number(v.analysis_revision)||'?'}`,
    v.engine&&v.engine.research_commit?` · 엔진 ${v.engine.research_commit}`:'',v.site_commit?` · 사이트 ${v.site_commit}`:''].join('');
  async function loadVersion(){
    try{
      const response=await fetch('data/version.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
      if(response.ok)$('#site-version').textContent=versionText(await response.json());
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
  const knownName=id=>id===26260702?'ssapo':(featured.find(f=>f.id===id)||{}).name||`프로필 ${id}`;
  let selectedName=knownName(selectedProfile);
  let catalog=null,searchSequence=0,collectBusy=false,collectionRequestSerial=0,collectionShown=null,collectionLast=null,collectionTick=null,collectionBegan=0,collectionEnded=0;
  const liveReports=new Map();
  const Stored=window.SSAPOReportStore,reportStore=Stored.createStore();
  const dataPath=(id,file)=>id===26260702?`data/${file}`:`data/profiles/${id}/${file}`;
  const fmtTime = (s) => Number.isFinite(s) ? `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}` : '—';
  const date = (stamp) => stamp ? new Date(typeof stamp === 'number' ? stamp*1000 : stamp).toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '아직 수집 전';
  const number = (n) => Number.isFinite(n) ? n.toLocaleString('ko-KR') : '—';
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
    'Militia':'시민군','Man-at-Arms':'무장 병사','Long Swordsman':'장검병','Two-Handed Swordsman':'양손 검병',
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
  const label = value => names[value] || value;
  const ageList = ['봉건','성주','왕정'];
  const quantities = counts => Object.entries(counts||{}).filter(([,v])=>v>0).map(([k,v])=>`${label(k)} ${number(v)}`).join(' · ') || '지시 없음';
  function compareTable(rows, other) {
    return `<div class="table-scroll"><table class="timeline comparison"><thead><tr><th scope="col">항목</th><th scope="col" title="${esc(report.profile?.name||'ssapo')}">나</th><th scope="col" title="${esc(other?.name||'정보 없음')}${other?.civilization?' · '+esc(other.civilization):''}">상대</th></tr></thead><tbody>${rows.map(([title,left,right])=>`<tr><th scope="row">${esc(title)}</th><td>${esc(left)}</td><td>${esc(right)}</td></tr>`).join('')}</tbody></table></div>`;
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
    return a&&b?'':!a&&!b?`이 경기는 양쪽 모두 ${age}시대에 가지 않았어요`:!a?`나는 ${age}시대에 가지 않았어요`:`상대는 ${age}시대에 가지 않았어요`;
  }
  const agesIn = (mine,theirs) => ageList.filter(age=>mine.age_checkpoints?.[age]||theirs.age_checkpoints?.[age]||Number.isFinite(mine.age_commands?.[age])||Number.isFinite(theirs.age_commands?.[age]));
  const checkpoint = (metrics,age) => metrics.age_checkpoints?.[age] || {command_seconds:metrics.age_commands?.[age]};
  function ageDifference(mine,theirs,age) {
    const left=checkpoint(mine,age),right=checkpoint(theirs,age);
    const reached=[left.reached_seconds,right.reached_seconds].every(Number.isFinite);
    const a=reached?left.reached_seconds:left.command_seconds,b=reached?right.reached_seconds:right.command_seconds;
    const delta=Number.isFinite(a)&&Number.isFinite(b)?Math.floor(a)-Math.floor(b):null;
    return {a,b,reached,delta,text:delta===null?'비교 기록 부족':delta===0?'같은 시각':`${Math.abs(delta)}초 ${delta<0?'빠름':'늦음'}`};
  }
  function renderAgePanel(mine,theirs,other,ranked,housing,none,a) {
    const housingWhy=none||(revOf(a)<11?`예전 분석(개정 ${revOf(a)||'?'})이라 추정하지 않았어요.`:'이 경기는 추정하지 못했어요(재개한 경기 등).');
    return `<div data-section="ageup"><div class="panel-toolbar"><div class="segments" role="group" aria-label="비교할 시대">${ageList.map((age,i)=>`<button data-ageup="${age}" aria-pressed="${i===0}">${age}</button>`).join('')}</div><span class="toolbar-note">나 / 상대 비교</span></div>`+ageList.map((age,i)=>{
      const left=checkpoint(mine,age),right=checkpoint(theirs,age),diff=ageDifference(mine,theirs,age);
      const gone=none||notReached(mine,theirs,age);
      const reference=ranked?.ages?.find(r=>r.age===age);
      const rankedText=reference?'':none?'':window.SSAPORankedBenchmarks?.shortageText(ranked)||(!reachedAge(mine,age)?`${ranked?.minRating||2000}+ 기준과 비교 못 함 · 내가 이 시대에 가지 않았어요`:`${ranked?.minRating||2000}+ 기준과 비교 못 함 · ${ranked?.why||'같은 조건의 기준 경기가 부족해요'}`);
      const rankedLine=reference?`<p class="ranked-age-reference">${ranked.minRating}+ 기준 ${fmtTime(reference.reference.median)} · ${Math.round(Math.abs(reference.delta))}초 ${reference.delta>0?'늦음':reference.delta<0?'빠름':'차이 없음'}${window.SSAPORankedBenchmarks?.basis(reference.reference)?` · ${esc(window.SSAPORankedBenchmarks.basis(reference.reference))}`:''}</p>`:rankedText?`<p class="ranked-age-reference">${esc(rankedText)}</p>`:'';
      const requests=p=>Number.isFinite(p.command_seconds)&&p.unit_requests_before_click&&!p.unknown_unit_request_amounts?.includes('Villager')?number(p.unit_requests_before_click.Villager??0):'—';
      const recent=p=>p.unit_requests_previous_120s?quantities(p.unit_requests_previous_120s):'—';
      const prior=p=>p.unit_requests_before_click?quantities(Object.fromEntries(Object.entries(p.unit_requests_before_click).filter(([k])=>k!=='Villager'))):'—';
      return `<section data-age-panel="${age}" ${i?'hidden':''}><div class="panel-title"><h3>${age} ${diff.reached?'도달':'클릭'}</h3><span class="difference ${diff.delta===null||diff.delta===0?'':diff.delta<0?'ahead':'behind'}">${esc(diff.text)}</span></div>${gone?why(gone):''}${rankedLine}`+compareTable([
        ['시대업을 누른 시각',fmtTime(left.command_seconds),fmtTime(right.command_seconds)],
        ['시대가 바뀐 시각',fmtTime(left.reached_seconds),fmtTime(right.reached_seconds)],
        ['주민 생산 요청 · 누적',requests(left),requests(right)],
        ['다른 유닛 생산 요청 · 누적',prior(left),prior(right)],
        ['누르기 전 2분간 생산 요청',recent(left),recent(right)],
        ...(age==='봉건'?window.SSAPOHousing?.rows(housing)||[]:[])
      ],other)+(age==='봉건'?window.SSAPOHousing?.note(housing,housingWhy)||'':'')+'</section>';
    }).join('')+'</div>';
  }
  function renderProductionPanel() {
    return `<div data-section="production"><div class="panel-toolbar"><div class="segments" role="group" aria-label="기록 종류"><button data-category="unit_orders" aria-pressed="true">유닛</button><button data-category="research_orders" aria-pressed="false">업그레이드</button><button data-category="building_orders" aria-pressed="false">건물</button></div></div><div class="search-row"><input id="production-search" type="search" aria-label="생산·연구 기록 검색" placeholder="이름 검색 · 한글 / 영문" autocomplete="off"><span id="production-count" class="toolbar-note" role="status"></span></div><p id="production-basis" class="production-basis"></p><div id="production-table"></div></div>`;
  }
  function timelineRows(events) {
    const rows=new Map();
    for(const e of events){const second=Math.floor(e.seconds);if(!rows.has(second))rows.set(second,{second,mine:[],theirs:[]});rows.get(second)[e.side].push(e);}
    return [...rows.values()];
  }
  function splitTimeline(rows,civs=[],randoms=[]) {
    const types={QUEUE:'생산',DE_QUEUE:'생산',MULTIQUEUE:'생산',BUILD:'건설',RESEARCH:'연구',BUY:'시장 구매',SELL:'시장 판매'};
    const cell=events=>events.length?[...events].sort((a,b)=>a.seconds-b.seconds).map(e=>`<div class="timeline-order"><span>${esc(label(e.label))}${Number.isFinite(e.amount)?' × '+number(e.amount):''}</span><small>${esc(types[e.kind]||e.kind)}</small></div>`).join(''):'<span class="no-order" aria-label="이 시간에 기록 없음">—</span>';
    return `<table class="timeline event-table split-timeline"><colgroup><col class="time-col"><col><col></colgroup><thead><tr><th scope="col">시간</th><th scope="col" class="mine-col">${civBadge(civs[0],'나',randoms[0])}</th><th scope="col" class="theirs-col">${civBadge(civs[1],'상대',randoms[1])}</th></tr></thead><tbody>${rows.map(r=>`<tr><th scope="row">${fmtTime(r.second)}</th><td class="mine-col">${cell(r.mine)}</td><td class="theirs-col">${cell(r.theirs)}</td></tr>`).join('')}</tbody></table>`;
  }
  function renderTimelinePanel(analysis,none) {
    const field=window.SSAPOFieldControl.summarize(analysis.map_view,analysis.duration_game_seconds);
    const fieldWhy=none||(!analysis.map_view?'지도 기록이 없는 예전 분석이라 진영을 나눌 수 없어요.':!field?'양쪽 시작 TC 위치나 유닛 지시 기록이 없어 진영을 나눌 수 없어요.':'양쪽 지시가 가까이 겹친 구간을 찾지 못했어요.');
    const statistics=field?renderFieldControl(field):'';
    const activity=field?.total?renderFieldTimeline(field,analysis.duration_game_seconds):'';
    return `<div class="timeline-workspace">
      <div class="timeline-dock" role="group" aria-label="기록 재생 조작">
        <div class="player-controls"><button id="record-play" aria-label="재생" title="재생" aria-pressed="false"><svg class="play-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 20 12 9 19Z"/></svg><svg class="pause-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm7 0h4v14h-4z"/></svg></button><button id="record-prev" aria-label="이전 기록으로">이전</button><button id="record-next" aria-label="다음 기록으로">다음</button><label>배속 <select id="record-speed"><option value="1">1×</option><option value="4">4×</option><option value="16" selected>16×</option><option value="64">64×</option></select></label><output id="record-clock" aria-label="현재 시간 / 전체 시간"></output></div>
        <input id="record-seek" type="range" min="0" step="0.01" value="0" aria-label="기록 재생 시간">
        ${activity||`<details class="field-windows flow-overview" data-section="field-activity" open><summary>진영별 활동 </summary>${why(fieldWhy)}</details>`}
      </div>
      <div class="timeline-stage" data-section="map"><div id="building-map-host"></div></div>
      <details class="flow-statistics" data-section="field-stats"><summary>진영별 시간·비율</summary>${statistics||why(fieldWhy)}</details>
      <details class="timeline-history" data-section="history"><summary id="timeline-history-title">생산·건설·연구 명령 전체</summary><div class="panel-toolbar"><div class="segments" role="group" aria-label="기록을 볼 선수"><button data-side="both" aria-pressed="true">양측</button><button data-side="mine" aria-pressed="false">나</button><button data-side="theirs" aria-pressed="false">상대</button></div><label class="select-label">명령<select id="timeline-kind"><option value="all">전체</option><option value="QUEUE">생산</option><option value="BUILD">건설</option><option value="RESEARCH">연구</option><option value="BUY">시장 구매</option><option value="SELL">시장 판매</option></select></label><label class="select-label">시간<select id="timeline-range"></select></label></div><div class="timeline-pagination"><span id="timeline-count" role="status"></span><div><button id="timeline-prev" aria-label="이전 명령 페이지">이전</button><span id="timeline-page"></span><button id="timeline-next" aria-label="다음 명령 페이지">다음</button></div></div><div id="timeline-table"></div></details>
    </div>`;
  }
  function renderBasics(mine,theirs,other) {
    const controlled=p=>p.food_evidence?.livestock_control?`${number(p.food_evidence.livestock_control.observed_targets)}개체`:'—';
    const berry=p=>(p.berry_switches?.windows||[]).map(w=>`${fmtTime(w.start_seconds)}${w.end_seconds>w.start_seconds?'–'+fmtTime(w.end_seconds):''} (${w.workers}/${w.observed_berry_workers}명)`).join('; ')||'전환 시점을 찾지 못했어요.';
    const rows=[['eAPM',number(mine.eapm),number(theirs.eapm)],['첫 농장 건설 요청',fmtTime(mine.first_build_commands?.Farm),fmtTime(theirs.first_build_commands?.Farm)],['농장 건설 요청 횟수',number(mine.building_orders?.Farm?.commands??mine.command_counts?.Farm),number(theirs.building_orders?.Farm?.commands??theirs.command_counts?.Farm)],['직접 조작한 가축 · 누적',controlled(mine),controlled(theirs)],['열매 작업을 바꾼 시점 · 추정',mine.berry_switches?berry(mine):'—',theirs.berry_switches?berry(theirs):'—']];
    return `<details class="basic-comparison" data-section="basics"><summary>경제·조작 기록 비교</summary>${compareTable(rows,other)}</details>`;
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
      if(!a)return '분석이 없는 경기예요.';
      if(build&&build!==188329)return `게임 버전(빌드 ${build})이 달라 경기 재현을 하지 않았어요.`;
      if(rev<46)return `예전 분석(개정 ${rev||'?'})이에요. 자동 수집에서 다시 분석되면 나와요.`;
      if((a.opponents||[]).length!==1)return '1대1이 아닌 경기는 재현하지 않아요.';
      return '이 경기는 엔진 재현이 원본과 맞는 구간이 없어요.';
    };
    const basis=()=>category==='unit_orders'
      ?(made?`<b>${fmtTime(made.until_seconds)}</b>까지 나온 유닛 수예요${Number.isFinite(a.duration_game_seconds)?`(경기 ${fmtTime(a.duration_game_seconds)})`:''}. 엔진이 원본과 똑같이 재현한 구간만 셌어요.`
        :`<b>요청</b> 수예요. 나온 수는 세지 못했어요. ${esc(madeWhy())} 요청은 누른 수라, 자원이 모자라 거절됐거나 취소한 것도 들어 있어요.`)
      :category==='building_orders'?'건설 명령을 내린 횟수예요. 완공됐는지, 취소·파괴됐는지는 리플에 없어요.'
      :'처음 누른 시각이에요. 연구가 끝난 시각이 아니고, 취소됐거나 자원이 모자라 거절됐을 수 있어요.';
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
        return `<strong class="cell-value">요청 ${number(v.requested_amount)}</strong><small class="cell-meta">첫 요청 ${fmtTime(v.first_seconds)}</small>${v.unknown_amount_commands?'<small class="cell-meta">일부 수량 판독 불가</small>':''}`;
      };
      const cell=(v,k,side)=>{
        if(category==='unit_orders')return unitCell(v,k,side);
        if(!v)return '<span class="no-record">—</span>';
        const value=category==='unit_orders'?`요청 ${number(v.requested_amount)}`:category==='building_orders'?`${number(v.commands)}회`:fmtTime(v.first_seconds);
        const meta=category==='research_orders'?`${number(v.commands)}회 요청`:`첫 요청 ${fmtTime(v.first_seconds)}${category==='unit_orders'?' · '+number(v.commands)+'회':''}`;
        return `<strong class="cell-value">${value}</strong><small class="cell-meta">${meta}</small>${v.negative_amount?`<small class="cell-meta">음수 수량 ${number(v.negative_amount)}</small>`:''}${v.unknown_amount_commands?'<small class="cell-meta">일부 수량 판독 불가</small>':''}`;
      };
      root.querySelector('#production-count').textContent=`${keys.length}종`;
      root.querySelector('#production-table').innerHTML=keys.length?`<table class="timeline comparison data-table"><thead><tr><th scope="col">항목</th><th scope="col">나</th><th scope="col">상대</th></tr></thead><tbody>${keys.map(k=>`<tr><th scope="row">${esc(label(k))}</th><td>${cell(mine[category]?.[k],k,0)}</td><td>${cell(theirs[category]?.[k],k,1)}</td></tr>`).join('')}</tbody></table>`:'<p class="panel-empty">'+(query?'검색 결과 없음':'분석된 기록 없음')+'</p>';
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
    mapHost.innerHTML=mapData?`<div class="map-toolbar"><div class="map-legend">${civBadge(civs[0],'나',civRandoms[0])}${civBadge(civs[1],'상대',civRandoms[1])}</div><div class="map-focus"><button data-map-focus="all" aria-pressed="true">전체 맵</button><button data-map-focus="mine" aria-pressed="false">내 본진</button><button data-map-focus="theirs" aria-pressed="false">상대 본진</button>${Array.isArray(mapData.command_activity)?'<button id="map-activity" aria-pressed="true">유닛 지시</button>':''}<button class="map-expand" data-map-expand aria-pressed="false">크게 보기</button></div></div><canvas id="building-map" width="720" height="420" role="img" aria-label="실제 지형과 양측 건설·이동 지시 위치"></canvas><p id="building-map-info" class="compact-note" aria-live="polite">${Array.isArray(mapData.command_activity)?'원은 최근 30초의 지시 지점, 숫자는 선택 수예요.'+(Number.isFinite(mapData.command_units_until)?` 옆 글자는 움직인 유닛이에요(재시뮬레이션이 원본과 맞는 ${fmtTime(mapData.command_units_until)}까지만).`:''):'유닛 지시는 이 경기 재분석 후 표시돼요.'}</p>`:'<p class="compact-note">이 경기의 맵 자료는 다음 재분석 후 표시돼요.</p>';
    // Enlarged map: hide everything but the replay controls and the map; Esc or the button returns.
    const dialog=document.querySelector('#match-dialog');
    dialog?.classList?.remove('map-full');
    root.querySelector('[data-map-expand]')?.addEventListener('click',e=>{
      const on=!dialog?.classList?.contains('map-full');
      dialog?.classList?.toggle('map-full',on);
      e.currentTarget.setAttribute('aria-pressed',String(on));e.currentTarget.textContent=on?'작게 보기':'크게 보기';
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
    const showPlaying=playing=>{const text=playing?'일시정지':'재생';play.setAttribute('aria-pressed',String(playing));play.setAttribute('aria-label',text);play.title=text;};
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
    range.innerHTML='<option value="all">전체 시간</option>'+intervals.map(i=>`<option value="${i}">${i*5}–${(i+1)*5}분</option>`).join('');
    let side='both',page=0;
    const kind=root.querySelector('#timeline-kind'),size=15;
    const renderTimeline=()=>{
      const filtered=events.filter(e=>(side==='both'||e.side===side)&&(kind.value==='all'||(e.kind===kind.value)||(kind.value==='QUEUE'&&['DE_QUEUE','MULTIQUEUE'].includes(e.kind)))&&(range.value==='all'||Math.floor(e.seconds/300)===Number(range.value)));
      const rows=timelineRows(filtered);
      const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);
      root.querySelector('#timeline-count').textContent=`${number(filtered.length)}개 기록`;
      root.querySelector('#timeline-page').textContent=`${page+1} / ${pages}`;
      root.querySelector('#timeline-prev').disabled=page===0;
      root.querySelector('#timeline-next').disabled=page>=pages-1;
      const visible=rows.slice(page*size,(page+1)*size);
      root.querySelector('#timeline-table').innerHTML=visible.length?splitTimeline(visible,civs,civRandoms):'<p class="panel-empty">이 조건의 명령 없음</p>';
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
    $('#stat-record').textContent = known.length ? `${wins}승 ${known.length-wins}패 · 저장된 경기 기준` : '결과 확인 경기 기준';
    $('#stat-rating').textContent = number(latestRated?.rating_after);
    const delta = latestRated && Number.isFinite(latestRated.rating_before) ? latestRated.rating_after-latestRated.rating_before : null;
    $('#stat-delta').textContent = delta !== null ? `직전 경기 ${delta>0?'+':''}${delta} · 경기 유형별 차이 있음` : '레이팅 없음';
    $('#stat-analysis').textContent = number(matches.filter(m=>m.analysis_status==='complete').length);
    const [eapmOwn,eapmOpp,eapmCount]=eapmMedians();
    $('#stat-eapm').textContent = number(eapmOwn===null?null:Math.round(eapmOwn));
    $('#stat-eapm-note').textContent = eapmCount ? `분석 ${eapmCount}경기 · 상대 중앙값 ${number(Math.round(eapmOpp))}` : '분석된 경기 없음';
    $('#match-count').textContent=number(matches.length);
    $('#updated').textContent = `최근 수집 · ${date(report.updated_at)}`;
    const c = $('#connection');
    c.className = 'connection'+(report.sync_error?' error':'');
    if(report.sync_error) c.innerHTML=`<div class="text"><strong>수집 실패</strong><p>${esc(report.sync_error)} 마지막 확인: ${esc(date(report.last_checked_at))}</p></div><button class="connect">연결 확인</button>`;
    else if(report.pending_profile)c.innerHTML=`<div class="text"><strong>${esc(selectedName)}</strong> <small class="profile-context">· 현재 보는 유저</small><p>저장된 경기가 없어요. 지금 수집을 눌러 주세요.</p></div><button class="connect">계정 정보</button>`;
    else if(report.profile?.id) c.innerHTML=`<div class="text"><strong>${esc(report.profile.name)}</strong> <small class="profile-context">· 현재 보는 유저</small></div><button class="connect">계정 정보</button>`;
    else c.innerHTML='<div class="text"><strong>계정 연결 대기</strong><p>ssapo · 최초 수집 필요.</p></div><button class="connect">계정 정보</button>';
    const collectLink=document.createElement('button');
    collectLink.className='collect-now';collectLink.textContent=collectBusy?'수집 중…':'지금 수집';collectLink.disabled=collectBusy;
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
  const randomMark='<span class="civ-random" title="랜덤으로 정해진 문명"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3"/><circle cx="5.2" cy="5.2" r="1.25"/><circle cx="10.8" cy="10.8" r="1.25"/><circle cx="8" cy="8" r="1.25"/></svg>랜덤</span>';
  // civ_choice ({profile id: drawn at random}) is read from the replay header for every stored match;
  // an analysis of revision 30+ holds the same for a 1v1. Older values were the lobby preference.
  const drawnAtRandom=(m,pid,value)=>{const c=m?.civ_choice;if(c&&pid!=null&&Object.hasOwn(c,String(pid)))return c[String(pid)]===true;return Number(m?.analysis?.analysis_revision)>=30&&value===true;};
  // why the resource charts of the numbers tab are empty — said inside each chart's own section (APP-20)
  function curveWhy(a){
    const rev=revOf(a);
    return rev<10?`예전 분석(개정 ${rev||'?'})이라 자원 기록을 읽지 않았어요. 다시 분석되면 나와요.`:'이 리플에서 자원 기록을 읽지 못했어요.';
  }
  function incomeWhy(a){
    const rev=revOf(a),build=Number(a?.game_build);
    if(build&&build!==188329)return `이 경기는 게임 버전(빌드 ${build})이 달라 경기 재현을 하지 않았어요. 재현은 빌드 188329 경기만 돼요.`;
    if(rev<15)return `예전 분석(개정 ${rev||'?'})이에요. 자동 수집에서 다시 분석되면 나와요.`;
    return '엔진 재현이 원본과 맞는 구간이 5분 미만이거나 사이트에서 직접 수집한 경기라 수입 그래프를 만들 수 없어요.';
  }
  function noAnalysis(m){
    const text={unavailable:'리플을 받지 못해 분석이 없어요.',parser_error:'리플을 분석하지 못했어요.'}[m.analysis_status];
    // APP-32: a failed analysis also shows the recorded cause (from 12-06 on)
    const cause=m.analysis_status==='parser_error'&&m.analysis_error?` 원인: ${m.analysis_error}`:m.analysis_status==='parser_error'?' 원인은 기록되지 않았어요(12-06 전 실패) — 다음 수집 때 한 번 더 시도해서 원인을 남겨요.':'';
    return (m.analysis_note||text||'아직 분석 전이에요. 다음 수집 때 분석돼요.')+cause;
  }
  function civBadge(civ,side,random){
    const name=civNames[civ]||civ||'문명 확인 전';
    const icon=Object.hasOwn(civNames,civ)?`<img src="assets/civs/${civIconFiles[civ]||civ.toLowerCase()}.png" alt="" width="28" height="28" loading="lazy"${window.SSAPOCivInfo?.lines(civ)?` data-civ="${esc(civ)}" data-civ-name="${esc(name)}" aria-label="${esc(name)} 문명 특성"`:''}>`:'';
    return `<span class="civ-badge ${side==='나'?'own-civ':'opponent-civ'}"${window.SSAPOCivInfo?.lines(civ)?'':` title="${esc(civ||name)}"`}><small>${esc(side)}</small>${icon}<span>${esc(name)}</span>${random===true?randomMark:''}</span>`;
  }
  // 경기 종류: 게임 서버 match type 번호. GetAvailableLeaderboards의 leaderboardmap과 aoe2companion의 경기별 순위표 이름으로 확인(2026-11-26).
  // 랭크 = 순위표가 걸린 경기, 빠대 = 빠른 대전(Quick Play 자동 매칭), 이벤트 = Red Bull Wololo 이벤트 매칭, 일반 = 순위 없는 방.
  const MATCH_KINDS={6:['rank','랭크 1대1 랜덤맵'],26:['rank','랭크 1대1 제국 전쟁'],2:['rank','랭크 1대1 데스매치'],60:['rank','랭크 1대1 데스매치 (방)'],120:['rank','랭크 1대1 로마의 귀환'],18:['quick','빠른 대전 1대1 랜덤맵'],11:['quick','빠른 대전 1대1 데스매치'],122:['event','Red Bull Wololo 이벤트 매칭'],124:['event','Red Bull Wololo 이벤트 매칭'],0:['custom','순위 없는 방']};
  const KIND_LABELS={rank:'랭크',quick:'빠대',event:'이벤트',custom:'일반',other:'기타'};
  function matchKind(m){const k=MATCH_KINDS[m.match_type_id];return k?{key:k[0],title:k[1]}:{key:'other',title:Number.isFinite(m.match_type_id)?`경기 종류 번호 ${m.match_type_id}`:'경기 종류 정보 없음'};}
  function kindBadge(m){const k=matchKind(m);return `<span class="kind-tag kind-${k.key}" title="${esc(k.title)}">${KIND_LABELS[k.key]}</span>`;}
  // The opponent's ranked 1v1 rating, read when the match was stored (not at match time): shown for quick play too.
  function rankedText(m,long) {
    const others=(m.players||[]).filter(p=>!p.is_self);
    if(others.length!==1)return '';
    const r=others[0].ranked_1v1;
    if(!r)return long?'상대 랭크 ELO는 아직 조회 전이에요':'랭크 ELO 조회 전';
    if(!Number.isFinite(r.rating))return long?'상대는 랭크 1대1 기록이 없어요':'랭크 기록 없음';
    const when=Date.parse(r.checked_at);
    return long?`상대 랭크 1대1 ELO ${number(r.rating)} · ${number(r.games)}판${Number.isFinite(when)?` · ${date(when/1000).split(' ').slice(0,2).join(' ')} 조회`:''}`:`랭크 ELO ${number(r.rating)}`;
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
      list.innerHTML = `<div class="empty"><h3>${filter==='all'&&kindFilter==='all'?'경기 기록 없음':'해당 경기 없음'}</h3>${kindFilter!=='all'?`<p class="compact-note">저장된 경기 중 '${KIND_LABELS[kindFilter]}' 경기가 없어요.</p>`:''}</div>`;
    } else {
      const labels={complete:'분석 완료',unavailable:'리플을 받지 못했어요',parser_error:'분석하지 못했어요',pending:'분석 대기'};
      list.innerHTML=matches.slice(0,visible).map(m=>{
        const opponent=(m.players||[]).filter(p=>!p.is_self).map(p=>p.name).join(', ');
        const status=Object.hasOwn(labels,m.analysis_status)?m.analysis_status:'pending';
        return `<button class="match" data-match="${Number(m.id)}" aria-label="${esc(m.map)} ${m.result==='win'?'승리':m.result==='loss'?'패배':'결과 미확인'} 경기 복기"><span class="result ${m.result==='loss'?'loss':m.result==='win'?'':'unknown'}">${m.result==='win'?'W':m.result==='loss'?'L':'?'}</span><span class="match-info"><h3>${kindBadge(m)}${esc(m.map)}${window.SSAPOHousing?.badge(m.analysis?.housing)||''}</h3>${matchCivs(m)}<span class="match-opponent">vs ${esc(opponent||'상대 정보 없음')}${rankedText(m)?` <span class="ranked-elo">${rankedText(m)}</span>`:''} · ${esc(date(m.started_at))} <small class="match-id">#${Number(m.id)}</small></span>${verdictLine(m)}</span><span class="match-right"><span class="rating" title="경기 전 → 경기 후">${number(m.rating_before)} → ${number(m.rating_after)}</span><span class="tag ${status}">${labels[status]}</span></span></button>`;
      }).join('');
      list.querySelectorAll('[data-match]').forEach(b=>b.addEventListener('click',()=>openMatch(Number(b.dataset.match))));
    }
    $('#pagination').hidden=matches.length<=visible;
  }
  // APP-31: every list card says, in one line, my Feudal arrival · the biggest recorded difference · how far the
  // engine matched (site/verdict.js); a match without analysis says why instead
  function verdictLine(m){
    const V=window.SSAPOVerdict;if(!V)return '';
    const v=V.of(m);
    return `<span class="match-verdict verdict-${v.tone}"><span>${esc(V.feudal(m))}</span><b>${esc(v.short)}</b><span>${esc(V.engine(m))}</span></span>`;
  }
  // APP-30: the one-line conclusion on top of the 복기 tab, in every match
  function verdictCard(m){
    const v=window.SSAPOVerdict?.of(m);if(!v)return '';
    return `<section class="verdict-card verdict-${v.tone}" data-section="verdict"><span class="verdict-label">${esc(v.label)}</span><strong>${esc(v.text)}</strong><small>명령·도달 기록 기준이에요. 교전·손실은 리플에 없어서 원인을 단정하진 않아요.</small></section>`;
  }
  function openSettings() {
    $('#settings-profile').textContent=`${report.profile?.name||selectedName} · ID ${selectedProfile} · 1v1`;
    $('#settings-profile-link').textContent=selectedProfile===26260702?'AoE2 Insights 프로필':'AoE II Companion 프로필';
    $('#settings-profile-link').href=selectedProfile===26260702?'https://www.aoe2insights.com/user/13810994/':`https://www.aoe2companion.com/players/${selectedProfile}`;
    $('#settings-collection-note').textContent='이 화면의 지금 수집을 누르면 GitHub 화면 이동 없이 수집해요. 무료 서버가 쉬고 있으면 시작까지 약 1분 걸릴 수 있어요.';
    $('#settings-dialog').showModal();
  }
  function reviewSignals(match) {
    const a=match.analysis, other=a?.opponents?.length===1?a.opponents[0]:null;
    if(!other)return [];
    const mine=a.metrics||{}, theirs=other.metrics||{}, signals=[];
    const add=(positive,title,evidence,meaning)=>signals.push({positive,title,evidence,meaning});
    const ages=['봉건','성주','왕정'];
    for(const age of ages){
      const hasArrival=Number.isFinite(mine.age_checkpoints?.[age]?.reached_seconds)&&Number.isFinite(theirs.age_checkpoints?.[age]?.reached_seconds);
      const left=hasArrival?mine.age_checkpoints[age].reached_seconds:mine.age_commands?.[age],right=hasArrival?theirs.age_checkpoints[age].reached_seconds:theirs.age_commands?.[age];
      if(!Number.isFinite(left)||!Number.isFinite(right)||Math.abs(right-left)<10)continue;
      const lead=right-left;
      add(lead>0,`${age} ${hasArrival?'도달':'전환 명령'} ${Math.round(Math.abs(lead))}초 ${lead>0?'앞섬':'늦음'}`,
        `나 ${fmtTime(left)} · 상대 ${fmtTime(right)}`,
        hasArrival?(lead>0?'시스템 알림에서 시대 도달이 빨랐음. 그 뒤 병력 생산·기술 활용·실제 교전을 확인.':'상대가 새 시대에 먼저 도달. 그 시간 동안의 병력 생산·업그레이드·교전을 확인.'):(lead>0?'상대보다 전환을 먼저 지시. 시대가 바뀐 시각과 병력 투입도 빨랐는지 확인.':'상대가 전환을 먼저 지시. 앞선 시점을 상대가 활용했는지 확인.'));
    }
    const compareArrivals=['봉건','성주'].every(age=>[mine,theirs].every(p=>Number.isFinite(p.age_checkpoints?.[age]?.reached_seconds)));
    const comparisonTime=(p,age)=>compareArrivals?p.age_checkpoints[age].reached_seconds:p.age_commands?.[age];
    const f1=comparisonTime(mine,'봉건'),f2=comparisonTime(theirs,'봉건');
    const c1=comparisonTime(mine,'성주'),c2=comparisonTime(theirs,'성주');
    if([f1,f2,c1,c2].every(Number.isFinite)&&f1>f2+10&&c1<c2){
      add(true,`봉건 ${compareArrivals?'도달':'전환 명령'} 열세를 성주에서 역전`,
        `봉건 ${Math.round(f1-f2)}초 뒤 → 성주 ${Math.round(c2-c1)}초 앞`,
        `${compareArrivals?'시대 도달 알림':'전환 명령'} 기준. 상대의 병력·경제 투자 차이와 함께 복기.`);
    }
    const combatTechs={'Scale Barding Armor':'기병 방어 1단계','Chain Barding Armor':'기병 방어 2단계','Plate Barding Armor':'기병 방어 3단계','Scale Mail Armor':'보병 방어 1단계','Chain Mail Armor':'보병 방어 2단계','Plate Mail Armor':'보병 방어 3단계','Padded Archer Armor':'궁사 방어 1단계','Leather Archer Armor':'궁사 방어 2단계','Ring Archer Armor':'궁사 방어 3단계','Fletching':'원거리 공격 1단계','Bodkin Arrow':'원거리 공격 2단계','Bracer':'원거리 공격 3단계','Forging':'근접 공격 1단계','Iron Casting':'근접 공격 2단계','Blast Furnace':'근접 공격 3단계','Bloodlines':'혈통','Ballistics':'탄도학'};
    const upgrades=[];
    for(const [tech,label] of Object.entries(combatTechs)){
      const left=mine.first_research_commands?.[tech],right=theirs.first_research_commands?.[tech];
      if(!Number.isFinite(left)||!Number.isFinite(right)||Math.abs(right-left)<30)continue;
      upgrades.push({label,left,right,gap:right-left});
    }
    upgrades.sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap));
    for(const u of upgrades.slice(0,2))add(u.gap>0,`${u.label} 명령 ${Math.round(Math.abs(u.gap))}초 ${u.gap>0?'앞섬':'늦음'}`,
      `나 ${fmtTime(u.left)} · 상대 ${fmtTime(u.right)}`,
      u.gap>0?'상대의 동일 업그레이드 지시가 늦었음. 연구 완료 전후 실제 교전이 있었는지 확인.':'상대가 동일 업그레이드를 먼저 지시. 그 차이가 있던 구간의 교전 확인.');
    return signals;
  }
  function findingCard(f,opponent=false) {
    const evidence=opponent?f.evidence.replace(/나 (?=\d)/g,'__PLAYER__ ').replace(/상대 (?=\d)/g,'나 ').replace(/__PLAYER__ /g,'상대 '):f.evidence;
    return `<article class="signal-card ${f.kind==='review'?'negative':f.kind==='advantage'?'positive':'investment'}"><span class="finding-stage">${esc(f.stage)} · ${f.kind==='review'?'먼저 볼 점':f.kind==='advantage'?'앞선 부분':'생산 차이'}</span><h4>${esc(f.title)}</h4><p>${esc(evidence)}</p><details><summary>${opponent?'상대 복기 팁':'복기 팁'}</summary><p>${esc(f.action)}</p></details></article>`;
  }
  // One card per comparison, told once from my side (review revision 3): the same cards in the same order in every
  // match; a card with nothing to compare says why instead of disappearing.
  function comparisonCard(c) {
    const tone={ahead:['positive','내가 앞섬'],behind:['negative','상대가 앞섬'],even:['investment','비슷함'],split:['investment','서로 다른 선택'],none:['investment none','비교 없음']}[c.verdict]||['investment',''];
    // One row per comparison: what it is, my number and theirs side by side, the verdict as a chip; under it one
    // sentence saying what the difference means. The numbers behind it and the tip are folded away.
    const lead=c.verdict==='ahead'?0:c.verdict==='behind'?1:-1;
    const value=(text,who,i)=>`<span class="cmp-value${lead===i?' lead':''}"><small>${who}</small>${esc(text)}</span>`;
    const values=c.mine!=null&&c.theirs!=null?`<div class="cmp-values">${value(c.mine,'나',0)}${value(c.theirs,'상대',1)}</div>`:'<div class="cmp-values"></div>';
    const more=c.evidence||c.rows?.length||c.action;
    // APP-29: cards saved before 12-05 call the ranged attack line 궁사 공격; the line names are the same everywhere
    const rowText=r=>c.key==='upgrades'?String(r).replace(/궁사 공격/g,'원거리 공격'):r;
    return `<article class="comparison-card cmp-row ${tone[0]}" data-comparison="${esc(c.key)}"><div class="cmp-head"><h4>${esc(c.title)}</h4>${values}<span class="cmp-chip" title="${tone[1]}">${esc(c.headline)}</span></div>${c.insight?`<p class="cmp-insight">${esc(c.insight)}</p>`:''}${more?`<details><summary>근거와 복기 팁</summary>${c.evidence?`<p>${esc(c.evidence)}</p>`:''}${c.rows?.length?`<ul class="comparison-rows">${c.rows.map(r=>`<li${c.key==='upgrades'&&(r==='전투'||r==='경제')?' class="cmp-subhead"':''}>${esc(rowText(r))}</li>`).join('')}</ul>`:''}${c.action?`<p class="cmp-tip">${esc(c.action)}</p>`:''}</details>`:''}</article>`;
  }
  function comparisonCards(items) {
    return items.length?items.map(comparisonCard).join(''):'<p class="compact-note">이 시대에 해당하는 비교 카드가 없어요. 전체를 누르면 모두 보여요.</p>';
  }
  function findingSide(title,items,empty='이 시대에 비교할 기록이 충분하지 않아요.') {
    const render=f=>findingCard(f,title==='상대');
    return `<section class="signal-group"><h3>${esc(title)}<span>${items.length}</span></h3>${items.length?items.slice(0,2).map(render).join(''):`<p class="compact-note">${esc(empty)}</p>`}${items.length>2?`<details class="more-signals"><summary>${items.length-2}개 더 보기</summary>${items.slice(2).map(render).join('')}</details>`:''}</section>`;
  }
  function renderOpenings(match,none) {
    const a=match.analysis||{};
    return `<section class="opening-pair" data-section="openings" aria-label="첫 유닛과 오프닝">${[['나',a.metrics,a.review?.own],['상대',a.opponents?.[0]?.metrics,a.review?.opponent]].map(([title,metrics,summary])=>{
      const opening=metrics?window.SSAPOOpening?.classify(metrics,a.duration_game_seconds):null;
      const first=summary?.first_military_unit,at=summary?.first_military_seconds;
      const firstWhy=none?'—':!a.review?'예전 분석이라 없음':'군사 생산 명령 없음';
      return `<div class="opening-player"><h3>${title}</h3><p><span>첫 유닛</span>${first?`<b>${esc(label(first))}</b><time>${fmtTime(at)}</time>`:`<b class="opening-none">${esc(firstWhy)}</b>`}</p><p><span>오프닝</span>${opening?.opening_label?`<strong>${esc(opening.opening_label)}</strong>`:`<b class="opening-none">${none?'—':'정하지 못했어요'}</b>`}</p></div>`;
    }).join('')}</section>`;
  }
  // an analysis before the review cards (or none): the old signals go into my column so the layout stays
  function legacyReview(match){
    const stageOf=title=>['암흑','봉건','성주','왕정'].find(age=>title.startsWith(age))||'전체';
    const own=match.analysis?reviewSignals(match).map(s=>({kind:s.positive?'advantage':'review',stage:stageOf(s.title),title:s.title,evidence:s.evidence,action:s.meaning})):[];
    return {own_findings:own,opponent_findings:[],legacy:true};
  }
  function renderEvidenceReview(match,none) {
    const a=match.analysis,review=a?.review||legacyReview(match);
    const stages=['전체','암흑','봉건','성주','왕정'];
    const feudal=['봉건'].every(age=>[a?.metrics,a?.opponents?.[0]?.metrics].every(p=>Number.isFinite(p?.age_checkpoints?.[age]?.reached_seconds)));
    const practiceWhy=none||(!a.review?`예전 분석(개정 ${revOf(a)||'?'})이라 근거 카드·연습 목표가 없어요. 다시 분석되면 나와요.`:feudal?'봉건 도달이 상대보다 20초 넘게 늦지 않아 이번엔 연습 목표가 없어요.':'봉건 도달 기록이 양쪽에 다 있어야 연습 목표를 정해요.');
    const practice=review.practice?`<details class="practice-card" data-section="practice"><summary><strong>${esc(review.practice.title)}</strong><span>이번 ${fmtTime(review.practice.current_seconds)} → 목표 ${fmtTime(review.practice.target_seconds)}</span></summary><p>${esc(review.practice.evidence)}</p><p>${esc(review.practice.action)}</p></details>`
      :`<section class="practice-none" data-section="practice"><strong>연습 목표</strong><span>${esc(practiceWhy)}</span></section>`;
    const emptyOwn=none||'이 시대에 비교할 기록이 충분하지 않아요.',emptyTheirs=none||(review.legacy?'예전 분석이라 상대 쪽 근거 카드가 없어요.':'이 시대에 비교할 기록이 충분하지 않아요.');
    return `${practice}${renderOpenings(match,none)}<div class="findings" data-section="findings"><div class="panel-toolbar"><div class="segments stage-segments" role="group" aria-label="복기할 시대">${stages.map((s,i)=>`<button data-review-stage="${s}" aria-pressed="${i===0}">${s}</button>`).join('')}</div><button class="subtle" data-open-panel="numbers">수치 비교 →</button></div>${review.comparisons?`<div id="comparison-findings" class="comparison-cards">${comparisonCards(review.comparisons)}</div>`:`<div class="signal-columns"><div id="own-findings">${findingSide('나',review.own_findings,emptyOwn)}</div><div id="opponent-findings">${findingSide('상대',review.opponent_findings,emptyTheirs)}</div></div>`}</div>`;
  }
  function renderFieldTimeline(field,duration) {
    const {end,lanes}=window.SSAPOFieldControl.timeline(field,duration);
    if(!end)return '';
    const names={home:'내 진영',middle:'중앙',away:'상대 진영'};
    return `<details class="field-windows flow-overview" data-section="field-activity" open><summary>진영별 활동 </summary><div class="field-time-chart"><div class="field-time-labels" aria-hidden="true">${lanes.map(l=>`<span>${names[l.zone]}</span>`).join('')}</div><div id="field-time-plot" class="field-time-plot" data-duration="${end}" style="--field-cursor:0%"><div class="field-time-lanes" aria-hidden="true">${lanes.map(l=>`<div class="field-lane-track" data-field-track="${l.zone}" title="지도 재생 시간을 이곳으로 이동">${l.marks.map(m=>`<span class="field-time-mark field-${l.zone}" style="left:${m.left}%;width:${m.width}%"></span>`).join('')}</div>`).join('')}</div><span class="field-time-cursor" aria-hidden="true"></span><div class="field-time-axis" aria-hidden="true">${[0,.25,.5,.75,1].map(t=>`<span style="left:${t*100}%">${fmtTime(end*t)}</span>`).join('')}</div></div></div><p id="field-time-hint" class="field-time-hint">색 막대를 누르거나 위의 시간 바를 움직이면 아래 지도의 시간이 바뀌어요.</p></details>`;
  }
  function renderFieldControl(field) {
    if(!field)return '';
    const zones=[['home','내 진영'],['middle','중앙'],['away','상대 진영']];
    const names=Object.fromEntries(zones);
    const largest=zones.filter(([id])=>field.seconds[id]===Math.max(...Object.values(field.seconds))).map(([id])=>id);
    const lead=!field.total?'양쪽 지시가 가까이 겹친 구간을 찾지 못했어요.':!field.enough?'겹친 구간이 짧아서 비율은 아직 표시하지 않아요.':largest.length===1?`${names[largest[0]]}에서 양쪽 지시가 가장 자주 맞물렸어요.`:'여러 지역에서 비슷한 비중으로 맞물렸어요.';
    return `<section class="field-control" aria-labelledby="field-title"><div class="field-heading"><h3 id="field-title">전장 위치</h3></div><p class="field-lead">${lead}</p>${field.total?`<p class="field-caption">가까이 겹친 지시 구간 ${fmtTime(Math.round(field.total))} · ${field.bins}개 시간 구간${field.enough?' 안의 비율':''}</p>${field.enough?`<div class="field-bar" role="img" aria-label="${zones.map(([id,name])=>name+' '+field.percentages[id]+'%').join(', ')}">${zones.map(([id])=>`<span class="field-${id}" style="flex:${field.percentages[id]}"></span>`).join('')}</div>`:''}<div class="field-stats">${zones.map(([id,name])=>`<div><span>${name}</span>${field.enough?`<strong>${field.percentages[id]}<small>%</small></strong>`:''}<time>${fmtTime(Math.round(field.seconds[id]))}</time></div>`).join('')}</div>`:''}</section>`;
  }
  function renderNumbersPanel(review,mine,theirs,other,reason) {
    // APP-20: the same six segments in every match; without the review numbers each says why
    const panels=[['core','시대·조작'],['requests','합계'],['checkpoints','5분별'],['phases','시대별'],['market','시장'],['benchmark','내 기록']];
    const segments=`<div class="segments numbers-segments" role="group" aria-label="수치 비교 종류">${panels.map(([id,name],i)=>`<button data-numbers="${id}" aria-pressed="${i===0}">${name}</button>`).join('')}</div>`;
    if(!review)return `<div data-section="numbers">${segments}${panels.map(([id],i)=>`<section data-number-panel="${id}"${i?' hidden':''}>${why(reason)}</section>`).join('')}</div>`;
    const a=review.own,b=review.opponent;
    const at15=s=>s.checkpoints.find(p=>p.seconds===900)?.villager_requests;
    const longest=s=>s.villager_command_gaps.length?Math.max(...s.villager_command_gaps.map(g=>g.seconds)):null;
    const core=[
      ['eAPM',number(mine.eapm),number(theirs.eapm)],
      (()=>{const [o,p,n]=typeof eapmMedians==='function'?eapmMedians():[null,null,0];return n>=3?[`eAPM 중앙값 · 분석 ${n}경기`,number(Math.round(o)),`상대들 ${number(Math.round(p))}`]:[`eAPM 중앙값 · 분석 ${n}경기`,'3경기부터','—'];})(),
      ...ageList.map(age=>[`${age} 도달`,fmtTime(checkpoint(mine,age).reached_seconds),fmtTime(checkpoint(theirs,age).reached_seconds)]),
    ];
    const requests=[
      ['첫 병력 생산 요청',fmtTime(a.first_military_seconds),fmtTime(b.first_military_seconds)],
      ['봉건 후 첫 병력 요청까지',Number.isFinite(a.after_feudal_first_military_seconds)?`${Math.round(a.after_feudal_first_military_seconds)}초`:'—',Number.isFinite(b.after_feudal_first_military_seconds)?`${Math.round(b.after_feudal_first_military_seconds)}초`:'—'],
      ['15분까지 주민 생산 요청',number(at15(a)),number(at15(b))],
      ['주민 생산 요청 · 전체',number(a.villager_requests),number(b.villager_requests)],
      ['병력 생산 요청 · 전체',number(a.military_requests),number(b.military_requests)],
      ['생산을 요청한 병종',number(a.military_types),number(b.military_types)],
      ['연구 요청 종류 · 시대업 포함',number(a.research_kinds),number(b.research_kinds)],
      ['추가 TC 건설 요청',`${number(a.additional_tc_build_commands)}회`,`${number(b.additional_tc_build_commands)}회`],
      ['주민 생산 요청의 최대 간격',fmtTime(longest(a)),fmtTime(longest(b))]
    ];
    const points=[...new Set([...a.checkpoints,...b.checkpoints].map(p=>p.seconds))].sort((x,y)=>x-y);
    const point=(s,t)=>{const p=s.checkpoints.find(p=>p.seconds===t);return p?`주민 요청 ${number(p.villager_requests)} · 군사 요청 ${number(p.military_requests)}`:'—';};
    const phase=s=>`${fmtTime(s.start)}–${fmtTime(s.end)} · 주민 요청 ${number(s.villager_requests)} / 군사 요청 ${number(s.military_requests)} / 연구 요청 ${number(s.research_kinds)}종 / 건설 요청 ${number(s.building_commands)}회`;
    const phases=[...new Set([...a.phases,...b.phases].map(p=>p.stage))];
    let html=`<div data-section="numbers">${segments}<section data-number-panel="core">${compareTable(core,other)}</section><section data-number-panel="requests" hidden>${compareTable(requests,other)}</section><section data-number-panel="checkpoints" hidden>${points.length?'':why('5분 단위 기록이 없어요.')}${compareTable(points.map(t=>[`${Math.round(t/60)}분 누적`,point(a,t),point(b,t)]),other)}</section><section data-number-panel="phases" hidden>${phases.length?'':why('시대별 구간 기록이 없어요.')}${compareTable(phases.map(stage=>{const l=a.phases.find(p=>p.stage===stage),r=b.phases.find(p=>p.stage===stage);return [stage,l?phase(l):'—',r?phase(r):'—'];}),other)}</section>`;
    if(!mine.market&&!theirs.market)html+=`<section data-number-panel="market" hidden>${why('이 분석에는 시장 기록이 없어요. 다시 분석되면 나와요.')}</section>`;
    else{
      const total=(m,kind,resource)=>m.market?number(m.market.events.filter(e=>e.kind===kind&&e.label===resource).reduce((n,e)=>n+e.amount,0)):'—';
      const rows=['식량','목재','돌'].flatMap(resource=>['BUY','SELL'].map(kind=>[`${resource} ${kind==='BUY'?'구매':'판매'} 요청`,total(mine,kind,resource),total(theirs,kind,resource)]));
      const before=(m,age)=>{const p=checkpoint(m,age);if(!m.market||!Number.isFinite(p.command_seconds))return '—';const ev=p.market_previous_120s||[];return `${fmtTime(Math.max(0,p.command_seconds-120))}–${fmtTime(p.command_seconds)}\n`+(ev.length?ev.map(e=>`${fmtTime(e.seconds)} ${esc(e.label)} ${number(e.amount)} ${e.kind==='BUY'?'구매':'판매'}`).join('\n'):'거래 요청 없음');};
      html+=`<section data-number-panel="market" hidden>${compareTable(rows,other)}<h3>시대업 누르기 전 2분</h3>${compareTable(ageList.filter(age=>Number.isFinite(checkpoint(mine,age).command_seconds)||Number.isFinite(checkpoint(theirs,age).command_seconds)).map(age=>[age,before(mine,age),before(theirs,age)]),other)}</section>`;
    }
    if(!review.personal_benchmarks.length)html+=`<section data-number-panel="benchmark" hidden>${why('같은 맵·내 문명·첫 병종으로 한 이전 경기가 항목마다 3경기 이상 있어야 비교해요.')}</section>`;
    else{
      html+=`<section data-number-panel="benchmark" hidden><p class="compact-note">같은 맵·문명·첫 병종으로 했던 내 경기와 비교해요. 최근 10경기 안에서 비교 가능한 기록만 모았어요.</p><table class="timeline comparison"><thead><tr><th>항목</th><th>이번 경기</th><th>내 과거 중앙값</th></tr></thead><tbody>${review.personal_benchmarks.map(p=>`<tr><th scope="row">${esc(p.label)}</th><td>${fmtTime(p.current_seconds)}<small class="cell-meta">${Math.round(Math.abs(p.delta_seconds))}초 ${p.delta_seconds<0?'빠름':p.delta_seconds>0?'늦음':'차이'}</small></td><td>${fmtTime(p.median_seconds)}<small class="cell-meta">${p.samples}경기</small></td></tr>`).join('')}</tbody></table></section>`;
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
      const text=none?'기록 없음':a&&b?d.text:!a&&!b?'둘 다 안 감':!a?'나는 안 감':'상대는 안 감';
      return `<button class="highlight ${!a||!b||d.delta===0?'':d.delta<0?'ahead':'behind'}" data-open-panel="ages" data-open-age="${age}"><span>${age} ${d.reached?'도달':'클릭'}</span><strong>${esc(text)}</strong><small>나 ${fmtTime(d.a)} · 상대 ${fmtTime(d.b)}</small></button>`;
    }).join('')}</div>`;
  }
  // the whole analysis window body: header, five tabs and every section — the same list for every match (APP-20)
  function workspaceHtml(m) {
    const a=m.analysis,other=a?.opponents?.length===1?a.opponents[0]:null,mine=a?.metrics||{},theirs=other?.metrics||{};
    const none=a?'':noAnalysis(m);
    const result=m.result==='win'?'승리':m.result==='loss'?'패배':'결과 미확인';
    const opponent=other?.name||(m.players||[]).filter(p=>!p.is_self).map(p=>p.name).join(', ')||'상대 정보 없음';
    const header=`<header class="review-header"><div class="review-heading-row"><span class="outcome ${m.result==='loss'?'loss':''}">${result}</span><h2 id="review-title">${esc(m.map)}</h2></div>${matchCivs(m)}<p class="review-opponent">vs ${esc(opponent)}${rankedText(m,true)?` <span class="ranked-elo">${rankedText(m,true)}</span>`:''}</p><div class="review-meta"><span>${esc(date(m.started_at))} · ${fmtTime(a?.duration_game_seconds)}</span><span class="review-rating">${number(m.rating_before)} → ${number(m.rating_after)}</span></div></header>`;
    const links=`<footer class="review-footer"><a href="https://aoe.ms/replay/?gameId=${Number(m.id)}&amp;profileId=${Number(report.profile?.id||selectedProfile)}" target="_blank" rel="noopener noreferrer">리플 다운로드 ↗</a><a href="replay/?gameId=${Number(m.id)}&amp;profileId=${Number(report.profile?.id||selectedProfile)}" target="_blank" rel="noopener">엔진 재생 (PC)</a><a href="https://www.aoe2insights.com/match/${Number(m.id)}/" target="_blank" rel="noopener noreferrer">AoE2 Insights ↗</a><a href="https://aoe2.gg/matches/${Number(m.id)}?tab=insights" target="_blank" rel="noopener noreferrer">AoE2.GG ↗</a></footer>`;
    const ranked=a?window.SSAPORankedBenchmarks?.compare(m,selectedProfile,rankedData,window.SSAPOStateCurve):null;
    const R=window.SSAPORankedBenchmarks,H=window.SSAPOHousing;
    const housingWhy=none||(revOf(a)<11?`예전 분석(개정 ${revOf(a)||'?'})이라 추정하지 않았어요.`:'이 경기는 추정하지 못했어요(재개한 경기 등).');
    const curve=a&&window.SSAPOStateCurve?.valid(a.state_curve)?window.SSAPOStateCurve.render(a.state_curve,mine,theirs):'';
    const income=a&&window.SSAPOEngineIncome?.valid(a.engine_income)?window.SSAPOEngineIncome.render(a.engine_income,[a.metrics?.full_timeline,a.opponents?.[0]?.metrics?.full_timeline]):'';
    const matchup=window.SSAPOCivMatchup?.mount(a?.civilization||m.civilization,other?.civilization||(m.players||[]).find(p=>!p.is_self)?.civilization,a?{duration:a.duration_game_seconds,mine:a.metrics,theirs:other?.metrics,result:m.result}:null)||'';
    const tabs=[['summary','복기'],['numbers','수치'],['ages','시대업'],['production','생산·연구'],['timeline','경기 흐름']];
    return header+`<nav class="review-tabs" role="tablist" aria-label="경기 분석 항목">${tabs.map(([id,title],i)=>`<button role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${i===0}" tabindex="${i===0?0:-1}" data-panel="${id}">${title}</button>`).join('')}</nav><div class="review-body">`
      +`<section id="panel-summary" role="tabpanel" aria-labelledby="tab-summary" tabindex="0">${verdictCard(m)}${H?.section(a?.housing,housingWhy)||''}${ageGaps(mine,theirs,none)}${R?.render(ranked,true,none)||''}${renderReview(m,none)}${matchup}${renderBasics(mine,theirs,other)}</section>`
      +`<section id="panel-numbers" role="tabpanel" aria-labelledby="tab-numbers" tabindex="0" hidden>${R?.render(ranked,false,none)||''}${curve||emptySection('state-curve','state-curve','자원 흐름',none||curveWhy(a))}${income||window.SSAPOEngineIncome?.renderEmpty(none||incomeWhy(a))||''}${renderNumbersPanel(a?.review,mine,theirs,other,none||`예전 분석(개정 ${revOf(a)||'?'})이라 수치 비교가 없어요. 다시 분석되면 나와요.`)}</section>`
      +`<section id="panel-ages" role="tabpanel" aria-labelledby="tab-ages" tabindex="0" hidden>${renderAgePanel(mine,theirs,other,ranked,a?.housing,none,a)}</section>`
      +`<section id="panel-production" role="tabpanel" aria-labelledby="tab-production" tabindex="0" hidden>${renderProductionPanel()}</section>`
      +`<section id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline" tabindex="0" hidden>${renderTimelinePanel(a||{},none)}</section></div>`+links;
  }
  function openMatch(id) {
    const m=(report.matches||[]).find(m=>m.id===id);if(!m)return;
    const a=m.analysis,other=a?.opponents?.length===1?a.opponents[0]:null,mine=a?.metrics||{},theirs=other?.metrics||{};
    const context=(report.matches||[]).filter(row=>filter==='all'||row.result===filter),index=context.findIndex(row=>row.id===id);
    const newer=$('#match-newer'),older=$('#match-older');
    newer.disabled=index<=0;older.disabled=index<0||index>=context.length-1;
    newer.onclick=()=>{if(index>0)openMatch(context[index-1].id);};
    older.onclick=()=>{if(index>=0&&index<context.length-1)openMatch(context[index+1].id);};
    $('#match-subtitle').textContent=`경기 ${index>=0?index+1:''} / ${context.length} · #${m.id}`;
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
      report={...(kept||report),sync_error:'결과 파일을 읽지 못했어요. 잠시 후 다시 확인해 주세요.'};render();console.warn('Report loading failed:',error.message);return false;
    } finally {if(id===selectedProfile)$('#refresh').disabled=false;}
  }
  async function selectProfile(id,name,writeUrl=true){
    id=window.SSAPOPlayers.profileId(id);if(!id)return;
    collectionWatch.stop();directCollection.stop();collectionRequestSerial++;collectBusy=false;hideCollection();
    $('#match-dialog').close();document.body.classList.remove('review-open');
    selectedProfile=id;selectedName=name||knownName(id);
    report={profile:{id,name:selectedName},matches:[]};filter='all';visible=12;syncFilter();
    if(writeUrl){const u=new URL(location.href);if(id===26260702)u.searchParams.delete('profile');else u.searchParams.set('profile',String(id));history.pushState({},'',u);}
    $('#profile-view-note').textContent=id===26260702?'':'비교표의 ‘나’는 선택한 유저예요.';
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
    if(selectedName===`프로필 ${selectedProfile}`&&knownName(selectedProfile)!==selectedName){selectedName=knownName(selectedProfile);render();}
  }).catch(()=>{});
  window.addEventListener('popstate',()=>selectProfile(window.SSAPOPlayers.profileId(new URL(location.href).searchParams.get('profile'))||26260702,null,false));
  $('#player-search-form').addEventListener('submit',async e=>{
    e.preventDefault();const seq=++searchSequence,q=$('#player-query').value.trim();if(!q)return;
    $('#player-search-submit').disabled=true;$('#player-search-status').textContent='유저를 찾고 있어요…';
    try{
      if(!catalog){const r=await fetch('data/players.json');if(!r.ok)throw Error('Index unavailable');const data=await r.json();if(!Array.isArray(data.players))throw Error('Invalid index');catalog=data;}
      if(seq!==searchSequence)return;
      const found=window.SSAPOPlayers.search(catalog.players,q),numeric=window.SSAPOPlayers.profileId(q);
      if(numeric&&!found.length)found.push({id:numeric,name:`프로필 ${numeric}`});
      $('#player-results').innerHTML=found.map(p=>`<button class="player-result" data-result-id="${p.id}"><strong>${esc(p.name)}</strong><span>ID ${p.id}${Number.isFinite(p.rating)?' · '+number(p.rating)+'점':''}${Number.isFinite(p.rank)?' · '+number(p.rank)+'위':''}</span></button>`).join('');
      $('#player-results').querySelectorAll('[data-result-id]').forEach(b=>b.addEventListener('click',()=>{const p=found.find(p=>p.id===Number(b.dataset.resultId));selectProfile(p.id,p.name);}));
      $('#player-search-status').textContent=found.length?`${found.length}명 표시 · RM 1v1 랭킹 명단 ${date(catalog.updated_at)} 갱신${catalog.complete?'':' · 일부 명단만 수집됨'}`:'일치하는 유저가 없어요. 비랭크·미등록 계정은 게임 서버 프로필 ID로 찾아주세요.';
    }catch(error){
      if(seq!==searchSequence)return;
      const id=window.SSAPOPlayers.profileId(q)||(featured.find(f=>[f.name,f.nickname].some(n=>n&&n.toLowerCase()===q.toLowerCase()))||{}).id||(['hera','헤라'].includes(q.toLowerCase())?199325:null);
      if(id){await selectProfile(id,null);$('#player-search-status').textContent='이름 명단을 불러오지 못해 프로필 ID로 이동했어요.';}
      else $('#player-search-status').textContent='검색 명단을 불러오지 못했어요. 위 바로가기나 숫자 프로필 ID를 이용해 주세요.';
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
      const response=await fetch('collection-service.json',{cache:'no-store'});if(!response.ok)throw Error('수집 서버 설정을 읽지 못했어요.');
      const config=await response.json();
      if(serial!==collectionRequestSerial||requestedProfile!==selectedProfile)return;
      if(!config.endpoint)throw Error('수집 서버 연결을 준비하고 있어요. 연결이 끝나면 이 버튼으로 바로 수집할 수 있어요.');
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
      const messages={
        waiting:['GitHub에서 실행해 주세요','Run workflow를 열고 실행해 주세요. profile_id에 현재 프로필 ID를 입력하고 실행해 주세요. 돌아오면 새 결과를 확인해요.'],
        retrying:['결과를 다시 확인하고 있어요','아직 상태를 불러오지 못했어요. 잠시 후 다시 확인해요.'],
        updated:['새 기록을 불러왔어요','최근 수집 결과로 바뀌었어요. 새 경기가 없으면 목록은 그대로예요.'],
        failed:['수집을 마치지 못했어요',detail||'기존 기록은 그대로 있어요. GitHub에서 실행 결과를 확인해 주세요.'],
        timeout:['아직 새 결과가 없어요','자동 확인을 멈췄어요. GitHub에서 수집이 실행됐는지 확인해 주세요.']
      };
      const [title,hint]=messages[state];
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
    const b=e.currentTarget.querySelector('[data-map-expand]');if(b){b.setAttribute('aria-pressed','false');b.textContent='크게 보기';}
  });
  $('#open-settings').addEventListener('click',openSettings);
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
