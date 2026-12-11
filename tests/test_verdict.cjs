// APP-30: site/verdict.js picks the biggest recorded difference that agrees with the result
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
  const verdict=V.of(m,'ko');
  assert.equal(verdict.kind,'battle-evidence');
  assert.match(verdict.title,/최소 4기 전향 정황/);
  assert.match(verdict.summary,/삭제하고 항복/);
  assert.deepEqual(verdict.battle.map(e=>e.seconds),[undefined,1011.26,1232.26,1284.46,1292.19,1303.15]);
  assert.match(verdict.battle[2].text,/3기/);
  assert.match(V.of(m,'en').title,/at least 4 enemy units/);
  m.analysis.battle_evidence=null;
  assert.notEqual(V.of(m,'ko').kind,'battle-evidence');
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
  assert.equal(old.kind,'endgame-pressure');
  assert.equal(old.battle.at(-1).seconds,1338);
  const fresh={...m,analysis:{...m.analysis,replay_end:{side:'theirs',gg_seconds:1320,resign_seconds:1360}}};
  const result=V.of(fresh,'ko');
  assert.equal(result.kind,'endgame-pressure');
  assert.deepEqual(result.battle.map(e=>e.seconds),[1240,1260,1280,1320,1360]);
  assert.match(result.battle[2].text,/마을 회관/);
  assert.match(V.of(fresh,'en').title,/new enemy position/);
});

test('pressure from the losing side is reported with the recorded concession',()=>{
  for(const [result,attacker,defender,title] of [
    ['win','theirs','mine','상대가 막판에 견제한 뒤 항복'],
    ['loss','mine','theirs','내가 막판에 견제한 뒤 항복'],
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
    assert.equal(verdict.title,title);
    assert.match(verdict.summary,/특정하기 어려워요/);
    assert.deepEqual(verdict.battle.map(e=>e.seconds),[1061.78,1218.69,1304.75]);
    assert.match(V.of(m,'en').title,/applied late pressure and then resigned/);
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
  assert.equal(withdrawal.kind,'battle-evidence');
  assert.equal(withdrawal.tone,'good');
  assert.doesNotMatch(withdrawal.title,/전향/);
});

test('mobile unit pressure is described as recorded targets and uncertain records name the limit',()=>{
  const m=match('win',side({},[q(1720,'Knight',3)]),side({},[q(1720,'Camel Rider',3)]));
  assert.match(V.of(m,'ko').text,/승부가 기운 장면.*나 3 · 상대 3/);
  m.analysis.battle_evidence={home_pressure:{side:'mine',first_seconds:1750,last_seconds:1790,count:5}};
  assert.equal(V.of(m,'en').kind,'endgame-home');
  assert.match(V.of(m,'en').battle[0].text,/5 distinct units/);
  const after=V.of({...m,result:'loss'},'en');
  assert.equal(after.kind,'endgame-observed');
  assert.equal(after.tone,'plain');
  assert.match(after.battle[0].text,/5 distinct units/);
});

test('repeat raids can explain a late reinforcement gap with prior opposing pressure',()=>{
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
  assert.notEqual(V.of({...m,result:'win'},'ko').kind,'villager-raids');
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
test('a loss with no army in the deciding age names that gap',()=>{
  const m=match('loss',side({봉건:600,성주:960},[...army(700,1),q(1000,'Villager',5)]),side({봉건:610,성주:980},army(1000,20)));
  const v=V.of(m);
  assert.equal(v.kind,'army-gap');assert.equal(v.tone,'bad');assert.equal(v.short,'성주 병력 공백');
  assert.match(v.text,/성주시대에 내 병력이 거의 없었어요 — 군사 생산 명령 나 0 · 상대 20/);
  assert.equal(V.feudal(m),'봉건 10:00');
});
test('a win names a difference in my favour, not one against me',()=>{
  // I was 70 s late to Castle but the opponent never reached Imperial
  const m=match('win',side({봉건:600,성주:1000,왕정:1700},army(1000,10)),side({봉건:600,성주:930},army(930,10)),{dur:2100});
  const v=V.of(m);
  assert.equal(v.kind,'age-missing');assert.equal(v.tone,'good');assert.equal(v.short,'나만 왕정');
});
test('the arrival gap counts only when big enough; villager counts never',()=>{
  const late=V.of(match('loss',side({봉건:700},[]),side({봉건:600},[]),{v:[40,50]}));
  assert.equal(late.kind,'age-time');assert.equal(late.short,'봉건 1분 40초 늦음');
  // 15-minute villagers are not a reason (40% on 681 matches, 12-06)
  const eco=V.of(match('loss',side({봉건:600},[]),side({봉건:590},[]),{v:[40,50]}));
  assert.equal(eco.kind,'even');
  const even=V.of(match('loss',side({봉건:600},[]),side({봉건:590},[]),{v:[45,50]}));
  assert.equal(even.kind,'even');assert.equal(even.short,'결정 장면 미확인');
});
test('ahead on the record but lost: says so instead of inventing a cause',()=>{
  const v=V.of(match('loss',side({봉건:500},[]),side({봉건:620},[])));
  assert.equal(v.tone,'plain');assert.equal(v.short,'봉건 2분 빠름에도 패배');assert.match(v.text,/그런데도 진 경기예요/);
});
test('short matches, no analysis and the engine part',()=>{
  assert.equal(V.of(match('win',side({},[]),side({},[]),{dur:373})).short,'6분 만에 끝남');
  assert.equal(V.of({result:'loss',analysis_status:'unavailable'}).short,'리플이 없어 결론 없음');
  assert.equal(V.of({result:'loss',analysis_status:'parser_error'}).short,'분석 실패라 결론 없음');
  assert.equal(V.of({result:'loss',analysis_status:'pending'}).short,'분석 전이라 결론 없음');
  assert.equal(V.feudal({}),'봉건 —');
  assert.equal(V.engine(match('win',side({},[]),side({},[]),{engine:373})),'엔진 재현 6:13까지');
  assert.equal(V.engine(match('win',side({},[]),side({},[]),{dur:373,engine:373})),'엔진 재현 끝까지');
  assert.equal(V.engine({analysis:{}}),'엔진 재현 없음');
});

// APP-33 (user 12-06): a 124-minute Britons–Slavs win was put down to reaching Imperial 4:39 earlier at 27 minutes
test('an early arrival gap does not explain a long match; its last 15 minutes do',()=>{
  const reach={봉건:600,성주:900,왕정:1660},late={봉건:600,성주:900,왕정:1940};
  const even=V.of(match('win',side(reach,army(1700,40)),side(late,army(1950,40)),{dur:7440,v:[45,60]}));
  assert.equal(even.kind,'long');assert.equal(even.short,'124분 경기 · 결정 장면 미확인');
  const last=V.of(match('win',side(reach,[...army(1700,40),...army(6800,30,'Pikeman')]),side(late,[...army(1950,40),...army(6800,10,'Pikeman')]),{dur:7440}));
  assert.equal(last.kind,'late-army');assert.equal(last.short,'마지막 15분 병력 30:10');assert.equal(last.tone,'good');
  // the same gap 10 minutes before the end still counts
  assert.equal(V.of(match('win',side(reach,[]),side(late,[]),{dur:2400})).kind,'age-time');
});
