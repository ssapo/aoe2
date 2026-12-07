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
