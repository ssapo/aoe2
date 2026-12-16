// Verdicts distinguish recorded actions, an observed response, and an unconfirmed cause.
const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('../site/verdict.js');
const q=(seconds,label,amount=1)=>({seconds,kind:'QUEUE',label,amount});
const side=(reach,timeline,villagers)=>({metrics:{age_checkpoints:Object.fromEntries(Object.entries(reach).map(([k,v])=>[k,{reached_seconds:v}])),full_timeline:timeline},checkpoints:villagers});
function match(result,mine,theirs,{dur=1800,v=[null,null],engine}={}){
  const cp=n=>n==null?[]:[{seconds:900,villager_requests:n}];
  return {result,analysis_status:'complete',analysis:{duration_game_seconds:dur,metrics:mine.metrics,opponents:[{metrics:theirs.metrics}],
    review:{own:{checkpoints:cp(v[0])},opponent:{checkpoints:cp(v[1])}},...(engine?{engine_income:{verified_until_seconds:engine}}:{})}};
}
const army=(from,n,label='Knight')=>Array.from({length:n},(_,i)=>q(from+i*5,label));

test('recorded battle evidence produces a localized verdict with the supporting observations',()=>{
  const m=match('win',side({성주:802.98},[]),side({성주:640.86},[]),{dur:1303.15});
  m.analysis.battle_evidence={
    conversion:{side:'mine',first_seconds:1232.26,last_seconds:1284.46,first_count:3,count:4,workshop_seconds:1011.26},
    withdrawal:{side:'theirs',count:2,delete_seconds:1292.19,resign_seconds:1303.15},
  };
  m.analysis.replay_end={side:'theirs',resign_seconds:1303.15};
  const verdict=V.of(m,'ko');
  assert.equal(verdict.kind,'battle-evidence');
  assert.match(verdict.title,/막판 전향/);
  assert.deepEqual(verdict.battle.map(e=>e.seconds),[1284.46,1292.19,1303.15]);
  assert.match(verdict.battle[0].text,/최소 4기/);
  assert.match(V.of(m,'en').title,/Closing events/);
  const otherResult=V.of({...m,result:'loss'},'ko');
  assert.equal(otherResult.tone,'plain');
  m.analysis.battle_evidence.withdrawal.delete_seconds=1150;
  assert.equal(V.of(m,'ko').kind,'endgame-observed');
  m.analysis.battle_evidence=null;
  assert.notEqual(V.of(m,'ko').kind,'battle-evidence');
});


test('preparations and the first conversion precede the closing orders on the card',()=>{
  const m=match('win',side({성주:803},[q(889,'Monk'),q(1120,'Monk')]),side({성주:641},[]),{dur:1303});
  const a=m.analysis;
  a.battle_evidence={
    conversion:{side:'mine',first_seconds:1232,last_seconds:1284,count:4,workshop_seconds:1011},
    withdrawal:{side:'theirs',count:2,delete_seconds:1292},
  };
  a.replay_end={side:'theirs',resign_seconds:1303};
  const v=V.of(m);
  assert.match(v.short,/전진 공성.*수도사/);
  assert.match(v.flow.summary,/2분 42초.*2분 2초/);
  assert.deepEqual(v.flow.phases.map(p=>p.seconds),[889,1011,1232]);
  assert.deepEqual(v.battle.map(p=>p.seconds),[1284,1292,1303]);
  assert.doesNotMatch(JSON.stringify(V.of(m,'en').flow),/[가-힣]/);
  a.replay_end.gg_seconds=1200;
  assert.equal(V.of(m).flow,undefined);
});

test('sustained back and forth pressure outweighs a burst just before resignation',()=>{
  const build=(label,x)=>({kind:'BUILD',label,seconds:10,x,y:1});
  const m=match('loss',side({},[build('Castle',10)]),
    side({},[build('Gate',20),build('Town Center',30),build('Farm',40)]),{dur:1800});
  const aim=(side,seconds,x)=>({kind:'ORDER',side,seconds,x,y:1});
  const orders=[...[680,780,870].map(t=>aim('theirs',t,10)),
    aim('mine',990,20),aim('mine',1130,20),aim('mine',1260,30),aim('mine',1390,40),
    ...[1780,1781,1782,1783].map(t=>aim('theirs',t,10))];
  m.analysis.map_view={order_targets_recorded:true,command_activity:orders};
  const v=V.of(m);
  assert.match(v.short,/반격/);
  assert.deepEqual(v.flow.phases.map(p=>p.seconds),[870,990,1390]);
  assert.deepEqual(V.of({...m,result:'win'}).flow,v.flow);
  m.analysis.replay_end={side:'mine',gg_seconds:1120,resign_seconds:1800};
  assert.equal(V.of(m).flow,undefined);
  delete m.analysis.replay_end;
  m.analysis.map_view.order_targets_recorded=false;
  assert.equal(V.of(m).flow,undefined);
  m.analysis.map_view.order_targets_recorded=true;
  m.analysis.map_view.command_activity=orders.slice(-4);
  assert.equal(V.of(m).flow,undefined);
});

test('a linked upgrade and continued orders explain the lead-in to a push',()=>{
  const tech=(seconds,label)=>({kind:'RESEARCH',label,seconds});
  const mine=side({},[tech(550,'Two-Handed Swordsman'),tech(625,'Champion'),q(690,'Militia',5),q(790,'Militia',5)]);
  const enemy=side({},[{kind:'BUILD',label:'Castle',seconds:100,x:10,y:10},
    {kind:'BUILD',label:'Town Center',seconds:200,x:20,y:20}]);
  const m=match('win',mine,enemy,{dur:1400});
  const aim=(seconds,x)=>({kind:'ORDER',side:'mine',seconds,x,y:x,selected_count:4});
  const view={order_targets_recorded:true,command_activity:[aim(880,10),aim(960,10),aim(1060,20),aim(1210,20)]};
  m.analysis.map_view=view;
  const v=V.of(m,'en');
  assert.match(v.short,/Champion/);
  assert.deepEqual(v.flow.phases.map(p=>p.seconds),[625,880,1210]);
  mine.metrics.full_timeline.pop();
  assert.doesNotMatch(V.of(m,'en').short,/Champion/);
  view.order_targets_recorded=false;
  assert.match(V.of(m,'en').flow.summary,/locations only/);
  assert.doesNotMatch(V.of(m,'en').short,/pressure|Champion/);
});

test('composition needs a persistent change with comparable orders on both sides',()=>{
  const m=match('loss',side({},[q(30,'Knight',7),q(251,'Archer',9),q(490,'Archer',6)]),
    side({},[q(60,'Spearman',9),q(320,'Spearman',12),q(560,'Spearman',12)]),{dur:750});
  assert.match(V.of(m,'en').short,/Knight → Archer/);
  m.analysis.metrics.full_timeline[2].label='Knight';
  assert.equal(V.of(m).flow,undefined);
  m.analysis.metrics.full_timeline[2].label='Archer';
  m.analysis.metrics.recording_restored=true;
  assert.equal(V.of(m).flow,undefined);
});

test('late pressure connects the targets before GG on both old and new reports',()=>{
  const mine=side({},[]),theirs=side({},[
    {seconds:1000,kind:'BUILD',label:'Castle',x:82,y:65},
    {seconds:1260,kind:'BUILD',label:'Town Center',x:86,y:65},
    {seconds:1290,kind:'BUILD',label:'Castle',x:90,y:65},
  ]);
  const m=match('win',mine,theirs,{dur:1360});
  const order=(seconds,x)=>({kind:'ORDER',side:'mine',selected_count:2,seconds,x,y:65});
  m.analysis.map_view={initial_buildings:[],command_activity:[
    order(1240,82),order(1280,86),{...order(1295,90),ground_order:true},order(1338,90),
  ]};
  const old=V.of(m,'ko');
  assert.equal(old.kind,'endgame-observed');
  assert.equal(old.battle.at(-1).seconds,1360);
  const fresh={...m,analysis:{...m.analysis,map_view:{...m.analysis.map_view,order_targets_recorded:true},
   replay_end:{side:'theirs',gg_seconds:1320,resign_seconds:1360}}};
  const result=V.of(fresh,'ko');
  assert.equal(result.kind,'endgame-pressure');
  assert.deepEqual(result.battle.map(e=>e.seconds),[1260,1280,1360]);
  assert.match(result.battle[1].text,/마을 회관/);
  assert.equal(V.of({...fresh,result:'loss'}).tone,'plain');
  assert.match(V.of(fresh,'en').title,/Closing pressure/);
});

test('pressure from the losing side is reported with the recorded concession',()=>{
  for(const [result,attacker,defender] of [
    ['win','theirs','mine'],
    ['loss','mine','theirs'],
  ]){
    const buildings=[
      {seconds:890,kind:'BUILD',label:'Donjon',x:59,y:51},
      {seconds:1030,kind:'BUILD',label:'Mining Camp',x:64,y:51},
    ];
    const mine=side({},defender==='mine'?buildings:[]);
    const theirs=side({},defender==='theirs'?buildings:[]);
    const m=match(result,mine,theirs,{dur:1304.75});
    m.analysis.replay_end={side:attacker,resign_seconds:1304.75};
    m.analysis.map_view={order_targets_recorded:true,command_activity:[
      {kind:'ORDER',side:attacker,seconds:1061.78,x:59,y:51},
      {kind:'ORDER',side:attacker,seconds:1218.69,x:64,y:51},
      {kind:'ORDER',side:attacker,seconds:1221.04,x:64,y:51},
    ]};
    const verdict=V.of(m,'ko');
    assert.equal(verdict.kind,'endgame-observed');
    assert.equal(verdict.tone,'plain');
    assert.equal(verdict.title,'결정 장면 미확인');
    assert.deepEqual(verdict.battle.map(e=>e.seconds),[1061.78,1218.69,1304.75]);
    assert.match(V.of(m,'en').title,/Turning point unconfirmed/);
    assert.equal(V.of({...m,result:undefined},'ko').title,'결정 장면 미확인');
  }
});

test('a conversion by the losing side leaves the claim about the turning point open',()=>{
  const m=match('win',side({},[]),side({},[]));
  m.analysis.replay_end={side:'theirs',resign_seconds:1800};
  m.analysis.battle_evidence={conversion:{side:'theirs',first_seconds:1750,last_seconds:1785,first_count:3,count:4}};
  const verdict=V.of(m,'ko');
  assert.equal(verdict.kind,'endgame-observed');
  assert.equal(verdict.title,'결정 장면 미확인');
  assert.match(verdict.battle.at(-1).text,/상대가 항복/);

  m.analysis.battle_evidence.withdrawal={side:'theirs',count:2,delete_seconds:1790,resign_seconds:1800};
  const withdrawal=V.of(m,'ko');
  assert.equal(withdrawal.kind,'endgame-observed');
  assert.equal(withdrawal.tone,'plain');
  assert.doesNotMatch(withdrawal.title,/전향/);
});

test('mobile unit pressure is described as recorded targets and uncertain records name the limit',()=>{
  const m=match('win',side({},[q(1720,'Knight',3)]),side({},[q(1720,'Camel Rider',3)]));
  const v=V.of(m,'ko',name=>name==='Knight'?'기사':'낙타 기병');
  assert.equal(v.short,'막판 생산 지시 · 내 기사 vs 상대 낙타 기병');
  assert.match(v.battle[0].text,/기사 3.*낙타 기병 3/);
  assert.match(v.battle[1].text,/나 3, 상대 3/);
  m.analysis.battle_evidence={home_pressure:{side:'mine',first_seconds:1750,last_seconds:1790,count:5}};
  assert.equal(V.of(m,'en').kind,'endgame-observed');
  assert.match(V.of(m,'en').battle[0].text,/5 distinct units/);
  const after=V.of({...m,result:'loss'},'en');
  assert.equal(after.kind,'endgame-observed');
  assert.equal(after.tone,'plain');
  assert.match(after.battle[0].text,/5 distinct units/);
});

test('repeat raids and late queues remain observations in either result direction',()=>{
  const m=match('loss',side({},army(2200,3)),side({},army(2190,24)),{dur:2400});
  assert.equal(V.raidEvidence(m).state,'older');
  m.analysis.villager_raids=[];
  assert.equal(V.raidEvidence(m).state,'clear');
  m.analysis.villager_raids=[{side:'theirs',site:[25,107],targets:5,episodes:[
    {first_seconds:1800,last_seconds:1810,targets:3},
    {first_seconds:2060,last_seconds:2068,targets:2,
     other_side_pressure:{first_seconds:1850,last_seconds:2030,castles:1,town_centers:2}},
    {first_seconds:2250,last_seconds:2260,targets:2},
  ]}];
  const raid=V.raidEvidence(m);
  assert.equal(raid.choices[0].targets,5);
  assert.deepEqual([raid.mine,raid.theirs],[3,24]);
  assert.equal(V.of(m,'ko').kind,'villager-raids');
  assert.deepEqual(V.of({...m,result:'win'},'ko').battle,V.of(m,'ko').battle);
  assert.match(V.of(m,'ko').short,/반복 주민 견제.*생산 지시 3:24/);
  assert.match(V.of(m,'ko').summary,/사망 수는 확인되지/);
});

test('a held castle and timed defensive research explain an early Imperial lead lost',()=>{
  const ours=side({왕정:1402.23},army(2600,20,'Hand Cannoneer'));
  const defense=[
    {kind:'RESEARCH',label:'Elite Skirmisher',seconds:2062.91},
    {kind:'RESEARCH',label:'Cavalier',seconds:2082.75},
  ];
  const theirs=side({왕정:2308.23},[...defense,...army(2600,40)]);
  const m=match('loss',ours,theirs,{dur:3403.62});
  m.analysis.castle_pressure=[{side:'mine',first_seconds:1651.67,last_seconds:2130.06,central:true}];
  const result=V.of(m,'ko');
  assert.equal(result.kind,'castle-delay');
  assert.equal(result.short,'중앙 성 공략 지연 (27:32–35:30)');
  assert.match(result.text,/15분 6초.*34:23 정예 척후병.*34:43 고급 기병/);
  assert.match(V.of(m,'en').text,/Slow push against the central castle.*34:23 Elite Skirmisher/);
  m.analysis.opponents[0].metrics.full_timeline=army(2600,40);
  assert.notEqual(V.of(m).kind,'castle-delay');
});
test('standalone army orders, age access and arrival time never headline either result',()=>{
  for(const result of ['win','loss',undefined]){
    const m=match(result,side({봉건:600,성주:960,왕정:1700},[q(1700,'Knight',35)]),side({봉건:700,성주:1040},[]));
    assert.equal(V.of(m).title,'결정 장면 미확인');
    assert.equal(V.of(m).tone,'plain');
    assert.equal(V.feudal(m),'봉건 10:00');
  }
});
test('short matches, no analysis and the engine part',()=>{
  assert.equal(V.of(match('win',side({},[]),side({},[]),{dur:373})).short,'6:13에 끝난 짧은 경기');
  assert.equal(V.of({result:'loss',analysis_status:'unavailable'}).short,'리플이 없어 결론 없음');
  assert.equal(V.of({result:'loss',analysis_status:'parser_error'}).short,'분석 실패라 결론 없음');
  assert.equal(V.of({result:'loss',analysis_status:'pending'}).short,'분석 전이라 결론 없음');
  assert.equal(V.feudal({}),'봉건 —');
  assert.equal(V.engine(match('win',side({},[]),side({},[]),{engine:373})),'엔진 재현 6:13까지');
  assert.equal(V.engine(match('win',side({},[]),side({},[]),{dur:373,engine:373})),'엔진 재현 끝까지');
  assert.equal(V.engine({analysis:{}}),'엔진 재현 없음');
});

test('late production gaps over two hours stay as requests and stop at GG',()=>{
  const a=side({왕정:1660},[q(7300,'Knight',30),q(7300.01,'Knight',30),q(7410,'Knight',80)]);
  const m=match('win',a,side({왕정:1940},[q(7305,'Knight',10)]),{dur:7460});
  m.analysis.replay_end={side:'theirs',gg_seconds:7400,resign_seconds:7455};
  const v=V.of(m);
  assert.match(v.short,/양쪽 모두.*생산/);
  assert.match(v.battle.at(-2).text,/나 30, 상대 10/);
  assert.equal(v.battle.at(-1).seconds,7455);
  delete m.analysis.opponents[0].metrics.full_timeline;
  assert.equal(V.of(m).battle.length,1);
  m.analysis.opponents[0].metrics.full_timeline=[q(7350,'Unit 975',2)];
  assert.equal(V.of(m).battle.length,1);
});

test('both raid directions and verified income horizon remain separate from losses and resignation',()=>{
  const m=match('win',side({},[q(1200,'Knight',7)]),side({},[q(1220,'Knight',3)]),{dur:1304.75,engine:795.7});
  m.analysis.replay_end={side:'theirs',resign_seconds:1304.75};
  const raid=(side,targets,times)=>({side,targets,episodes:times.map(t=>({first_seconds:t,last_seconds:t}))});
  m.analysis.villager_raids=[raid('mine',6,[754,809,900,1209]),raid('theirs',5,[1115,1171,1239])];
  const v=V.of(m);
  assert.match(v.short,/나 4차례, 상대 3차례/);
  assert.match(v.summary,/수입 검증은 13:15.7까지/);
  assert.match(v.battle[0].text,/6기를 4차례/);
  assert.match(v.battle[1].text,/5기를 3차례/);
  assert.match(v.battle[2].text,/항복/);
});

test('two late attacks of different ranks cannot promote a unilateral pressure headline',()=>{
  const mine=side({},[{kind:'BUILD',label:'Mining Camp',seconds:10,x:5,y:5}]);
  const other=side({},[{kind:'BUILD',label:'Castle',seconds:15,x:20,y:20},{kind:'BUILD',label:'Town Center',seconds:1260,x:30,y:30}]);
  const m=match('win',mine,other,{dur:1330});
  const at=(side,seconds,x)=>({side,seconds,x,y:x,kind:'ORDER'});
  m.analysis.map_view={order_targets_recorded:true,command_activity:[at('mine',1240,20),at('mine',1280,30),
    at('theirs',1300,5),at('theirs',1308,5),at('theirs',1312,5)]};
  m.analysis.replay_end={side:'theirs',resign_seconds:1330};
  const v=V.of(m);
  assert.equal(v.kind,'endgame-observed');
  assert.equal(v.battle.length,3);
  assert.match(v.battle[0].text,/내 명령/);
  assert.match(v.battle[1].text,/상대 명령/);
});

test('forward build and villager targeting must be ordered and near the same starting TC',()=>{
  const build={kind:'BUILD',label:'Donjon',seconds:1100,x:86,y:75};
  const m=match('win',side({},[build]),side({},[]),{dur:1250,engine:800.4});
  m.analysis.map_view={initial_buildings:[
    {side:'mine',label:'Town Center',x:12,y:12},{side:'theirs',label:'Town Center',x:75,y:75}
  ]};
  m.analysis.replay_end={side:'theirs',resign_seconds:1250};
  const area={side:'mine',site:[75,75],targets:4,episodes:[900,1160].map(t=>({first_seconds:t,last_seconds:t}))};
  m.analysis.villager_raids=[area];
  const v=V.of(m,'ko');
  assert.equal(v.kind,'forward-raid');
  assert.match(v.title,/돈존 건설 지시 후 주민/);
  assert.match(v.battle[0].text,/11칸/);
  assert.deepEqual(v.battle.map(e=>e.seconds),[1100,1160,1250]);
  assert.equal(v.tone,'plain');
  assert.notEqual(V.of({...m,result:'loss'}).kind,'forward-raid');
  area.site=[79,80];
  assert.notEqual(V.of(m).kind,'forward-raid');
  area.site=[75,75];
  build.seconds=1170;
  assert.notEqual(V.of(m).kind,'forward-raid');
});

test('nearby defensive response needs a matching concession to be a candidate',()=>{
  const defensive={kind:'BUILD',label:'Watch Tower',seconds:1140,x:75,y:74};
  const enemy={kind:'BUILD',label:'Castle',seconds:1105,x:80,y:75};
  const m=match('loss',side({},[defensive]),side({},[enemy]),{dur:1240});
  m.analysis.map_view={initial_buildings:[
    {side:'mine',label:'Town Center',x:75,y:75},{side:'theirs',label:'Town Center',x:12,y:12}
  ]};
  assert.notEqual(V.of(m).kind,'forward-response');
  m.analysis.replay_end={side:'mine',resign_seconds:1240};
  assert.equal(V.of(m).kind,'forward-response');
  assert.equal(V.of(m,'en').battle.length,3);
  defensive.x=60;
  assert.notEqual(V.of(m).kind,'forward-response');
});

test('the two-window drop needs both sides and a resignation, including a previously active loser',()=>{
  const m=match('win',side({},[q(700,'Knight',5),q(1050,'Knight',14)]),
    side({},[q(700,'Archer',17),q(1050,'Archer',1)]),{dur:1200});
  assert.notEqual(V.of(m).kind,'orders-drop');
  m.analysis.replay_end={side:'theirs',resign_seconds:1200};
  assert.equal(V.of(m).kind,'orders-drop');
  assert.match(V.of(m).short,/17에서 1/);
  assert.notEqual(V.of({...m,result:'loss'}).kind,'orders-drop');
  m.analysis.metrics.recording_restored=true;
  assert.notEqual(V.of(m).kind,'orders-drop');
});

test('a late building sequence names both locations in the order they were targeted',()=>{
  const m=match('win',side({},[]),side({},[
    {kind:'BUILD',seconds:700,label:'Town Center',x:10,y:20},
    {kind:'BUILD',seconds:710,label:'Farm',x:15,y:25}
  ]),{dur:1540});
  m.analysis.map_view={order_targets_recorded:true,command_activity:[
    {kind:'ORDER',seconds:1400,x:15,y:25,side:'mine'},
    {kind:'ORDER',seconds:1500,x:10,y:20,side:'mine'}
  ]};
  assert.match(V.of(m).short,/농장 → 마을 회관/);
  assert.equal(V.of({...m,result:'loss'}).short,'결정 장면 미확인');
});

test('two late research clicks give context without inferring an age arrival',()=>{
  const m=match('loss',side({},[]),side({},[]),{dur:805});
  m.analysis.metrics.age_checkpoints.성주={command_seconds:700};
  m.analysis.opponents[0].metrics.age_checkpoints.성주={command_seconds:720};
  assert.equal(V.of(m).kind,'age-orders');
  assert.match(V.of(m).battle[0].text,/11:40.*12:00/);
  m.analysis.metrics.age_checkpoints.성주.reached_seconds=800;
  assert.notEqual(V.of(m).kind,'age-orders');
});
