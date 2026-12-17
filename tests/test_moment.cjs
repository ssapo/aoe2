// APP-37: the moment review — what could be done at a chosen time, from what the recording holds up to then.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const M=require('../site/moment.js'),I=require('../site/i18n.js');
const {unpack}=require('../site/report-store.js');
const report=unpack(JSON.parse(fs.readFileSync(path.join(__dirname,'../site/data/report.json'),'utf8')));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');

// a small made-up match: I reach Imperial at 1400, the opponent at 2300
const tl=rows=>rows.map(([seconds,kind,label,amount,x,y])=>({seconds,kind,label,...(amount!=null?{amount}:{}),...(x!=null?{x,y}:{})}));
function sample(){
  return {duration_game_seconds:2400,
    state_curve:{points:[[100,300,300],[1790.5,700,2000],[1805.2,1110,3396],[1830,400,3000]]},
    metrics:{age_checkpoints:{'봉건':{reached_seconds:600},'성주':{reached_seconds:900},'왕정':{command_seconds:1210,reached_seconds:1400}},
      full_timeline:tl([[897,'SELL','돌',100],[898,'SELL','돌',100],[1500,'QUEUE','Bombard Cannon',1],[1700,'QUEUE','Hand Cannoneer',6],[1780,'QUEUE','Hand Cannoneer',3],
        [1900,'SELL','목재',100],[1905,'QUEUE','Bombard Cannon',3],[1950,'QUEUE','Hand Cannoneer',9]])},
    opponents:[{metrics:{age_checkpoints:{'봉건':{reached_seconds:650},'성주':{reached_seconds:1100},'왕정':{reached_seconds:2300}},
      full_timeline:tl([[1200,'BUILD','Town Center',null,100,25],[1260,'BUILD','Castle',null,56,49],[1750,'QUEUE','Knight',4],[1790,'BUILD','Farm',null,90,30],[1900,'QUEUE','Knight',6]])}}],
    map_view:{initial_buildings:[{x:35,y:98,label:'Town Center',side:'mine'},{x:100,y:30,label:'Town Center',side:'theirs'},{x:80,y:40,label:'Stone Wall',side:'theirs'},{x:81,y:40,label:'Gate',side:'theirs'}],
      command_activity:[{x:48,y:64,seconds:1781,side:'mine',kind:'MOVE',selected_count:18,group:1},{x:50,y:52,seconds:1804,side:'mine',kind:'ORDER',selected_count:2,group:2},
        {x:46,y:62,seconds:1837,side:'mine',kind:'ORDER',selected_count:10,group:3},{x:56,y:49,seconds:1860,side:'mine',kind:'ORDER',selected_count:2,group:2}]}};
}


test('age, initiative and verified income are compared without the final result',()=>{
  const a=sample();
  const first=M.advantageAt(a,1805);
  assert.equal(first.side,'mine');
  assert.match(first.title,/시대 우위/);
  a.state_curve.points[1][2]=90000;
  a.opponents[0].metrics.full_timeline.push({seconds:1750,kind:'QUEUE',label:'Knight',amount:200});
  assert.deepEqual(M.advantageAt(a,1805),first);
  a.engine_income={verified_until_seconds:1805,points:[
    [1620,200,100,200,0,100,100,100,100],
    [1800,600,200,300,0,1000,200,200,200],
    [1810,9000,200,300,0,1000,200,200,200],
  ]};
  const mixed=M.advantageAt(a,1805);
  assert.equal(mixed.side,'mixed');
  assert.match(mixed.reason,/600.*1,200/);
  a.engine_income.verified_until_seconds=1804;
  assert.deepEqual(M.advantageAt(a,1805),first);
  a.metrics.recording_restored=true;
  assert.equal(M.advantageAt(a,1805).side,'unknown');
});

test('a lead is interpreted through expansion, research and age clicks only as they happen',()=>{
  const a=sample(),them=a.opponents[0].metrics;
  them.full_timeline.push(...tl([[1450,'BUILD','Town Center',null,100,25],
    [1500,'BUILD','Town Center',null,109,48],[1650,'RESEARCH','Elite Skirmisher']]));
  them.age_checkpoints.왕정.command_seconds=1800;
  assert.match(M.advantageAt(a,1499).title,/시대 우위/);
  assert.match(M.advantageAt(a,1500).reason,/건설을 2곳 더/);
  assert.match(M.advantageAt(a,1650).title,/상대는 병력 강화 준비/);
  assert.match(M.advantageAt(a,1800).reason,/상대도 30:00에/);
  assert.match(M.advantageAt(a,2300).title,/따라잡음/);
  [a.metrics,a.opponents[0].metrics]=[a.opponents[0].metrics,a.metrics];
  assert.match(M.advantageAt(a,1500).title,/상대가 왕정/);
  assert.match(M.advantageAt(a,1800).reason,/나도 30:00에/);
});

test('direct orders are compared near the defending base and repeated clicks count once',()=>{
  const a=sample();
  const view=a.map_view;
  view.order_targets_recorded=true;
  for(const b of view.initial_buildings)b.seconds=0;
  a.opponents[0].metrics.age_checkpoints.성주.reached_seconds=900;
  const order=(side,seconds,x,y)=>({kind:'ORDER',side,seconds,x,y});
  view.command_activity=[order('mine',990,100,30),order('mine',991,100,30),
    order('mine',1025,100,30),order('theirs',1026,35,98),order('mine',1100,100,30)];
  assert.equal(M.advantageAt(a,1120).side,'mine');
  assert.match(M.advantageAt(a,1120).reason,/나 3회, 상대 1회/);
  view.command_activity.push(order('theirs',1121,35,98));
  assert.equal(M.advantageAt(a,1120).side,'mine');
  assert.equal(M.advantageAt(a,1122).side,'mixed');
  view.order_targets_recorded=false;
  assert.equal(M.advantageAt(a,1122).side,'unknown');
});

test('a phase includes the exact economic target order, without rounding it down to the previous instant',()=>{
  const a=sample(),view=a.map_view;
  const V=require('../site/verdict.js');
  view.order_targets_recorded=true;
  for(const b of view.initial_buildings)b.seconds=0;
  view.initial_buildings.push({side:'theirs',label:'Gate',seconds:0,x:92,y:33});
  view.command_activity=[[1410,92,33],[1510,92,33],[1590.46,100,30]].map(([seconds,x,y])=>({kind:'ORDER',side:'mine',seconds,x,y}));
  a.duration_game_seconds=1800;
  a.metrics.age_checkpoints.왕정.reached_seconds=1750;
  a.replay_end={resign_seconds:1800,side:'theirs'};
  const last=V.of({result:'win',analysis_status:'complete',analysis:a}).flow.phases.at(-1);
  assert.equal(last.seconds,1590.46);
  assert.doesNotMatch(M.advantageAt(a,1590).title,/경제까지/);
  assert.match(M.advantageAt(a,last.seconds).title,/경제까지/);
});

test('conversions show the first observed count and never borrow later control changes',()=>{
  const a=sample();
  a.battle_evidence={conversion:{side:'mine',first_seconds:1232.26,last_seconds:1284.46,first_count:3,count:4}};
  assert.equal(M.advantageAt(a,1232).side,'unknown');
  assert.match(M.advantageAt(a,1232.26).reason,/3기/);
  assert.match(M.advantageAt(a,1284.45).reason,/3기/);
  assert.match(M.advantageAt(a,1284.46).reason,/4기/);
  a.replay_end={gg_seconds:1270,resign_seconds:1290};
  assert.match(M.advantageAt(a,1290).reason,/3기/);
});

test('territorial pressure needs sustained two-sided activity and changes with the selected time',()=>{
  const a=sample();
  const view=a.map_view;
  view.size=144;
  const pair=(t,x,y)=>['mine','theirs'].map(side=>({kind:'MOVE',side,seconds:t,x,y}));
  view.command_activity=[900,910,920,930,940,950,960,970,980].flatMap(t=>pair(t,35,98));
  const before=M.advantageAt(a,1120);
  assert.equal(before.side,'theirs');
  view.command_activity.push(...Array.from({length:50},()=>pair(1125,100,30)).flat());
  assert.deepEqual(M.advantageAt(a,1120),before);
  assert.equal(M.advantageAt(a,1190).side,'mixed');
  for(const t of [1195,1205,1215,1225,1235])view.command_activity.push(...pair(t,100,30));
  assert.equal(M.advantageAt(a,1250).side,'mine');
});

test('the state holds only what was recorded up to the chosen time',()=>{
  const s=M.at(sample(),1805);
  assert.deepEqual([s.ages[0].age,s.ages[1].age],['왕정','성주']);
  assert.deepEqual(s.resources,{seconds:1805.2,own:1110,opponent:3396});          // 1805.2 s is the 30:05 observation
  assert.deepEqual(s.army[0].groups.map(g=>g.selected_count),[18,2]);
  assert.deepEqual(s.army[0].ordered,[{label:'Hand Cannoneer',amount:9},{label:'Bombard Cannon',amount:1}]);  // the 1905 and 1950 orders are later
  assert.equal(s.siege.ordered,1);
  assert.deepEqual(s.after.map(r=>[Math.round(r.seconds),r.kind]),[[1837,'group'],[1860,'target'],[1900,'tradeSiege'],[2300,'age']]);
  const html=text(M.body(s));
  assert.match(html,/30:05 당시 상황/);
  assert.match(html,/30:05 자원 합계 1,110/);
  assert.match(html,/29:41 18기 선택/);
  assert.match(html,/38:20 상대 왕정 도달/);
  assert.doesNotMatch(html.slice(0,html.indexOf('이후 실제 전개')),/38:20|Hand Cannoneer 18/);   // nothing later above the "afterwards" list
});

test('reaching Imperial without a castle or past siege orders does not recommend a Trebuchet',()=>{
  const analysis=sample();
  const state=M.at(analysis,1420); // Imperial reached, before the first Bombard Cannon order
  assert.equal(state.siege,null);
  assert.match(text(M.body(state)),/공성 유닛 생산 지시가 없어요/);
  assert.doesNotMatch(text(M.body(state)).split('이후 실제 전개')[0],/트레뷰셋|Trebuchet/);
  assert.equal(M.at(analysis,1500).siege.label,'Bombard Cannon');
});

test('a total never says a cost is affordable, and a sale is not a stock of zero',()=>{
  const html=text(M.body(M.at(sample(),1805)));
  assert.match(html,/공세 유지 우선 검토/);
  assert.match(html,/Bombard Cannon 1기 추가에 목재 225 · 금 225\. 30:05 자원 합계 1,110 ≥ 총비용 450\. 종류별 잔고는 기록에 없어요 — 자원별 잔고 확인 필요/);
  assert.match(html,/추가 TC에 목재 275 · 돌 100\./);
  assert.match(html,/14:57 시장에서 돌 200 판매 기록\. 30:05의 돌 잔고는 기록에 없어요\(0이라는 뜻이 아니에요\)/);
  assert.match(html,/정찰로 개방 여부 확인/);
  assert.match(html,/공세를 이어가기 어렵고 자원\(목재 275 · 돌 100\)이 확보될 때/);
  assert.doesNotMatch(html,/승률|%/);
  const short=text(M.body(M.at(sample(),1832)));           // total 400 at 30:30: below both costs
  assert.match(short,/30:30 자원 합계 400, 총비용 450에 못 미쳐요 — 부족/);
  assert.match(short,/30:30 자원 합계 400 ≥ 총비용 375\. 종류별 잔고는 기록에 없어요/);   // above the sum is still not "affordable"
});

test('the judgement follows the time: no ranking without support, and matches with less data still render',()=>{
  const early=M.at(sample(),700);                           // both Feudal, no army commands
  assert.equal(early.priority,null);
  const html=text(M.body(early));
  assert.match(html,/기록만으로는 우선순위를 정할 근거가 부족해요/);
  assert.match(html,/추가 TC는 성주 시대부터 지을 수 있어요/);
  assert.match(html,/이 시대에는 아직 할 수 없어요/);
  const bare=sample();delete bare.state_curve;delete bare.map_view;   // timeline commands only
  const plain=text(M.body(M.at(bare,1805)));
  assert.match(plain,/이 시각까지 자원 관측값이 없어요/);
  assert.match(plain,/유닛 지시 기록이 없는 분석이에요/);
  assert.match(plain,/이 시각의 자원 관측값이 없어 비용을 견줄 수 없어요/);
  assert.match(M.section(null,'분석 없음'),/data-section="moment"[\s\S]*분석 없음/);
  assert.match(M.section({opponents:[{},{}]}),/1대1 경기에서만 보여요/);
  assert.deepEqual(['30:05','1805','30','x'].map(M.parseTime),[1805,1805,1800,null]);
});

test('reference match 525984516 at 30:05, 30:37 and 32:05',()=>{
  const m=report.matches.find(x=>x.id===525984516);
  if(!m?.analysis?.map_view?.command_activity)return;        // the published data may drop the match later
  const a=m.analysis,at=t=>M.at(a,t),html=t=>text(M.body(at(t)));
  const first=html(1805);
  assert.match(first,/왕정 · 도달 23:22/);
  assert.match(first,/30:05 자원 합계 1,110/);
  assert.match(first,/30:00 18기 선택/);
  assert.match(first,/공세 유지 우선 검토/);
  assert.match(first,/30:37 10기 그룹을 선택해 지시/);
  assert.match(first,/2기 그룹이 상대 Castle 건설 지점에 지시/);
  assert.match(first,/시장 거래 직후 Bombard Cannon 생산 지시 3/);
  assert.match(first,/38:28 상대 왕정 도달/);
  assert.equal(at(1805).buildings[1].extraTc,2);
  assert.notEqual(html(1837),first);
  assert.notEqual(html(1925),html(1837));
  assert.equal(at(1925).siege.ordered,5);                    // the 32:02 orders are in by 32:05, not at 30:05
  assert.equal(at(1805).siege.ordered,2);
});

test('both languages, every published 1v1 match, same shape',()=>{
  const sections=html=>[...html.matchAll(/data-moment-option="([^"]+)"/g)].map(x=>x[1]).join(',');
  let n=0;
  for(const m of report.matches){
    const a=m.analysis;if(!a||a.opponents?.length!==1)continue;n++;
    for(const t of [0,M.initial(a),Math.floor(a.duration_game_seconds||0)]){
      I.setLang('ko',false);const ko=M.body(M.at(a,t));
      I.setLang('en',false);const en=M.body(M.at(a,t));
      I.setLang('ko',false);
      assert.equal(sections(ko),'push,flank,boom',`${m.id} ${t}`);
      assert.equal(sections(en),'push,flank,boom');
      assert.doesNotMatch(ko+en,/undefined|NaN|\[object Object\]/,`${m.id} ${t}`);
      assert.doesNotMatch(en,/[가-힣]/,`${m.id} ${t}: Korean left in the English screen`);
    }
  }
  assert.ok(n>20);
});
