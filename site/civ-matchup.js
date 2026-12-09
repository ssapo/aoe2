/* 문명 매치업 및 전략 복기 (1단계): 게임 기술표·유닛 데이터(data/civ-reference.json)에서 계산한 사실만 보여준다.
   문명 보너스 문장은 게임 문자열(civilizations.json의 설명 문자열 id) 그대로이고, 여기서 새로 쓰지 않는다. */
(function(global){
  'use strict';
  const civInfo=global.SSAPOCivInfo||(typeof module==='object'?require('./civ-info.js'):null);
  const i18n=global.SSAPOI18n||(typeof module==='object'?require('./i18n.js'):null);
  const english=()=>i18n?.lang()==='en';
  const L=(ko,en)=>english()?en:ko;
  const message=(ko,en,...values)=>L(ko,en).replace(/\{(\d+)\}/g,(_,i)=>values[i]);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const BUILDING_ORDER=[12,87,101,49,82,104];
  const GROUP_EN={blacksmith:'Blacksmith',university:'University',monastery:'Monastery',economy:'Economy',military:'Military buildings',dock:'Dock',line:'Unit upgrades',mil:'Military technologies',eco:'Economy and other'};
  const GROUP_KO={blacksmith:'대장간',university:'대학',monastery:'수도원',economy:'경제',military:'군사 건물',dock:'부두'};
  // lines left out of the attack-bonus comparison: not fighting units, or fighting only buildings
  const NON_COMBAT=new Set([125,440,331,1105]);
  let data=null,loading=null;

  const has=(o,k)=>o!=null&&Object.prototype.hasOwnProperty.call(o,k);
  const node=(ref,kind,id)=>ref?.nodes?.[`${kind}${id}`]||null;
  const localizedName=n=>(english()?n?.name:n?.ko||n?.name);
  const unitName=(ref,id)=>localizedName(node(ref,'u',id))||message("유닛 {0}","Unit {0}",id);
  // APP-29 (user 12-05): the five blacksmith lines read as a line name + level number, never by tech name
  const TIER_LINES=[['melee','근접 공격',[67,68,75]],['infantry','보병 방어',[74,76,77]],['cavalry','기병 방어',[81,82,80]],['ranged','원거리 공격',[199,200,201]],['archer','궁사 방어',[211,212,219]]];
  // APP-29 follow-up (user 12-05 "경제는 똑같이 숫자로, 병사는 놉"): the five economy lines read the same way (tier order =
  // the ages of the techs in civ-reference.json); unit-line upgrades, Loom, Town Watch and unique techs keep their names
  const ECO_LINES=[['wood','나무',[202,203,221]],['farm','농장',[14,13,12]],['gold','금 채광',[55,182]],['stone','돌 채광',[278,279]],['cart','수레',[213,249]]];
  const TIER_OF=new Map();
  for(const [key,label,ids] of [...TIER_LINES,...ECO_LINES])ids.forEach((id,i)=>TIER_OF.set(id,{key,label,level:i+1}));
  const TIER_EN={melee:'Melee attack',infantry:'Infantry armor',cavalry:'Cavalry armor',ranged:'Ranged attack',archer:'Archer armor',
    wood:'Wood',farm:'Farming',gold:'Gold mining',stone:'Stone mining',cart:'Wheelbarrow / Hand Cart'};
  const tierName=(key,ko)=>english()?TIER_EN[key]||ko:ko;
  const tierLabel=id=>{const t=TIER_OF.get(Number(id));return t?message("{0} {1}단계","{0} level {1}",tierName(t.key,t.label),t.level):null;};
  // names of a tech list with each blacksmith line once, at its highest level
  const techNames=(ref,ids)=>{
    const top=new Map();
    for(const id of ids){const t=TIER_OF.get(Number(id));if(t)top.set(t.key,Math.max(top.get(t.key)||0,t.level));}
    const out=[],seen=new Set();
    for(const id of ids){
      const t=TIER_OF.get(Number(id));
      if(!t){out.push(techName(ref,id));continue;}
      if(!seen.has(t.key)){seen.add(t.key);out.push(message("{0} {1}단계","{0} level {1}",tierName(t.key,t.label),top.get(t.key)));}
    }
    return out;
  };
  // a side's level on each blacksmith line from its research commands before `end`, with the time of the highest tier
  const tierLevels=(res,end,lines=TIER_LINES)=>lines.map(([key,label])=>{
    let best=null;
    for(const r of res||[]){const t=r.kind==='t'?TIER_OF.get(r.id):null;if(t&&t.key===key&&r.at<end&&(!best||t.level>best.level))best={level:t.level,r};}
    return {key,label:tierName(key,label),level:best?best.level:0,r:best?best.r:null};
  });
  const techName=(ref,id)=>tierLabel(id)||localizedName(node(ref,'t',id))||message("기술 {0}","Technology {0}",id);
  const ARMOR_EN={1:'Infantry',2:'Turtle ship',3:'Pierce',4:'Melee',5:'Elephant',8:'Cavalry',11:'Building',13:'Stone defenses',
    14:'Predator',15:'Archer',16:'Ship, camel or demolition unit',17:'Ram or trebuchet',19:'Unique unit',20:'Siege',
    21:'Standard building',22:'Wall or gate',23:'Gunpowder',24:'Boar',25:'Monk',26:'Castle',27:'Spearman',28:'Cavalry archer',
    29:'Eagle warrior',30:'Camel',32:'Condottiero',34:'Fishing ship',35:'Mameluke',36:'Hero or king',
    37:'Heavy siege',38:'Skirmisher',39:'Cavalry resistance'};
  const className=(ref,c)=>(english()?ARMOR_EN[c]:ref?.armor_classes?.[String(c)])||message("방어 클래스 {0}","Armor class {0}",c);

  function lineStatus(civ,chain){
    const missing=new Set(civ?.missing_units||[]);
    const avail=chain.filter(id=>!missing.has(id));
    const final=avail.length?avail[avail.length-1]:null;
    return {root:chain[0],chain,final,top:chain[chain.length-1],missing:chain.filter(id=>missing.has(id)),
      status:!avail.length||missing.has(chain[0])?'none':avail.length===chain.length?'full':'partial'};
  }
  // bonus damage per hit that `attacker` deals to `defender` from attack classes beyond the base melee/pierce ones
  function bonusVs(ref,attacker,defender){return bonusStats(ref?.unit_stats?.[String(attacker)],ref?.unit_stats?.[String(defender)]);}
  function bonusStats(a,d){
    if(!a?.bonus||!d?.armour_classes)return {total:0,parts:[]};
    const parts=[];
    for(const [cls,amount] of Object.entries(a.bonus)){
      if(!has(d.armour_classes,cls))continue;
      const value=Math.max(0,amount-d.armour_classes[cls]);
      if(value>0)parts.push({cls:Number(cls),amount:value});
    }
    const resist=Number(d.bonus_resist)||0,raw=parts.reduce((s,p)=>s+p.amount,0);
    return {total:Math.round(raw*(1-resist)*10)/10,parts:parts.sort((x,y)=>y.amount-x.amount)};
  }
  function linesOf(ref,civName){
    const civ=ref?.civs?.[civName];
    if(!civ)return [];
    return (civ.lines||[]).map(chain=>lineStatus(civ,chain));
  }
  function buildingOf(ref,id){return node(ref,'u',id)?.building??null;}
  function sortLines(ref,rows){
    const order=id=>{const b=buildingOf(ref,id),i=BUILDING_ORDER.indexOf(b);return i<0?99:i;};
    return rows.sort((x,y)=>order(x.root)-order(y.root));
  }
  function missingTechs(ref,civName,group){
    const ids=new Set(ref?.tech_groups?.[group]||[]),civ=ref?.civs?.[civName];
    return (civ?.missing_techs||[]).filter(t=>ids.has(node(ref,'t',t)?.building));
  }
  function fighters(lines){return lines.filter(l=>l.final!=null&&!NON_COMBAT.has(l.root)).map(l=>l.final);}
  // for each target unit of `defenders`, the attacker units with an attack bonus against it (best first)
  function counters(ref,attackers,defenders){
    const rows=[];
    for(const target of defenders){
      const hits=attackers.map(unit=>({unit,...bonusVs(ref,unit,target)})).filter(h=>h.total>0).sort((x,y)=>y.total-x.total);
      if(hits.length)rows.push({target,hits});
    }
    // siege workshop targets last: their large siege-vs-siege bonuses would otherwise push every army unit down
    const siege=id=>buildingOf(ref,id)===49?1:0;
    return rows.sort((x,y)=>siege(x.target)-siege(y.target)||y.hits[0].total-x.hits[0].total);
  }

  // castle unique lines and unique upgrades inside a common line (Imperial Skirmisher, Winged Hussar) only
  // ever belong to one civ, so they are left out of the side-by-side line comparison
  const isUniqueLine=(ref,root)=>node(ref,'u',root)?.type==='UniqueUnit'||buildingOf(ref,root)===82;
  const commonChain=(ref,chain)=>chain.filter(id=>node(ref,'u',id)?.type!=='UniqueUnit');
  function compare(ref,mine,theirs){
    if(!ref?.civs?.[mine]||!ref?.civs?.[theirs])return null;
    const sides=[mine,theirs].map(name=>({name,civ:ref.civs[name],lines:linesOf(ref,name)}));
    const byRoot=sides.map(s=>new Map(s.lines.filter(l=>!isUniqueLine(ref,l.root)).map(l=>[l.root,lineStatus(s.civ,commonChain(ref,l.chain))])));
    const roots=[...new Set(byRoot.flatMap(m=>[...m.keys()]))];
    const lines=sortLines(ref,roots.map(root=>{
      const a=byRoot[0].get(root)||{root,status:'none',final:null,missing:[],chain:[root]};
      const b=byRoot[1].get(root)||{root,status:'none',final:null,missing:[],chain:[root]};
      return {root,a,b,differs:a.final!==b.final};
    }));
    const edges=[0,1].map(i=>{
      const own=i===0?'a':'b',other=i===0?'b':'a',rows=[];
      for(const l of lines){
        const x=l[own],y=l[other];
        if(x.final==null||NON_COMBAT.has(l.root)&&y.final!=null)continue;
        if(y.final==null)rows.push({kind:'only',root:l.root,final:x.final});
        else if(x.final!==y.final&&x.chain.indexOf(x.final)>y.chain.indexOf(y.final))rows.push({kind:'further',root:l.root,final:x.final,otherFinal:y.final});
      }
      return rows;
    });
    const groups=Object.keys(ref.tech_groups||{});
    const techs=groups.map(g=>({group:g,a:missingTechs(ref,mine,g),b:missingTechs(ref,theirs,g)}));
    const units=sides.map(s=>fighters(s.lines));
    return {sides,lines,edges,techs,counters:[counters(ref,units[0],units[1]),counters(ref,units[1],units[0])]};
  }

  // ── summary card: four rows computed from the table by fixed rules (no hand-written advice) ──
  const CORE_LINES=[4,7,39,5,74,93,448,38,1258,280,279,36]; // lines most civs have; a missing one is a gap
  const KEY_TECHS=[435,39,437,436,93,47,215,602,315,377]; // Bloodlines, Husbandry, Thumb Ring, Parthian Tactics, Ballistics, Chemistry, Squires, Arson, Conscription, Siege Engineers
  const ATTR_EN={0:'HP',5:'movement speed',8:'armor',9:'attack',10:'attack speed',12:'range',100:'cost',101:'training speed',103:'cost',104:'cost',105:'cost',106:'cost'};
  const ATTR_KO={0:'체력',5:'이동 속도',8:'방어',9:'공격',10:'공격 속도',12:'사거리',100:'비용',101:'생산 속도',103:'비용',104:'비용',105:'비용',106:'비용'};
  function armyLines(ref,lines){return lines.filter(l=>l.final!=null&&!NON_COMBAT.has(l.root)&&buildingOf(ref,l.root)!==49);}
  const stat=(ref,id)=>ref?.unit_stats?.[String(id)]||null;
  const isRanged=(ref,id)=>(stat(ref,id)?.range||0)>=2;
  // damage per hit after armour (base melee/pierce plus class bonuses), at least 1 as in the game
  function hitStats(A,D){
    if(!A||!D)return 1;
    const base=Math.max(0,(A.melee_attack||0)-(D.melee_armour||0))+Math.max(0,(A.pierce_attack||0)-(D.pierce_armour||0));
    return Math.max(1,base+bonusStats(A,D).total);
  }
  const costOf=s=>Object.values(s?.cost||{}).reduce((a,b)=>a+b,0)||1;
  // How a beats d in a 1-on-1 from the final units' base values (no blacksmith, civ bonus amounts or micro):
  // each side's time to kill the other = HP ÷ (damage per hit ÷ reload); a melee unit facing a ranged one first
  // walks across its range (range ÷ speed). ratio = (d's time to kill a) ÷ (a's time to kill d) × d's cost ÷ a's
  // cost, i.e. resource for resource; edge = log2(ratio), > 0 when a wins.
  // SA/SD: the two units' stats at an age (statAt); without them the base DAT values
  function pair(ref,a,d,SA,SD){
    const A=SA||stat(ref,a),D=SD||stat(ref,d);
    if(!A||!D)return {edge:0,ratio:1,approach:0,dealt:1,taken:1,aKills:0,dKills:0,bonus:{total:0,parts:[]},costA:1,costD:1};
    const dealt=hitStats(A,D),taken=hitStats(D,A),ranged=s=>(s.range||0)>=2;
    let aKills=D.hp/(dealt/(A.reload||2)),dKills=A.hp/(taken/(D.reload||2)),approach=0;
    if(ranged(A)&&!ranged(D)){approach=A.range/(D.speed||1);dKills+=approach;}
    else if(ranged(D)&&!ranged(A)){approach=D.range/(A.speed||1);aKills+=approach;}
    const costA=costOf(A),costD=costOf(D),ratio=dKills/aKills*(costD/costA);
    return {edge:Math.log2(ratio),ratio,dealt,taken,approach,aKills,dKills,bonus:bonusStats(A,D),costA,costD};
  }
  // ── per age (APP-16): units a civ has in an age and their stats with what it can research by then ──
  const AGES=[2,3,4],AGE_KO={2:'봉건',3:'성주',4:'왕정'};
  const ageLabel=age=>i18n?.age(AGE_KO[age])||AGE_KO[age];
  const nodeAge=(ref,kind,id)=>node(ref,kind,id)?.age??1;
  // lines whose first unit exists in `age`; final = the best unit of the line the civ has by then. A unique
  // upgrade inside a common line (Imperial Skirmisher) that the civ lacks does not make the line "partial".
  function linesAt(ref,civName,age){
    const civ=ref?.civs?.[civName];
    if(!civ)return [];
    const missing=new Set(civ.missing_units||[]);
    // a unit its civ's own tech enables comes no earlier than that tech (unlock_ages, from the DAT)
    const ageOf=id=>Math.max(nodeAge(ref,'u',id),Number(civ.unlock_ages?.[id])||0);
    return (civ.lines||[]).filter(chain=>ageOf(chain[0])<=age).map(chain=>{
      const inAge=chain.filter(id=>ageOf(id)<=age&&!(missing.has(id)&&node(ref,'u',id)?.type==='UniqueUnit'&&id!==chain[0]));
      const avail=inAge.filter(id=>!missing.has(id));
      const final=missing.has(chain[0])||!avail.length?null:avail[avail.length-1];
      return {root:chain[0],chain,final,top:inAge[inAge.length-1],missing:inAge.filter(id=>missing.has(id)),
        status:final==null?'none':avail.length===inAge.length?'full':'partial'};
    });
  }
  // civ bonus steps [age, attribute, kind, amount, source] from the DAT; unique techs count from the Castle Age.
  const stepAge=st=>st[4]==='unique'?Math.max(3,st[0]):st[0];
  // Only plain steps change numbers: add / multiply within sane bounds. A unit's attribute whose steps include
  // the game's rounding tricks (±2000, ×0.01 then ×100, as for the Mongol light cavalry hit points) keeps its
  // base value; the bonus still counts for choosing threats and is named in the tooltip.
  function cleanSteps(ref,civName,id){
    const b=ref?.civs?.[civName]?.boosts?.[String(id)];
    if(!Array.isArray(b?.steps))return [];
    const ok=([,attr,kind,amount])=>{
      if(kind===5)return amount>=0.5&&amount<=2&&attr!==8&&attr!==9;
      if(kind!==4)return false;
      if(attr===8||attr===9)return Math.abs(amount)%256<=10;
      if(attr===0)return Math.abs(amount)<=60;
      if(attr===12)return Math.abs(amount)<=3;
      if(attr===5||attr===10)return Math.abs(amount)<=1;
      return false;
    };
    const byAttr=new Map();
    for(const st of b.steps){if(!byAttr.has(st[1]))byAttr.set(st[1],[]);byAttr.get(st[1]).push(st);}
    return [...byAttr.values()].filter(list=>list.every(ok)).flat();
  }
  // one effect command on a stats copy; attack/armour amounts are class * 256 + value
  const COST_KEY={103:'0',104:'1',105:'3',106:'2'};
  function applyCmd(s,kind,attr,amount){
    const num=(k)=>{if(kind===4)s[k]=(s[k]||0)+amount;else if(kind===5)s[k]=(s[k]||0)*amount;else if(kind===0)s[k]=amount;};
    if(attr===0)num('hp');else if(attr===5)num('speed');else if(attr===10)num('reload');else if(attr===12)num('range');
    else if(attr===8||attr===9){
      if(kind!==4)return;
      const a=Math.abs(amount),cls=Math.floor(a/256),v=(a%256)*(amount<0?-1:1);
      if(attr===9){
        if(cls===4){if(s.melee_attack>0)s.melee_attack+=v;}
        else if(cls===3){if(s.pierce_attack>0)s.pierce_attack+=v;}
        else s.bonus[cls]=(s.bonus[cls]||0)+v;
      }else if(cls===4)s.melee_armour+=v;
      else if(cls===3)s.pierce_armour+=v;
      else if(has(s.armour_classes,String(cls)))s.armour_classes[cls]+=v;
    }else if(kind===5&&(attr===100||COST_KEY[attr])&&s.cost){
      for(const k of Object.keys(s.cost))if(attr===100||COST_KEY[attr]===k)s.cost[k]*=amount;
    }
  }
  // generic techs (blacksmith, Bloodlines, Thumb Ring, …) the civ has by `age`
  const techsAt=(ref,civName,age)=>{
    const missing=new Set(ref?.civs?.[civName]?.missing_techs||[]);
    return Object.entries(ref?.tech_effects||{}).filter(([id,t])=>(t.age||1)<=age&&!missing.has(Number(id)));
  };
  const statCache=new WeakMap();
  // a unit's stats in `age`: base DAT values + the civ's generic techs by then + its plain civ-bonus steps by then
  function statAt(ref,civName,id,age){
    const base=stat(ref,id);
    if(!base||!ref)return base;
    if(!statCache.has(ref))statCache.set(ref,new Map());
    const cache=statCache.get(ref),key=`${civName}|${id}|${age}`;
    if(cache.has(key))return cache.get(key);
    const s=JSON.parse(JSON.stringify(base));
    s.bonus=s.bonus||{};s.armour_classes=s.armour_classes||{};
    const techs=[];
    for(const [tid,t] of techsAt(ref,civName,age)){
      let hit=false;
      for(const [kind,unit,cls,attr,amount] of t.commands||[])
        if(unit===id||unit===-1&&cls>=0&&cls===base.class){applyCmd(s,kind,attr,amount);hit=true;}
      if(hit)techs.push(Number(tid));
    }
    const steps=cleanSteps(ref,civName,id).filter(st=>stepAge(st)<=age);
    for(const [,attr,kind,amount] of steps)applyCmd(s,kind,attr,amount);
    s.techs=techs;
    cache.set(key,s);
    return s;
  }
  // the civ bonus on a unit counted in `age` (its earliest step by then), with the attributes it changes by then
  function boostAt(ref,civName,id,age){
    const b=ref?.civs?.[civName]?.boosts?.[String(id)];
    if(!b)return null;
    if(!Array.isArray(b.steps))return (b.from_age||1)<=age?b:null;
    const steps=b.steps.filter(st=>stepAge(st)<=age);
    return steps.length?{attrs:[...new Set(steps.map(st=>st[1]))],sources:[...new Set(steps.map(st=>st[4]))]}:null;
  }
  const isUniqueUnit=(ref,l)=>node(ref,'u',l.root)?.type==='UniqueUnit'||buildingOf(ref,l.root)===82;
  const boostOf=(ref,civ,id)=>ref?.civs?.[civ]?.boosts?.[String(id)]||null;
  // keep the first line of each unit class (DAT class: archer, cavalry, cavalry archer, …), then fill up
  // (a unique unit stands for its class over a common line of the same class when both are listed: Mangudai over
  // Cavalry Archer — the civ's own unit is what players expect; APP-16)
  function diverse(ref,rows,count,taken){
    const out=[],seen=new Set((taken||[]).map(r=>stat(ref,r.unit)?.class)),uniq=r=>r.unique===true;
    for(const r of rows){
      const c=stat(ref,r.unit)?.class;
      if(out.length>=count||seen.has(c))continue;
      out.push(uniq(r)?r:rows.find(x=>uniq(x)&&stat(ref,x.unit)?.class===c&&(x.score??1)>=Math.min(0.5,r.score??1))||r);seen.add(c);
    }
    for(const r of rows)if(out.length<count&&!out.includes(r))out.push(r);
    return out;
  }
  const sumPositive=values=>values.filter(v=>v>0).reduce((a,b)=>a+b,0);
  // age: 2 Feudal, 3 Castle, 4 Imperial — only units of that age with the techs and civ bonuses by then;
  // without an age, the final units with base values (the first card). made: their army line root → orders.
  function summary(ref,mine,theirs,age,made){
    if(!ref?.civs?.[mine]||!ref?.civs?.[theirs])return null;
    const at=age!=null;
    const L=civ=>at?linesAt(ref,civ,age):linesOf(ref,civ);
    const S=(civ,id)=>at?statAt(ref,civ,id,age):stat(ref,id);
    const boost=(civ,id)=>at?boostAt(ref,civ,id,age):boostOf(ref,civ,id);
    const P=(a,ca,d,cd)=>pair(ref,a,d,S(ca,a),S(cd,d));
    const myArmy=armyLines(ref,L(mine)),theirArmy=armyLines(ref,L(theirs));
    // my main lines: unique, fully upgraded (for the age) or boosted by my civ
    const mainLines=myArmy.filter(l=>isUniqueUnit(ref,l)||l.status==='full'||boost(mine,l.final));
    const main=mainLines.length?mainLines:myArmy;
    const madeOf=l=>Number(made?.[l.root])||0;
    // threat candidates: their unique units, lines their civ boosts and lines they made; fully upgraded lines
    // only if fewer than three
    let pool=theirArmy.filter(l=>isUniqueUnit(ref,l)||boost(theirs,l.final)||madeOf(l));
    if(pool.length<3)pool=pool.concat(theirArmy.filter(l=>l.status==='full'&&!pool.includes(l)));
    // lines they made at least three of in this age come first (most made first)
    const lead=r=>r.made>=3?r.made:0;
    const threatRows=pool.map(l=>{
      const vs=main.map(m=>({target:m.final,...P(l.final,theirs,m.final,mine)})).sort((x,y)=>y.edge-x.edge);
      return {unit:l.final,root:l.root,unique:isUniqueUnit(ref,l),boost:boost(theirs,l.final),made:madeOf(l),vs,score:sumPositive(vs.map(v=>v.edge))};
    }).sort((x,y)=>lead(y)-lead(x)||Number(y.score>=0.5)-Number(x.score>=0.5)||(y.score>=0.5?y.score-x.score:0)||Number(y.unique)-Number(x.unique)||(y.boost?.attrs.length||0)-(x.boost?.attrs.length||0));
    // lines they made are all kept (knights and light cavalry are both cavalry); the rest one per unit class
    const led=threatRows.filter(r=>lead(r)>0).slice(0,3);
    const threats=led.concat(diverse(ref,threatRows.filter(r=>!led.includes(r)),3-led.length,led));
    const T=threats.map(t=>t.unit);
    // the opponent's strongest answer to one of my units, over all their army lines
    const answer=id=>theirArmy.map(o=>({line:o,...P(o.final,theirs,id,mine)})).sort((x,y)=>y.edge-x.edge)[0]||null;
    // avoid: my main lines the threats beat together, that beat none of them and that the opponent can answer
    const avoidRows=main.map(m=>{
      const by=T.map(u=>({unit:u,...P(u,theirs,m.final,mine)})).filter(p=>p.edge>0).sort((x,y)=>y.edge-x.edge);
      const hitsBack=T.some(u=>P(m.final,mine,u,theirs).edge>0.5);
      return {unit:m.final,root:m.root,by,score:sumPositive(by.map(p=>p.edge)),hitsBack,answer:answer(m.final)};
    }).filter(a=>a.score>=1&&!a.hitsBack&&a.answer&&a.answer.edge>=0.5).sort((x,y)=>y.score-x.score);
    const avoid=diverse(ref,avoidRows,2);
    const avoided=new Set(avoid.map(a=>a.root));
    // recommend: my lines that beat at least one threat, fully upgraded first, then how well they beat the threats
    // minus how well the opponent can answer them (a missing counter upgrade on their side helps)
    const recommend=myArmy.filter(m=>!avoided.has(m.root)).map(m=>{
      const vs=T.map(u=>({target:u,...P(m.final,mine,u,theirs)})).sort((x,y)=>y.edge-x.edge);
      const neg=vs.filter(v=>v.edge<0).reduce((a,v)=>a+v.edge,0),ans=answer(m.final);
      return {unit:m.final,root:m.root,full:m.status==='full',vs,beats:sumPositive(vs.map(v=>v.edge)),answer:ans,score:sumPositive(vs.map(v=>v.edge))+neg/2-Math.max(0,ans?.edge||0)/2};
    }).filter(r=>r.beats>=0.5).sort((x,y)=>Number(y.full)-Number(x.full)||y.score-x.score).slice(0,3);
    // gaps: their missing core lines, missing final upgrades, missing key techs (those that exist by the age)
    const inAge=(kind,id)=>!at||nodeAge(ref,kind,id)<=age;
    const theirLines=new Map(L(theirs).map(l=>[l.root,l]));
    const missingLines=CORE_LINES.filter(r=>inAge('u',r)&&(!theirLines.has(r)||theirLines.get(r).status==='none'));
    const missingTops=[...theirLines.values()].filter(l=>l.status==='partial'&&!NON_COMBAT.has(l.root)).map(l=>l.top);
    const missingKey=KEY_TECHS.filter(t=>inAge('t',t)&&(ref.civs[theirs].missing_techs||[]).includes(t));
    const smith=missingTechs(ref,theirs,'blacksmith').filter(t=>inAge('t',t)&&!missingKey.includes(t));
    return {age:at?age:null,threats,avoid,recommend,myArmy,theirArmy,gaps:{lines:missingLines,tops:missingTops,techs:[...missingKey,...smith]}};
  }
  const parts=(ref,h)=>h.parts.map(p=>`${className(ref,p.cls)} ${p.amount}`).join(', ');
  const civLabel=(ref,name)=>english()?name:(global.SSAPOCivNames&&global.SSAPOCivNames[name])||ref?.civs?.[name]?.name_ko||name;
  const iconSrc=(ref,kind,id)=>{const n=node(ref,kind,id);return n?.icon!=null?`assets/${kind==='u'?'units':'techs'}/${n.icon}.png`:null;};
  function statsLine(ref,id,s){
    s=s||ref?.unit_stats?.[String(id)];
    if(!s)return '';
    const r=v=>Math.round(v*10)/10;
    const attack=s.pierce_attack>s.melee_attack?message("원거리 공격 {0}","Ranged attack {0}",r(s.pierce_attack)):message("근접 공격 {0}","Melee attack {0}",r(s.melee_attack));
    return message("체력 {0} · {1} · 방어 {2}/{3}","HP {0} · {1} · Armor {2}/{3}",r(s.hp),attack,r(s.melee_armour),r(s.pierce_armour));
  }
  // One unit or tech as an icon; its name and evidence are in the tooltip (data-tip, shown on hover or tap).
  // label: the short name next to the icon (summary card); crossed: the civ lacks it.
  function icon(ref,kind,id,opts={}){
    const name=kind==='u'?unitName(ref,id):techName(ref,id),tip=opts.tip||name,src=iconSrc(ref,kind,id);
    const cls=`mu${opts.crossed?' mu-x':''}${opts.side?` mu-${opts.side}`:''}`;
    // noTip: the icon sits inside a row that carries the tooltip, so it is not focusable on its own
    return (opts.noTip?`<span class="${cls}" aria-hidden="true">`:`<span class="${cls}" tabindex="0" role="img" aria-label="${esc(tip)}" data-tip="${esc(tip)}">`)
      +(src?`<img src="${src}" alt="" loading="lazy">`:`<span class="mu-fallback">${esc(name.slice(0,2))}</span>`)
      +(opts.label?`<span class="mu-label">${esc(name)}</span>`:'')+'</span>';
  }
  const times=edge=>{const r=Math.pow(2,edge);return r>=10?"10+":r.toFixed(1);};
  const pairFigure=p=>`×${times(p.edge)}`;
  const sec=v=>message("{0}초","{0}s",Math.round(v*10)/10);
  const sideLabel=side=>side==='mine'?L('내','My'):L('상대','Opponent');
  const other=side=>side==='mine'?'theirs':'mine';
  // Korean particle by the last syllable's final consonant: josa('미늘창병','은','는') → '은'
  const josa=(word,withFinal,without)=>{const c=String(word).trim().slice(-1).charCodeAt(0);return c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28?withFinal:without;};
  const sided=(ref,id,side)=>`${sideLabel(side)} ${unitName(ref,id)}`;
  // one line per bonus class: why the attacker's bonus lands on this target
  function whyLines(ref,a,d,p,sideA){
    const D=sided(ref,d,other(sideA)),A=sided(ref,a,sideA);
    return p.bonus.parts.map(x=>message("왜: {0}{1} '{2}' 방어 클래스를 가짐 → {3}의 추가 피해 +{4} 적용","Why: {0} has the ‘{2}’ armor class → {3} deals +{4} bonus damage",D,josa(unitName(ref,d),'은','는'),className(ref,x.cls),A,x.amount));
  }
  function pairTip(ref,a,d,p,sideA){
    return [`${sided(ref,a,sideA)} → ${sided(ref,d,other(sideA))}`,
      message("타격당 피해 {0}{1} · 받는 피해 {2}","Damage per hit {0}{1} · Damage taken {2}",Math.round(p.dealt*10)/10,p.bonus.parts.length?message(" (추가 피해 {0} 포함)"," (includes {0} bonus damage)",parts(ref,p.bonus)):'',Math.round(p.taken*10)/10),
      ...whyLines(ref,a,d,p,sideA),
      message("1:1로 잡는 시간: {0} {1} · {2} {3}{4}","1v1 time to kill: {0} {1} · {2} {3}{4}",unitName(ref,a),sec(p.aKills),unitName(ref,d),sec(p.dKills),p.approach?message(" (근접 쪽 접근 {0} 포함)"," (includes {0} for melee to close the gap)",sec(p.approach)):''),
      message("비용 {0} · {1} → 같은 자원이면 {2} 쪽이 ×{3} 유리","Cost {0} vs {1} · Equal-resource 1v1 score: {2} ×{3}",Math.round(p.costA),Math.round(p.costD),sideLabel(sideA),times(p.edge))].join('\n');
  }
  // a horizontal sword, point to the right; .mc-sword-left mirrors it so the point faces the unit being hit
  const SWORD='<svg class="mc-sword" viewBox="0 0 52 16" aria-hidden="true"><rect x="1" y="6.4" width="7" height="3.2" rx="1" fill="#6b4f2e"/><circle cx="2" cy="8" r="2.3" fill="#b8913f"/><rect x="8" y="2" width="3.2" height="12" rx="1" fill="#b8913f"/><path d="M11.2 5.9H42L50.5 8 42 10.1H11.2Z" fill="#dfe5ea" stroke="#5f6b76" stroke-width=".9" stroke-linejoin="round"/><path d="M12 8H43" stroke="#9aa6b1" stroke-width=".7"/></svg>';
  const bonusOf=p=>Math.round((p.bonus?.total||0)*10)/10;
  // the figure on the sword: how much the same resources favour the attacker (the per-hit bonus alone
  // understates units that win on base stats, e.g. Ghulam +6 against archers yet ×10+)
  const swordFigure=p=>`×${times(p.edge)}`;
  // [subject icon] sword [other icon]; pointLeft: the other unit hits the subject
  function pairVisual(ref,subject,subjectSide,otherUnit,p,pointLeft){
    const big=(id,side)=>icon(ref,'u',id,{side,noTip:true});
    return `<span class="mc-pair">${big(subject,subjectSide)}<span class="mc-hit${pointLeft?' mc-hit-left':''}"><b>${esc(swordFigure(p))}</b>${SWORD}</span>${big(otherUnit,other(subjectSide))}</span>`;
  }
  // one plain sentence for a pair: the bonus when there is one, otherwise how much the same resources favour it
  function pairSentence(ref,p){
    const top=p.bonus.parts[0];
    return bonusOf(p)>0?message("한 대당 +{0} 추가 피해({1})","+{0} damage per hit ({1})",bonusOf(p),className(ref,top.cls)):message("같은 자원이면 {0}배 유리","×{0} edge in the equal-resource model",times(p.edge));
  }
  const boostPhrase=(b,civ)=>b?message("{0} 보너스로 {1} 강화{2}","{0} bonuses improve {1}{2}",civ,[...new Set(b.attrs.map(a=>(english()?ATTR_EN[a]:ATTR_KO[a])).filter(Boolean))].join('·'),b.sources.includes('unique')?L('(성 연구 포함)'," (includes Castle technologies)"):''):'';
  // badge: a short note after the name (e.g. how many the opponent made in this age)
  function line(cls,visual,name,why,tip,badge){
    return `<div class="mc-line ${cls}" tabindex="0" role="button" aria-label="${esc(name+(badge?` (${badge})`:'')+' — '+why)}" data-tip="${esc(tip)}">${visual}<span class="mc-text"><b class="mc-name">${esc(name)}${badge?` <span class="mc-made">${esc(badge)}</span>`:''}</b><span class="mc-why">${esc(why)}</span></span></div>`;
  }
  function unitTip(ref,id,side,rows,extra,s){
    const out=[sided(ref,id,side),statsLine(ref,id,s)];
    for(const r of rows||[])if(r.edge>0)out.push(`→ ${sided(ref,r.target,other(side))} ${pairFigure(r)}`);
    return out.concat(extra||[]).filter(Boolean).join('\n');
  }
  const boostText=b=>b?message("문명 보너스: {0}{1}","Civilization bonuses: {0}{1}",[...new Set(b.attrs.map(a=>(english()?ATTR_EN[a]:ATTR_KO[a])).filter(Boolean))].join('·'),b.sources.includes('unique')?L(' (성 연구 포함)'," (includes Castle technologies)"):''):'';
  function answerText(ref,ans){
    if(!ans)return '';
    const l=ans.line,missing=l.status==='partial'?message(" — 상대 {0} 없음"," — opponent lacks {0}",unitName(ref,l.top)):'';
    return message("상대의 가장 강한 대응: {0} {1}{2}","Strongest opponent counter: {0} {1}{2}",unitName(ref,l.final),ans.edge>0?pairFigure(ans):L('(불리)',"(at a disadvantage)"),missing);
  }
  // APP-20: every card section carries a stable id and is drawn in every match (a reason line when empty)
  function section(cls,mark,title,body){
    return `<section class="mc-sec ${cls}" data-section="${cls}"><h4 class="mc-title"><span class="mc-icon" aria-hidden="true">${mark}</span>${esc(title)}</h4>${body}</section>`;
  }
  // one age's four rows (avoid, threats, answers, gaps) and its folded details
  const noneP=text=>`<p class="mc-none">${esc(text)}</p>`;
  // the four rows and the folded details of one age with one reason line each (no table, unknown civ …)
  function emptyAgeRows(age,text){
    return section('mc-avoid','!',L('피해야 할 병력 구성',"Compositions to avoid"),noneP(text))+section('mc-threat','▲',L('상대 핵심 위협',"Key opponent threats"),noneP(text))
      +section('mc-counter','✓',L('추천 대응',"Recommended responses"),noneP(text))+section('mc-gap','i',L('상대 기술적 빈틈',"Opponent tech gaps"),noneP(text))
      +message("<details class=\"matchup-more mc-agemore\" data-section=\"mc-calc\"><summary>자세히 — {0}시대 계산에 넣은 것</summary>{1}</details>","<details class=\"matchup-more mc-agemore\" data-section=\"mc-calc\"><summary>{0} model assumptions</summary>{1}</details>",ageLabel(age),noneP(text));
  }
  function compositionAnswers(ref,mine,theirs,age,summary){
    const threats=summary.threats.filter(t=>t.made>=3);
    if(!threats.length)return [];
    const candidates=summary.myArmy.map(({final:unit})=>({unit,matchups:threats.map(t=>
      pair(ref,unit,t.unit,statAt(ref,mine,unit,age),statAt(ref,theirs,t.unit,age)))}));
    const describe=(candidate,targets)=>({unit:candidate.unit,targets,
      risks:threats.filter((_,j)=>candidate.matchups[j].edge<=-0.5),
      evidence:threats.map((t,j)=>({target:t.unit,...candidate.matchups[j]}))});
    const answers=new Map();
    for(const [i,threat] of threats.entries()){
      // First find a good answer to this unit, then favor answers with fewer bad matchups in its support.
      const score=({matchups})=>Math.min(2,matchups[i].edge)+matchups.reduce((n,p,j)=>
        j===i?n:n+Math.max(-2,Math.min(1,p.edge))/2,0);
      const best=candidates.filter(c=>c.matchups[i].edge>=0.5).sort((a,b)=>score(b)-score(a))[0];
      if(!best)continue;
      if(!answers.has(best.unit))answers.set(best.unit,describe(best,[]));
      answers.get(best.unit).targets.push(threat);
    }
    // If one answer covers the mix, show a stronger but riskier option for the main threat on its own.
    if(answers.size===1){
      const mixed=[...answers.values()][0];
      const specialist=candidates.filter(c=>c.matchups[0].edge>=Math.max(0.5,mixed.evidence[0].edge+0.5)
        &&c.matchups.slice(1).some(p=>p.edge<=-0.5)).sort((a,b)=>b.matchups[0].edge-a.matchups[0].edge)[0];
      if(specialist)answers.set(specialist.unit,describe(specialist,[threats[0]]));
    }
    return [...answers.values()];
  }
  function agePanel(ref,mine,theirs,age,s,answers){
    if(!s)return emptyAgeRows(age,L('이 시대 계산에 필요한 기술표가 없어요',"No tech tree data for this age"));
    const them=civLabel(ref,theirs),me=civLabel(ref,mine);
    const S=(civ,id)=>statAt(ref,civ,id,age);
    const none=text=>`<p class="mc-none">${esc(text)}</p>`;
    const list=rows=>`<div class="mc-lines">${rows.join('')}</div>`;
    // avoid: my line, hit by their threat (the sword points at my unit)
    const avoid=s.avoid.length?list(s.avoid.map(a=>{
      const p=a.by[0],t=unitName(ref,p.unit);
      const why=message('{0} {1}{2} {3}','{0} {1}: {3}',them,t,josa(t,'이','가'),pairSentence(ref,p));
      return line('',pairVisual(ref,a.unit,'mine',p.unit,p,true),message("{0}만 모으기","Mass only {0}",unitName(ref,a.unit)),why,
        [pairTip(ref,p.unit,a.unit,p,'theirs'),...a.by.slice(1).map(q=>message("또: 상대 {0} {1}","Also: opponent {0} {1}",unitName(ref,q.unit),pairFigure(q))),answerText(ref,a.answer)].filter(Boolean).join('\n'));
    })):none(L('상대 핵심 병종이 함께 앞서는 내 계열 없음',"No unit line is vulnerable to several main threats"));
    // threats: their unit hitting the line of mine it beats most; the ones they made carry a badge
    const threats=s.threats.length?list(s.threats.map(t=>{
      const best=t.vs[0],won=best&&best.edge>0,name=unitName(ref,t.unit);
      const why=[t.boost?boostPhrase(t.boost,them):t.unique?message("{0} 고유 유닛","{0} unique unit",them):'',won?message("내 {0}에 {1}","Against your {0}: {1}",unitName(ref,best.target),pairSentence(ref,best)):''].filter(Boolean).join(' · ');
      const visual=won?pairVisual(ref,t.unit,'theirs',best.target,best,false):`<span class="mc-pair">${icon(ref,'u',t.unit,{side:'theirs',noTip:true})}</span>`;
      const badge=t.made?message("상대가 실제로 뽑음 ×{0}","Opponent production orders ×{0}",t.made):'';
      return line('',visual,name,why||(t.made?L('이 시대에 상대가 만든 병종',"Ordered by the opponent in this age"):L('완전 승급 계열',"Fully upgraded unit line")),[won?pairTip(ref,t.unit,best.target,best,'theirs'):unitTip(ref,t.unit,'theirs',[],[],S(theirs,t.unit)),t.unique?L('고유 유닛',"Unique unit"):'',boostText(t.boost),
        t.made?message("상대가 이 시대에 이 계열 생산 명령 {0}기 (명령 기준 — 취소·자원 부족·생존은 리플에 없음)","Opponent ordered {0} from this line in this age. Orders do not show cancellations, affordability or survivors.",t.made):''].filter(Boolean).join('\n'),badge);
    })):none(L('뚜렷한 것 없음',"No clear threat"));
    const names=threats=>threats.map(t=>unitName(ref,t.unit)).join('·');
    const recommend=answers.length?list(answers.map(r=>{
      const when=r.targets.length>1?message("상대가 {0} 조합으로 가면 섞어볼 만해요.","Consider mixing this in against a composition of {0}.",names(r.targets)):
        message("상대가 {0} 위주로 낼 때 섞어볼 만해요.","Consider mixing this in when the opponent relies on {0}.",names(r.targets));
      const caution=r.risks.length?message(" {0}도 많으면 이 병종만 늘리기엔 불리해요."," Risky to mass if the opponent also has many {0}.",names(r.risks)):'';
      const evidence=r.evidence.map(p=>p.edge>=0?pairTip(ref,r.unit,p.target,p,'mine'):
        pairTip(ref,p.target,r.unit,pair(ref,p.target,r.unit,S(theirs,p.target),S(mine,r.unit)),'theirs'));
      return line('',`<span class="mc-pair">${icon(ref,'u',r.unit,{side:'mine',noTip:true})}</span>`,
        unitName(ref,r.unit),when+caution,evidence.join('\n\n'));
    })):none(s.threats.some(t=>t.made>=3)?L('기록된 주력에 뚜렷하게 앞서는 병종을 찾지 못했어요',"No clear answer to the recorded main units"):L('이 시대에 상대 주력을 판단할 생산 명령이 부족해요',"Too few opponent orders to identify a main unit line in this age"));
    const calcAnswers=answers.length?`<p class="compact-note">${L("추천은 상대 생산 명령이 많은 계열을 최대 3개 골라 각각 1:1로 비교했어요. 같은 자원을 썼을 때의 추정치예요.","The model compares equal-resource 1v1 matchups against up to three of the opponent’s most ordered unit lines.")}</p>${list(answers.map(r=>{
      const pairs=r.evidence.filter(p=>Math.abs(p.edge)>=0.5);
      return `<p class="mc-none"><b>${esc(unitName(ref,r.unit))}</b> · ${pairs.map(p=>
        message("{0} 상대로 {1}배 {2}","{2} by ×{1} against {0}",esc(unitName(ref,p.target)),esc(times(Math.abs(p.edge))),p.edge>0?L('유리',"Ahead"):L('불리',"Behind"))).join(' · ')}</p>`;
    }))}`:'';
    // gaps: icon + words, at most four; the rest behind one more chip; army lines first, key techs, siege last
    const g=s.gaps,siege=id=>buildingOf(ref,id)===49;
    const lineItems=[...g.lines.map(r=>['u',r,message("{0} 계열 없음","No {0} line",unitName(ref,r))]),...g.tops.map(id=>['u',id,message("{0} 없음","No {0}",unitName(ref,id))])];
    const items=[...lineItems.filter(x=>!siege(x[1])),...g.techs.map(t=>['t',t,message("{0} 없음","No {0}",techName(ref,t))]),...lineItems.filter(x=>siege(x[1]))];
    const chip=([kind,id,text])=>`<span class="mc-gapchip" tabindex="0" data-tip="${esc(`${them}: ${text}`)}">${icon(ref,kind,id,{side:'theirs',noTip:true})}<span>${esc(text)}</span></span>`;
    const rest=items.slice(4);
    const gaps=items.length?`<div class="mc-gaps">${items.slice(0,4).map(chip).join('')}${rest.length?message("<span class=\"mc-gapchip mc-more\" tabindex=\"0\" data-tip=\"{0}\">외 {1}개</span>","<span class=\"mc-gapchip mc-more\" tabindex=\"0\" data-tip=\"{0}\">{1} more</span>",esc(rest.map(x=>x[2]).join('\n')),rest.length):''}</div>`:none(L('이 시대 주요 계열·기술 결손 없음',"No major line or technology gaps in this age"));
    // details: what this age's numbers include, per side
    const units=(civ,side,army)=>`<span class="mu-chain">${army.map(l=>icon(ref,'u',l.final,{side,tip:[sided(ref,l.final,side),statsLine(ref,l.final,S(civ,l.final)),boostText(boostAt(ref,civ,l.final,age))].filter(Boolean).join('\n')})).join('')}</span>`;
    const techs=(civ,side)=>{
      const have=techsAt(ref,civ,age).map(([id])=>Number(id));
      const lack=Object.entries(ref.tech_effects||{}).filter(([id,t])=>(t.age||1)<=age&&!have.includes(Number(id))).map(([id])=>Number(id));
      return `<span class="mu-chain">${have.map(id=>icon(ref,'t',id,{side,tip:message("{0}: {1} (계산에 넣음)","{0}: {1} (included)",sideLabel(side),techName(ref,id))})).join('')}${lack.map(id=>icon(ref,'t',id,{side,crossed:true,tip:message("{0}: {1} 없음","{0}: lacks {1}",sideLabel(side),techName(ref,id))})).join('')}</span>`;
    };
    const row=(label,a,b)=>`<tr><th scope="row">${esc(label)}</th><td>${a}</td><td>${b}</td></tr>`;
    const details=message("<details class=\"matchup-more mc-agemore\" data-section=\"mc-calc\"><summary>자세히 — {0}시대 계산에 넣은 것</summary><div class=\"table-scroll\"><table class=\"timeline matchup-table matchup-grid\"><thead><tr><th scope=\"col\"></th><th scope=\"col\">나 · {1}</th><th scope=\"col\">상대 · {2}</th></tr></thead><tbody>","<details class=\"matchup-more mc-agemore\" data-section=\"mc-calc\"><summary>{0} model assumptions</summary><div class=\"table-scroll\"><table class=\"timeline matchup-table matchup-grid\"><thead><tr><th scope=\"col\"></th><th scope=\"col\">Me · {1}</th><th scope=\"col\">Opponent · {2}</th></tr></thead><tbody>",ageLabel(age),esc(me),esc(them))
      +row(L('유닛',"Units"),units(mine,'mine',s.myArmy),units(theirs,'theirs',s.theirArmy))+row(L('업그레이드',"Upgrades"),techs(mine,'mine'),techs(theirs,'theirs'))+'</tbody></table></div>'
      +L('<p class="compact-note">유닛 = 이 시대에 만들 수 있는 계열의 가장 높은 단계(공성·수도사 제외). 업그레이드 = 이 시대까지 연구할 수 있는 대장간·혈통·사육술·엄지 반지·파르티아 병법·종자·화학 중 그 문명에 있는 것, 모두 했다고 봄. 아이콘을 누르면 그 시대 수치.</p>',"<p class=\"compact-note\">The model uses each unit line’s highest available tier in this age, excluding siege and monks. It assumes all available Blacksmith upgrades, Bloodlines, Husbandry, Thumb Ring, Parthian Tactics, Squires and Chemistry. Select an icon for stats.</p>")
      +calcAnswers+'</details>';
    return section('mc-avoid','!',L('피해야 할 병력 구성',"Compositions to avoid"),avoid)+section('mc-threat','▲',L('상대 핵심 위협',"Key opponent threats"),threats)
      +section('mc-counter','✓',L('추천 대응',"Recommended responses"),recommend)+section('mc-gap','i',L('상대 기술적 빈틈',"Opponent tech gaps"),gaps)+details;
  }
  // the opponent's production orders per age (English unit names) → their line root → orders
  function madeByRoot(ref,civName,labels){
    if(!labels)return null;
    // one name can belong to several unit ids (a unit and its regional copy), so match any of them
    const byName=new Map();
    for(const [k,n] of Object.entries(ref?.nodes||{}))if(k[0]==='u'){if(!byName.has(n.name))byName.set(n.name,[]);byName.get(n.name).push(Number(k.slice(1)));}
    const lines=ref?.civs?.[civName]?.lines||[],out={};
    for(const [label,n] of Object.entries(labels)){
      const ids=byName.get(label)||[],chain=lines.find(c=>ids.some(id=>c.includes(id)));
      if(chain)out[chain[0]]=(out[chain[0]]||0)+n;
    }
    return out;
  }
  // ── actual armies (APP-17): both sides' production and research commands (full_timeline), side by side ──
  // Commands, not units: a queue command may be cancelled or fail for resources; deaths and survivors are not
  // in the replay. One click on a train button queues one unit, so quick repeated clicks (0.2–0.4 s apart on the
  // same buildings in the raw replay) are kept; only exact repeats (same name and amount within 0.05 s) count once.
  // A tech is researched once, so research clicks of the same tech within 5 s are one command; a later repeat
  // means the earlier one was cancelled, and the start of the last burst counts.
  const ATTACK_TECHS=new Set([67,68,75,199,200,201]); // Forging, Iron Casting, Blast Furnace, Fletching, Bodkin Arrow, Bracer
  const ARMOUR_TECHS=new Set([74,76,77,80,81,82,211,212,219]);
  const AGE_LABELS=new Set(['Feudal Age','Castle Age','Imperial Age']);
  const UP_GROUPS=[['smith','대장간'],['line','계열 업그레이드'],['mil','군사 기술'],['eco','경제·기타']];
  const mmss=s=>{s=Math.max(0,Math.round(s));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
  const minute=s=>message("{0}분","{0} min",Math.floor(s/60));
  const nameCache=new WeakMap();
  function nameIndex(ref){
    if(nameCache.has(ref))return nameCache.get(ref);
    const by=new Map();
    for(const [k,n] of Object.entries(ref?.nodes||{})){if(!by.has(n.name))by.set(n.name,[]);by.get(n.name).push(k);}
    // queue commands name the packed trebuchet "Trebuchet"
    for(const [alias,name] of [['Trebuchet','Trebuchet (Packed)']])if(!by.has(alias)&&by.has(name))by.set(alias,by.get(name));
    nameCache.set(ref,by);
    return by;
  }
  function cleanQueue(ev){
    const out=[];let dup=0,cancel=0;
    for(const e of ev||[]){
      if(e[1]!=='Q')continue;
      if(!(e[3]>0)){if(e[3]<0)cancel+=-e[3];continue;}
      let seen=false;
      for(let i=out.length-1;i>=0&&e[0]-out[i][0]<=0.05;i--)if(out[i][2]===e[2]&&out[i][3]===e[3])seen=true;
      if(seen){dup++;continue;}
      out.push(e);
    }
    return {list:out,dup,cancel};
  }
  function cleanResearch(ref,civName,ev){
    const by=new Map(),idx=nameIndex(ref),lines=ref?.civs?.[civName]?.lines||[];
    for(const e of ev||[]){
      if(e[1]!=='R'||AGE_LABELS.has(e[2]))continue;
      const r=by.get(e[2]);
      if(!r){by.set(e[2],{label:e[2],at:e[0],first:e[0],last:e[0],commands:1,bursts:1});continue;}
      r.commands++;
      if(e[0]-r.last>5){r.bursts++;r.at=e[0];}
      r.last=e[0];
    }
    const inLines=id=>lines.some(c=>c.indexOf(id)>0);
    return [...by.values()].map(r=>{
      const keys=idx.get(r.label)||[];
      const u=keys.filter(k=>k[0]==='u').map(k=>Number(k.slice(1))).find(inLines);
      if(u!=null)return {...r,kind:'u',id:u,group:'line'};
      const t=keys.find(k=>k[0]==='t'),id=t?Number(t.slice(1)):null,n=t?ref.nodes[t]:null;
      const group=!n?'eco':n.building===103?'smith':ref.tech_effects?.[String(id)]||KEY_TECHS.includes(id)||n.type==='UniqueTech'?'mil':'eco';
      return {...r,kind:t?'t':null,id,group};
    }).sort((x,y)=>x.at-y.at);
  }
  // a side's state at T: age reached, techs and line upgrades commanded by then, unique techs by their age
  function sideState(ref,res,reach,T){
    const age=[4,3,2].find(a=>reach?.[a]!=null&&reach[a]<=T)||1;
    const done=res.filter(r=>r.at<=T);
    const techs=new Set(done.filter(r=>r.kind==='t').map(r=>r.id));
    const uniqueAges=new Set(done.filter(r=>r.kind==='t'&&node(ref,'t',r.id)?.type==='UniqueTech').map(r=>Math.max(3,node(ref,'t',r.id).age||3)));
    return {T,age,techs,uniqueAges,ups:new Set(done.filter(r=>r.kind==='u').map(r=>r.id))};
  }
  const unitAt=(chain,st)=>{let u=chain[0];for(const id of chain.slice(1))if(st.ups.has(id))u=id;return u;};
  // stats with only what the side actually commanded: generic techs it researched, its civ bonus steps by the
  // age it had reached, and unique-tech steps only when it researched its unique tech of that age
  function statActual(ref,civName,id,st){
    const base=stat(ref,id);
    if(!base)return null;
    const s=JSON.parse(JSON.stringify(base));
    s.bonus=s.bonus||{};s.armour_classes=s.armour_classes||{};
    const applied=[];
    for(const [tid,t] of Object.entries(ref.tech_effects||{})){
      if(!st.techs.has(Number(tid)))continue;
      let hit=false;
      for(const [kind,unit,cls,attr,amount] of t.commands||[])
        if(unit===id||unit===-1&&cls>=0&&cls===base.class){applyCmd(s,kind,attr,amount);hit=true;}
      if(hit)applied.push(Number(tid));
    }
    const steps=cleanSteps(ref,civName,id).filter(x=>x[4]==='unique'?st.uniqueAges.has(stepAge(x)):x[0]<=st.age);
    for(const [,attr,kind,amount] of steps)applyCmd(s,kind,attr,amount);
    s.techs=applied;s.civSteps=steps.length;
    return s;
  }
  // production commands in [from, to): army lines (root → count) and villagers
  function produced(ref,civName,list,from,to){
    const idx=nameIndex(ref),lines=ref?.civs?.[civName]?.lines||[],rows=new Map();
    let vill=0;
    for(const e of list){
      if(e[0]<from||e[0]>=to)continue;
      if(e[2]==='Villager'){vill+=e[3];continue;}
      const ids=(idx.get(e[2])||[]).filter(k=>k[0]==='u').map(k=>Number(k.slice(1)));
      const chain=lines.find(c=>ids.some(id=>c.includes(id)))||null,key=chain?chain[0]:e[2];
      const r=rows.get(key)||{root:chain?chain[0]:null,chain,label:e[2],n:0,first:e[0]};
      r.n+=e[3];r.last=e[2];rows.set(key,r);
    }
    return {rows:[...rows.values()].sort((a,b)=>b.n-a.n||a.first-b.first),vill};
  }
  const isArmyRow=(ref,r)=>r.root!=null&&!NON_COMBAT.has(r.root)&&buildingOf(ref,r.root)!==49;
  // a side's main army lines: at least 3 commands and at least a quarter of its biggest line, two at most
  const mainRows=(ref,p)=>{const army=p.rows.filter(r=>isArmyRow(ref,r)),top=army[0]?.n||0;return army.filter(r=>r.n>=3&&r.n>=top/4).slice(0,2);};
  const armyCount=(ref,p)=>p.rows.filter(r=>isArmyRow(ref,r)).reduce((a,r)=>a+r.n,0);
  // each side's own window for an age (Dark Age orders count with Feudal); 'all' = the whole match
  function windowOf(reach,dur,age){
    if(age==='all')return [0,dur];
    const from=age===2?0:reach?.[age];
    if(from==null||from>=dur)return null;
    const next=[3,4,5].filter(a=>a>age).map(a=>reach?.[a]).find(v=>v!=null);
    return [from,Math.min(dur,next??dur)];
  }
  // everything the card needs from both timelines (null when the match has no usable timeline)
  function armyModel(ref,civs,army){
    if(!army||!ref?.civs?.[civs[0]]||!ref?.civs?.[civs[1]])return null;
    const dur=Number(army.dur);
    if(!(dur>0))return null;
    const sides=['mine','theirs'].map((k,i)=>{
      const q=cleanQueue(army.ev?.[k]);
      return {key:k,civ:civs[i],reach:army.reach?.[k]||{},queue:q.list,dup:q.dup,cancel:q.cancel,res:cleanResearch(ref,civs[i],army.ev?.[k]),
        builds:(army.ev?.[k]||[]).filter(e=>e[1]==='B').map(e=>e[0])};
    });
    if(!sides.some(s=>s.queue.length||s.res.length))return null;
    return {dur,sides};
  }
  // one line pair: my line against theirs at each side's own time, with what each had commanded by then
  function linePair(ref,M,mine,theirs,tm,tt){
    const [a,b]=M.sides,sa=sideState(ref,a.res,a.reach,tm),sb=sideState(ref,b.res,b.reach,tt);
    const u=unitAt(mine.chain,sa),v=unitAt(theirs.chain,sb),SU=statActual(ref,a.civ,u,sa),SV=statActual(ref,b.civ,v,sb);
    const p=pair(ref,u,v,SU,SV),q=pair(ref,v,u,SV,SU);
    return {u,v,SU,SV,p,q,mine,theirs,tm,tt};
  }
  function ageView(ref,M,age){
    const [a,b]=M.sides,wa=windowOf(a.reach,M.dur,age),wb=windowOf(b.reach,M.dur,age);
    const pa=wa?produced(ref,a.civ,a.queue,wa[0],wa[1]):null,pb=wb?produced(ref,b.civ,b.queue,wb[0],wb[1]):null;
    const ra=wa?a.res.filter(r=>r.at>=wa[0]&&r.at<wa[1]):[],rb=wb?b.res.filter(r=>r.at>=wb[0]&&r.at<wb[1]):[];
    const pairs=[];
    if(pa&&pb){
      const ma=mainRows(ref,pa),mb=mainRows(ref,pb);
      for(const x of ma)for(const y of mb)pairs.push(linePair(ref,M,x,y,wa[1],wb[1]));
      pairs.sort((x,y)=>y.mine.n*y.theirs.n-x.mine.n*x.theirs.n);
    }
    return {age,wa,wb,pa,pb,ra,rb,pairs:pairs.slice(0,4)};
  }
  // ── APP-19: one side had (almost) no army in an age ──
  // Military = every production command except villagers, trade carts/cogs, fishing and transport ships and monks
  // (monks and missionaries do not hold a fight on their own); siege, petards and warships count.
  const NON_MIL=new Set(['Villager','Trade Cart','Trade Cog','Fishing Ship','Transport Ship','Monk','Missionary']);
  const NON_MIL_ROOTS=new Set([125,128,17,13,545]);
  const isMil=r=>!NON_MIL.has(r.label)&&!NON_MIL_ROOTS.has(r.root);
  const milRows=p=>p.rows.filter(isMil);
  const milCount=p=>milRows(p).reduce((a,r)=>a+r.n,0);
  // thresholds: "few" = 2 commands or fewer; a side lacks an army when the other made 5 or more and it made
  // 2 or fewer, or under a quarter of that while still 10 or fewer (too few to be an army; 53 against 345 is two
  // armies and keeps the line comparison); both sides "few" counts when the age lasted 2 minutes or more
  const GAP={few:2,many:5,ratio:0.25,small:10,minSpan:120};
  function armyGap(V){
    if(!V.pa||!V.pb)return null;
    const n=[milCount(V.pa),milCount(V.pb)],span=[V.wa[1]-V.wa[0],V.wb[1]-V.wb[0]];
    const lacks=(x,y,t)=>t>=GAP.minSpan&&y>=GAP.many&&(x<=GAP.few||x<y*GAP.ratio&&x<=GAP.small);
    const kind=lacks(n[0],n[1],span[0])?'mine':lacks(n[1],n[0],span[1])?'theirs':n[0]<=GAP.few&&n[1]<=GAP.few&&Math.min(...span)>=GAP.minSpan?'both':null;
    if(!kind)return null;
    const vill=[V.pa.vill,V.pb.vill],share=n.map((x,i)=>x+vill[i]?x/(x+vill[i]):0),perMin=n.map((x,i)=>span[i]>0?x/(span[i]/60):0);
    return {kind,n,few:kind==='both'||n[kind==='mine'?0:1]<=GAP.few,share,perMin,span};
  }
  // a line is named by the unit its latest command named (Light Cavalry commands → 경기병), else by its root
  const rowName=(ref,r)=>{if(r.root==null)return r.label;const id=(r.chain||[]).find(u=>node(ref,'u',u)?.name===r.last);return unitName(ref,id??r.root);};
  const milList=(ref,p,k=3)=>milRows(p).slice(0,k).map(r=>`${rowName(ref,r)} ${r.n}`).join('·');
  // the opponent's (or my) army in a window: first military command and the busiest 5-minute band
  function milTiming(queue,win){
    const ev=queue.filter(e=>e[0]>=win[0]&&e[0]<win[1]&&!NON_MIL.has(e[2]));
    if(!ev.length)return null;
    const band=new Map();
    for(const e of ev){const f=Math.floor(e[0]/300)*300;band.set(f,(band.get(f)||0)+e[3]);}
    const peak=[...band.entries()].sort((x,y)=>y[1]-x[1]||x[0]-y[0])[0];
    return {first:ev[0][0],peak:{from:peak[0],to:Math.min(win[1],peak[0]+300),n:peak[1]},bands:band.size};
  }
  // the card header's 흐름 when the decided age had an army gap: counts first, then where my production went
  // (the age tab's box carries the full sentence, so this one adds rather than repeats)
  function gapFlow(ref,M,V,g,result){
    const ageKo=ageLabel(V.age),count=message("{0}시대 군사 생산 명령은 나 {1} · 상대 {2}","{0} Age military orders: me {1} · opponent {2}",ageKo,g.n[0],g.n[1]);
    if(g.kind==='both')return message("{0}시대엔 양쪽 모두 병력이 거의 없었어요(군사 생산 명령 나 {1} · 상대 {2}).","Neither side ordered much military in {0} Age (me {1} · opponent {2}).",ageKo,g.n[0],g.n[1]);
    if(g.kind==='theirs')return message("{0} — {1} 시대예요.","{0} — {1}.",count,g.few?L('상대 병력이 거의 없던',"the opponent ordered almost no military"):L('상대 병력이 크게 모자랐던',"the opponent ordered far fewer units"));
    const builds=(M.sides[0].builds||[]).filter(t=>t>=V.wa[0]&&t<V.wa[1]).length;
    const went=[V.pa.vill?message("주민 {0}","{0} villager orders",V.pa.vill):'',builds?message("건물 {0}","{0} build orders",builds):''].filter(Boolean).join('·');
    const lost=g.few?L('병력이 없던 게 가장 큰 패인으로 보여요',"the military gap likely contributed to the loss"):L('병력이 크게 모자랐던 게 큰 패인으로 보여요',"the military gap likely contributed to the loss");
    const intoWord=went?message("내 생산은 {0}개 명령에 갔","I recorded {0}",went):'';
    if(result==='loss')return `${count} — ${intoWord?intoWord+L('고, ',"; "):''}${lost}.`;
    if(result==='win')return message("{0} — {1} 이긴 경기예요.","{0} — I won {1}.",count,g.few?L('병력이 거의 없었는데도',"with almost no military"):L('병력이 크게 모자랐는데도',"with far fewer military orders"));
    return `${count}${intoWord?message(" — {0}어요"," — {0}",intoWord):''}.`;
  }
  // one plain sentence. result: 'win' | 'loss' | anything else (unknown); decided: this is the age that decided the match
  function gapSentence(ref,V,g,decided,result){
    const ageWord=message("{0}시대{1}","{0} Age{1}",ageLabel(V.age),decided?L('(이 경기를 가른 시대)'," (main phase)"):'');
    if(g.kind==='both')return message("{0}엔 양쪽 모두 병력이 거의 없었어요(군사 생산 명령 나 {1} · 상대 {2})","Neither side ordered much military in {0} (me {1} · opponent {2})",ageWord,g.n[0],g.n[1]);
    if(g.kind==='theirs')return g.few?message("{0}에 상대는 병력이 거의 없었어요(군사 생산 명령 {1}, 내 쪽은 {2})","The opponent ordered almost no military in {0} ({1} orders; mine: {2})",ageWord,g.n[1],milList(ref,V.pa))
      :message("{0}에 상대 병력이 크게 모자랐어요(군사 생산 명령 {1} 대 내 {2})","The opponent ordered far fewer units in {0} ({1} vs my {2})",ageWord,g.n[1],g.n[0]);
    const tail=result==='loss'?(decided?(g.few?L('병력이 없던 게 가장 큰 패인으로 보여요',"the military gap likely contributed to the loss"):L('병력이 크게 모자랐던 게 큰 패인으로 보여요',"the military gap likely contributed to the loss"))
        :(g.few?L('이 시대엔 상대만 병력을 모았어요',"only the opponent ordered military in this age"):L('이 시대엔 병력이 크게 모자랐어요',"military orders were low")))
      :result==='win'&&decided?(g.few?L('병력이 거의 없었는데도 이긴 경기예요',"I won with almost no military in this age"):L('병력이 크게 모자랐는데도 이긴 경기예요',"I won with far fewer military orders in this age"))
      :(g.few?L('이 시대엔 상대만 병력을 모았어요',"only the opponent ordered military in this age"):L('이 시대엔 병력 차이가 컸어요',"there was a large gap in military orders"));
    return message("{0}에 내 군사 생산 명령은 {1}, 상대는 {2} — {3}","In {0}, I placed {1} military orders; the opponent ordered {2} — {3}",ageWord,g.n[0],milList(ref,V.pb),tail);
  }
  // "흐름": one modest sentence from the decisive age's facts only (command counts, the opponent's line upgrades
  // and new main lines, attack/armour upgrade levels on the main lines)
  function flowSentence(ref,M,openAge,result){
    const age=AGES.includes(openAge)?openAge:3,[a,b]=M.sides;
    // APP-19: when one side had (almost) no army in the decided age, that is the point of the match
    const GV=ageView(ref,M,age),G=armyGap(GV);
    if(G)return gapFlow(ref,M,GV,G,result);
    const first=g=>{const v=[a.reach?.[g],b.reach?.[g]].filter(x=>x!=null);return v.length?Math.min(...v):null;};
    const start=first(age);
    if(start==null||start>=M.dur)return '';
    const end=Math.min(M.dur,[age+1,age+2].map(first).find(v=>v!=null)??M.dur),mid=Math.min(end,start+300);
    const P=(s,f,t)=>produced(ref,s.civ,s.queue,f,t);
    const all=[P(a,start,end),P(b,start,end)],early=[P(a,start,mid),P(b,start,mid)],late=[P(a,mid,end),P(b,mid,end)];
    const n=all.map(p=>armyCount(ref,p)),n0=early.map(p=>armyCount(ref,p)),n1=late.map(p=>armyCount(ref,p));
    if(n[0]+n[1]<3)return '';
    const lead=x=>{const r=mainRows(ref,x).concat(x.rows.filter(r=>isArmyRow(ref,r)))[0];return r?unitName(ref,r.root):'';};
    const ageKo=ageLabel(age),clauses=[];
    let countClause='';
    if(end-mid>=180&&n0[0]+n0[1]>=3&&n1[0]+n1[1]>=3&&(n0[0]-n0[1])*(n1[0]-n1[1])<0&&Math.abs(n0[0]-n0[1])>=3&&Math.abs(n1[0]-n1[1])>=3){
      const meFirst=n0[0]>n0[1];
      countClause=message("{0} 초반({1}~{2})엔 {3} 군사 생산 명령이 더 많았지만({4} 위주), 뒤로 갈수록 {5} 쪽이 더 많았고","Military orders were higher for {3} early in {0} ({1}–{2}; mainly {4}), then higher for {5}",ageKo,minute(start),minute(mid),meFirst?L('내',"me"):L('상대',"the opponent"),lead(early[meFirst?0:1]),meFirst?L('상대',"the opponent"):L('내',"me"));
    }else if(Math.abs(n[0]-n[1])<Math.max(5,0.2*Math.max(n[0],n[1])))countClause=message("{0}시대 군사 생산 명령은 비슷했고({1} 대 {2})","Military orders in {0} Age were similar ({1} vs {2})",ageKo,n[0],n[1]);
    else{
      const meMore=n[0]>n[1];
      countClause=message("{0}시대 군사 생산 명령은 {1} 쪽이 더 많았{BUT}({2} 대 {3}, {4} 위주)","{1} placed more military orders in {0} Age ({2} vs {3}; mainly {4})",ageKo,meMore?L('내',"I"):L('상대',"The opponent"),n[0],n[1],lead(all[meMore?0:1]));
    }
    clauses.push(countClause);
    // the opponent's line upgrades and new main lines in that age
    const events=[];
    const armyUnit=id=>{const c=(ref.civs[b.civ].lines||[]).find(l=>l.includes(id));return c&&!NON_COMBAT.has(c[0])&&buildingOf(ref,c[0])!==49;};
    for(const r of b.res)if(r.kind==='u'&&armyUnit(r.id)&&r.at>=start&&r.at<end)events.push([r.at,message("{0} {1} 업그레이드","{1} upgrade at {0}",minute(r.at),unitName(ref,r.id))]);
    // a line is new in the age when it had fewer than 3 commands before it
    const before=produced(ref,b.civ,b.queue,0,start).rows;
    for(const r of mainRows(ref,all[1]))if(r.first>=start+60&&(before.find(x=>x.root===r.root)?.n||0)<3)events.push([r.first,message("{0}부터 {1} 생산","{1} production from {0}",minute(r.first),unitName(ref,r.root))]);
    events.sort((x,y)=>x[0]-y[0]);
    if(events.length)clauses.push(message("상대 쪽엔 {0} 명령이 있었고","The opponent ordered the {0}",events.slice(0,3).map(e=>e[1]).join(', ')));
    // attack / armour upgrade levels on each side's main lines by the end of the age
    const mains=[mainRows(ref,all[0]),mainRows(ref,all[1])];
    const st=[sideState(ref,a.res,a.reach,end),sideState(ref,b.res,b.reach,end)];
    // per main unit, the attack (armour) upgrades that apply to it; a side's level = its best-upgraded main unit
    const applied=i=>mains[i].map(r=>statActual(ref,M.sides[i].civ,unitAt(r.chain,st[i]),st[i])?.techs||[]);
    const ap=[applied(0),applied(1)],ups=[];
    // a unit's level on the attack (armour) line = the highest tier among the upgrades applied to it
    const tierOf=(t,set)=>Math.max(0,...t.filter(x=>set.has(x)).map(x=>TIER_OF.get(x)?.level||1));
    for(const [kind,set] of [[L('공격',"Attack"),ATTACK_TECHS],[L('방어',"Armor"),ARMOUR_TECHS]]){
      if(!mains[0].length||!mains[1].length)continue;
      const best=ap.map(list=>Math.max(0,...list.map(t=>tierOf(t,set))));
      if(best[0]===best[1])continue;
      const hi=best[0]>best[1]?0:1,lo=1-hi;
      ups.push(best[lo]===0?message("{0} 업그레이드는 {1}만({2}단계)","Only {1} ordered {0} upgrades (level {2})",kind,hi?L('상대',"the opponent"):L('나',"I"),best[hi]):message("{0} 업그레이드는 {1}가 {2}단계 더(나 {3} · 상대 {4}단계)","{1} ordered {0} upgrades {2} levels higher (me {3} · opponent {4})",kind,hi?L('상대',"The opponent"):L('내',"I"),best[hi]-best[lo],best[0],best[1]));
    }
    const more=n[0]>n[1]?0:1,ahead=[];
    for(const [,set] of [['공격',ATTACK_TECHS],['방어',ARMOUR_TECHS]]){
      const best=ap.map(list=>Math.max(0,...list.map(t=>tierOf(t,set))));
      if(best[0]!==best[1])ahead.push(best[0]>best[1]?0:1);
    }
    const big=mains[0][0]&&mains[1][0]?linePair(ref,M,mains[0][0],mains[1][0],end,end):null;
    const behind=ahead.includes(1-more)||big&&(more===0?big.p.edge<0:big.p.edge>0);
    if(english())return [...clauses,...ups].join('. ')+'.';
    clauses[0]=clauses[0].replace('{BUT}',behind?'지만':'고');
    if(ups.length)clauses.push(ups.join(' 했고, ')+' 했어요');
    if(!clauses.length)return '';
    // the last clause closes the sentence: 많았지만/많았고/있었고 → 많았어요/있었어요
    return clauses.join(', ').replace(/(았|었)(?:지만|고)(\([^)]*\))?$/,'$1어요$2')+'.';
  }
  // ── actual armies: rendering ──
  const whoLabel=side=>side==='mine'?L('나','Me'):L('상대','Opponent');
  const queueNote=()=>L('명령 기준: 생산 버튼을 누른 수(한 번에 5기 예약은 5) — 취소·자원 부족·죽은 수·남은 수는 리플에 없음','Production orders count requested units. The replay does not show cancellations, affordability, deaths or survivors.');
  // one side's production in a window: line icons with ×N (the unit the line stood at by the window's end) and
  // villagers as a small number; the row's left border is the side colour
  function prodRow(ref,side,prod,win,st,reason){
    if(!prod)return `<div class="mc-prod mc-prod-${side}"><span class="mc-who">${whoLabel(side)}</span><span class="mc-none">${esc(reason||L('이 시대 도달 안 함',"Did not reach this age"))}</span></div>`;
    const chips=prod.rows.map(r=>{
      if(r.root==null)return `<span class="mc-cnt mc-cnt-text" tabindex="0" data-tip="${esc(message("{0} 생산 명령 {1}: {2} (기술표에 없는 이름)","{0} production orders {1}: {2} (unknown tech-tree entry)",sideLabel(side),r.n,r.label))}">${esc(r.label)} ×${r.n}</span>`;
      const u=st?unitAt(r.chain,st):r.root;
      const tip=[message("{0} {1} 계열{2}","{0} {1} line{2}",sideLabel(side),unitName(ref,r.root),u!==r.root?message(" (그때 {0})"," (then {0})",unitName(ref,u)):''),message("생산 명령 {0} · {1}~{2}","Production orders {0} · {1}–{2}",r.n,mmss(win[0]),mmss(win[1])),queueNote()].join('\n');
      return `<span class="mc-cnt" tabindex="0" data-tip="${esc(tip)}">${icon(ref,'u',u,{side,noTip:true})}<b>×${r.n}</b></span>`;
    }).join('');
    const vill=prod.vill?message("<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">주민 {1}</span>","<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">Villagers {1}</span>",esc(message("{0} 주민 생산 명령 {1} (명령 기준)","{0} villager production orders: {1}",sideLabel(side),prod.vill)),prod.vill):'';
    return `<div class="mc-prod mc-prod-${side}"><span class="mc-who">${whoLabel(side)}</span><span class="mc-cnts">${chips||L('<span class="mc-none">군사 생산 명령 없음</span>',"<span class=\"mc-none\">No military production orders</span>")}${vill}</span></div>`;
  }
  // my main line against theirs: the winner holds the sword, ×N = how much the same resources favour it
  function pairLine(ref,x){
    const mineWins=x.p.edge>=0,p=mineWins?x.p:x.q,U=unitName(ref,x.u),V=unitName(ref,x.v),e=Math.abs(x.p.edge);
    const who=mineWins?message("내 {0}","My {0}",U):message("상대 {0}","Opponent {0}",V),whoWord=mineWins?U:V;
    const bonus=bonusOf(p)>0?message(" · 한 대당 +{0} 추가 피해({1})"," · +{0} bonus damage per hit ({1})",bonusOf(p),className(ref,p.bonus.parts[0].cls)):'';
    const why=Math.pow(2,e)<1.15?L('같은 자원 1:1이면 거의 비슷',"Close in the equal-resource 1v1 model"):message("같은 자원 1:1이면 {0}{1} {2}배 유리{3}","Equal-resource 1v1 model: {0} has a ×{2} edge{3}",who,josa(whoWord,'이','가'),times(e),bonus);
    const ups=s=>techNames(ref,s?.techs||[]);
    const side=(label,id,s)=>`${label}: ${statsLine(ref,id,s)}${ups(s).length?` — ${ups(s).join('·')}`:L(' — 업그레이드 없음'," — no upgrades")}${s?.civSteps?L(' (문명 보너스 포함)'," (includes civilization bonuses)"):''}`;
    const tip=[mineWins?pairTip(ref,x.u,x.v,p,'mine'):pairTip(ref,x.v,x.u,p,'theirs'),
      message("기준: 나 {0} · 상대 {1}까지 낸 연구 명령","Research orders through {0} for me and {1} for the opponent",mmss(x.tm),mmss(x.tt)),side(message("내 {0}","My {0}",U),x.u,x.SU),side(message("상대 {0}","Opponent {0}",V),x.v,x.SV),
      message("생산 명령 나 {0} · 상대 {1}","Production orders: me {0} · opponent {1}",x.mine.n,x.theirs.n),L('연구는 명령 시각 기준(완료 시각은 리플에 없음), 컨트롤·진형·병력 수는 제외',"Uses research order times. The replay does not show completion. Micro, formation and army size are excluded.")].join('\n');
    return line(mineWins?'mc-win':'mc-lose',pairVisual(ref,x.u,'mine',x.v,p,!mineWins),`${U} vs ${V}`,why,tip);
  }
  function upgradeTable(ref,ra,rb,all){
    const empty=!ra.length&&!rb.length?L('<p class="compact-note">이 구간 연구 명령 없음</p>',"<p class=\"compact-note\">No research orders in this window</p>"):'';
    const chip=(r,side)=>{
      const nm=r.kind==='u'?unitName(ref,r.id):r.kind==='t'?techName(ref,r.id):r.label;
      const tip=[message("{0} {1}{2} — 연구 명령 {3}","{0} {1}{2} — research ordered at {3}",sideLabel(side),nm,r.kind==='u'?L(' 업그레이드'," upgrade"):'',mmss(r.at)),
        r.commands>1?message("같은 연구 명령 {0}번(첫 {1}) — {2}","Same research ordered {0} times (first at {1}) — {2}",r.commands,mmss(r.first),r.bursts>1?L('몇 초 넘게 떨어진 반복은 앞 명령이 취소된 것으로 보고 마지막 것',"later repeats are treated as a cancellation followed by a new order"):L('몇 초 안의 반복은 한 번',"rapid repeats count once")):'',
        L('명령 시각이지 완료 시각이 아님',"Order time; completion time is unavailable")].filter(Boolean).join('\n');
      const ic=r.kind?icon(ref,r.kind,r.id,{side,noTip:true}):`<span class="mu mu-${side}"><span class="mu-fallback">${esc(nm.slice(0,2))}</span></span>`;
      return `<span class="mc-up" tabindex="0" data-tip="${esc(tip)}">${ic}<small>${mmss(r.at)}</small></span>`;
    };
    const cell=(xs,side)=>xs.length?`<span class="mu-chain">${xs.map(r=>chip(r,side)).join('')}</span>`:'<span class="matchup-none">—</span>';
    // every group row in every match (APP-20); an empty side shows a dash
    // APP-29: the blacksmith lines are five fixed rows — the level reached by the end of this span on both sides
    // (0단계 when none), with the command time of the latest tier as the small value
    const tierCell=(t,side)=>{
      if(!t.r)return `<span class="mc-up mc-tier mc-tier0" tabindex="0" data-tip="${esc(message("{0} {1} 0단계 — 이때까지 연구 명령 없음","{0} {1}, level 0 — no research order by this point",sideLabel(side),tierName(t.key,t.label)))}"><b>${L("0단계","Level 0")}</b></span>`;
      const tip=message("{0} {1} {2}단계 · {3}\n마지막 단계의 연구 명령 시각(완료 아님)","{0} {1} level {2} · {3}\nTime of the highest-tier research order; completion is unavailable",sideLabel(side),tierName(t.key,t.label),t.level,mmss(t.r.at));
      return message("<span class=\"mc-up mc-tier\" tabindex=\"0\" data-tip=\"{0}\">{1}<b>{2}단계</b><small>{3}</small></span>","<span class=\"mc-up mc-tier\" tabindex=\"0\" data-tip=\"{0}\">{1}<b>Level {2}</b><small>{3}</small></span>",esc(tip),icon(ref,'t',t.r.id,{side,noTip:true}),t.level,mmss(t.r.at));
    };
    // follow-up: the five economy lines the same way, as their own group under the battle rows
    const R=[all?.res?.[0]||ra,all?.res?.[1]||rb],E=[all?.end?.[0]??Infinity,all?.end?.[1]??Infinity];
    const tierRows=lines=>{
      const ta=tierLevels(R[0],E[0],lines),tb=tierLevels(R[1],E[1],lines);
      return lines.map(([key,label],i)=>`<tr data-tier="${key}"><th scope="row">${esc(tierName(key,label))}</th><td>${tierCell(ta[i],'mine')}</td><td>${tierCell(tb[i],'theirs')}</td></tr>`).join('');
    };
    const head=t=>`<tr class="mc-upgroup"><th scope="colgroup" colspan="3">${t}</th></tr>`;
    const tiers=head(L('전투',"Military"))+tierRows(TIER_LINES)+head(L('경제',"Economy"))+tierRows(ECO_LINES)+head(L('그 밖의 연구',"Other research"));
    const inGroup=(r,g)=>r.kind==='t'&&TIER_OF.has(r.id)?false:(r.group==='smith'?'mil':r.group)===g;
    const rows=tiers+UP_GROUPS.filter(([g])=>g!=='smith').map(([g,label])=>{
      const a=ra.filter(r=>inGroup(r,g)),b=rb.filter(r=>inGroup(r,g));
      return `<tr><th scope="row">${esc(english()?GROUP_EN[g]:label)}</th><td>${cell(a,'mine')}</td><td>${cell(b,'theirs')}</td></tr>`;
    }).join('');
    return `${empty}<div class="table-scroll"><table class="timeline matchup-table matchup-grid mc-uptable"><thead><tr><th scope="col"></th><th scope="col">${L("나","Me")}</th><th scope="col">${L("상대","Opponent")}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function bandTable(ref,M){
    const rows=[];
    for(let f=0;f<M.dur;f+=300){
      const t=Math.min(M.dur,f+300);
      const cell=s=>{
        const p=produced(ref,s.civ,s.queue,f,t),st=sideState(ref,s.res,s.reach,t);
        const chips=p.rows.filter(r=>r.root!=null).map(r=>`<span class="mc-cnt mc-cnt-sm" tabindex="0" data-tip="${esc(message("{0} {1} 계열 생산 명령 {2} ({3}~{4})\n{5}","{0} {1} line: {2} production orders ({3}–{4})\n{5}",sideLabel(s.key),unitName(ref,r.root),r.n,mmss(f),mmss(t),queueNote()))}">${icon(ref,'u',unitAt(r.chain,st),{side:s.key,noTip:true})}<b>×${r.n}</b></span>`).join('');
        return `<span class="mc-cnts">${chips}${p.vill?message("<span class=\"mc-vill\">주민 {0}</span>","<span class=\"mc-vill\">Villagers {0}</span>",p.vill):''}${!chips&&!p.vill?'<span class="matchup-none">—</span>':''}</span>`;
      };
      rows.push(message("<tr><th scope=\"row\">{0}~{1}분</th><td>{2}</td><td>{3}</td></tr>","<tr><th scope=\"row\">{0}–{1} min</th><td>{2}</td><td>{3}</td></tr>",Math.floor(f/60),Math.ceil(t/60),cell(M.sides[0]),cell(M.sides[1])));
    }
    return `<div class="table-scroll"><table class="timeline matchup-table matchup-grid mc-bands"><thead><tr><th scope="col"></th><th scope="col">${L("나","Me")}</th><th scope="col">${L("상대","Opponent")}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  // the "실제 병력" block of a tab: both sides' production, main-line pairs, folded upgrades (and 5-minute bands)
  // APP-19: the headline box when one side had (almost) no army in this age — replaces the empty pair section
  function gapBox(ref,M,V,g,opt,answers){
    const [a,b]=M.sides,decided=opt?.decided===V.age,result=opt?.result;
    const head=`<p class="mc-gaphead">${esc(gapSentence(ref,V,g,decided,result))}</p>`;
    const stat=message("군사 비중(주민 대비) 나 {0}% · 상대 {1}% · 분당 군사 명령 나 {2} · 상대 {3}","Military share of orders: me {0}% · opponent {1}% · Military orders per min: me {2} · opponent {3}",Math.round(g.share[0]*100),Math.round(g.share[1]*100),g.perMin[0].toFixed(1),g.perMin[1].toFixed(1));
    if(g.kind!=='mine')return armyBox(g.kind,head,null,` tabindex="0" data-tip="${esc(stat+'\n'+queueNote())}"`);
    const sa=sideState(ref,a.res,a.reach,V.wa[1]),sb=sideState(ref,b.res,b.reach,V.wb[1]);
    const row=(label,body)=>`<div class="mc-gaprow"><span class="mc-gaplabel">${esc(label)}</span><span class="mc-cnts">${body}</span></div>`;
    // their army: when it started and its busiest 5 minutes (the line icons ×N are in the 상대 row right below)
    const T=milTiming(b.queue,V.wb);
    const when=T?message("<span class=\"mc-gapwhen\">첫 명령 {0}{1}</span>","<span class=\"mc-gapwhen\">First order {0}{1}</span>",mmss(T.first),T.bands>1&&T.peak.n>=3?message(" · 가장 많던 때 {0}~{1}분({2})"," · Peak at {0}–{1} min ({2})",Math.floor(T.peak.from/60),Math.ceil(T.peak.to/60),T.peak.n):''):L('<span class="mc-none">군사 생산 명령 없음</span>',"<span class=\"mc-none\">No military production orders</span>");
    // where my production went instead
    const builds=(a.builds||[]).filter(t=>t>=V.wa[0]&&t<V.wa[1]).length;
    const mineChips=milRows(V.pa).map(r=>`<span class="mc-vill">${esc(rowName(ref,r))} ${r.n}</span>`).join('');
    const went=[V.pa.vill?message("<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">주민 {1}</span>","<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">Villagers {1}</span>",esc(message("내 주민 생산 명령 {0}","My villager production orders: {0}",V.pa.vill)),V.pa.vill):'',
      builds?message("<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">건물 {1}</span>","<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">Buildings {1}</span>",esc(message("내 건물 짓기 명령 {0} (집·성벽 포함, 명령 기준)","My building orders: {0} (includes houses and walls)",builds)),builds):'',
      V.ra.length?message("<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">연구 {1}</span>","<span class=\"mc-vill\" tabindex=\"0\" data-tip=\"{0}\">Research {1}</span>",esc(message("내 연구 명령 {0}: {1}","My research orders ({0}): {1}",V.ra.length,V.ra.map(r=>r.kind==='u'?unitName(ref,r.id):r.kind==='t'?techName(ref,r.id):r.label).join(', '))),V.ra.length):'',mineChips].filter(Boolean).join('');
    const rec=answers.map(r=>icon(ref,'u',r.unit,{side:'mine',label:true,
      tip:message("대응 대상: {0}{1}","Counter to: {0}{1}",r.targets.map(t=>unitName(ref,t.unit)).join('·'),r.risks.length?message("\n단독으로 쓰기 어려운 상대: {0}","\nWeak when used alone against: {0}",r.risks.map(t=>unitName(ref,t.unit)).join('·')):'')})).join('');
    return armyBox('mine',head
      +row(L('상대 병력',"Opponent army"),when)+row(L('내 생산',"My orders"),went||L('<span class="mc-none">명령 없음</span>',"<span class=\"mc-none\">No orders</span>"))
      +row(L('대응 후보',"Possible responses"),rec||L('<span class="mc-none">이 시대 추천 대응 없음</span>',"<span class=\"mc-none\">No suggested response for this age</span>"))
      +`<p class="mc-gapnote" tabindex="0" data-tip="${esc(queueNote())}">${esc(stat)}</p>`);
  }
  // (the gap headline already holds both counts, so the label shows them only for the plain headlines)
  // APP-20: the "병력 비교" box is in every age tab of every match; only its headline changes
  // (my army missing / theirs missing / both few / both had armies / an age one side never reached / no data)
  function armyBox(kind,inner,n,attrs=''){
    const counts=n?message(" <b>군사 생산 명령 나 {0} · 상대 {1}</b>"," Military orders: me {0} · opponent {1}",n[0],n[1]):'';
    return `<div class="mc-gapbox mc-gapbox-${kind}" data-section="mc-armybox"${attrs}><p class="mc-boxlabel">${L("병력 비교","Army comparison")}${counts}</p>${inner}</div>`;
  }
  function plainBox(ref,V,age,pairs){
    const reached=[!!V.pa,!!V.pb],n=[V.pa?milCount(V.pa):0,V.pb?milCount(V.pb):0];
    const head=text=>`<p class="mc-gaphead">${esc(text)}</p>`;
    if(age==='all'){
      const d=n[0]-n[1];
      return armyBox('plain',head(d===0?L('경기 전체 군사 생산 명령 수가 같았어요',"Both sides placed the same number of military orders"):message("경기 전체로는 {0}이 군사 생산 명령을 {1} 더 냈어요","{0} placed {1} more military orders across the match",d>0?L('내 쪽',"I"):L('상대 쪽',"The opponent"),Math.abs(d))),n);
    }
    const ageWord=message("{0}시대","{0} Age",ageLabel(age));
    if(!reached[0]&&!reached[1])return armyBox('plain',head(message("이 경기는 양쪽 모두 {0}에 가지 않았어요","Neither player reached {0}",ageWord)),n);
    if(!reached[0])return armyBox('plain',head(message("나는 {0}에 가지 않았어요 — 상대는 {1}","I did not reach {0} — opponent orders: {1}",ageWord,n[1]?milList(ref,V.pb):L('군사 생산 명령 없음',"No military orders"))),n);
    if(!reached[1])return armyBox('plain',head(message("상대는 {0}에 가지 않았어요 — 나는 {1}","The opponent did not reach {0} — my orders: {1}",ageWord,n[0]?milList(ref,V.pa):L('군사 생산 명령 없음',"No military orders"))),n);
    if(pairs)return armyBox('plain',head(L('양쪽 모두 병력이 있었어요 — 아래에서 주력끼리 1:1로 맞대어 봐요',"Both sides ordered military. See the main-unit matchups below.")),n);
    return armyBox('plain',head(message("{0}엔 양쪽 병력 차이가 크지 않았어요 — 3기 이상 뽑은 주력이 한쪽에 없어 1:1로 맞대지 않아요","{0}: one side ordered fewer than three from any one line, so there is no 1v1 comparison.",ageWord)),n);
  }
  function armySection(ref,M,age,opt,reason,V,answers){
    const span=age==='all'?L('경기 전체',"Entire match"):message("{0}시대","{0} Age",ageLabel(age)),title=message("실제 생산 명령 — {0}","Recorded production orders — {0}",span);
    const upSummary=message("업그레이드 연구 명령{0} — {1}","Research orders{0} — {1}",age==='all'?L(' · 5분 단위 생산'," · Production by 5-minute window"):'',span);
    if(!M){
      const r=reason||L('생산 명령 기록이 없어 병력을 비교할 수 없어요',"No production records for an army comparison");
      return section('mc-army','⚔',title,`<p class="mc-when">${L("명령 기준","Order counts")}</p>`+armyBox('plain',`<p class="mc-gaphead">${esc(r)}</p>`)
        +`<div class="mc-prods" data-section="mc-prods">${prodRow(ref,'mine',null,null,null,r)}${prodRow(ref,'theirs',null,null,null,r)}</div>`
        +`<div class="mc-pairs" data-section="mc-pairs"><h5 class="mc-subhead">${L("주력끼리 1:1","Main units head to head")}</h5>${noneP(r)}</div>`
        +`<details class="matchup-more mc-agemore" data-section="mc-upgrades"><summary>${esc(upSummary)}</summary>${noneP(r)}</details>`);
    }
    const [a,b]=M.sides;
    const g=age==='all'?null:armyGap(V);
    const sa=V.wa?sideState(ref,a.res,a.reach,V.wa[1]):null,sb=V.wb?sideState(ref,b.res,b.reach,V.wb[1]):null;
    const when=[V.wa?message("나 {0}~{1}","Me {0}–{1}",mmss(V.wa[0]),mmss(V.wa[1])):L('나 도달 안 함',"I did not reach this age"),V.wb?message("상대 {0}~{1}","Opponent {0}–{1}",mmss(V.wb[0]),mmss(V.wb[1])):L('상대 도달 안 함',"Opponent did not reach this age")].join(' · ');
    const why=g?.kind==='mine'?L('내 군사 계열이 3기 미만이라 맞대어 볼 주력이 없어요',"I ordered fewer than three from any one military line")
      :!V.pa||!V.pb?L('양쪽 모두 이 시대에 들어가야 맞대어 봐요',"Both players must reach this age for a comparison"):L('양쪽 다 3기 이상 명령한 군사 계열이 있어야 맞대어 봐요',"Both sides need at least three orders in a military line for a comparison");
    const pairs=`<div class="mc-pairs" data-section="mc-pairs"><h5 class="mc-subhead">${L("주력끼리 1:1 — 그때까지 실제로 낸 업그레이드로","Main units head to head · using recorded research orders")}</h5>${V.pairs.length?`<div class="mc-lines">${V.pairs.map(x=>pairLine(ref,x)).join('')}</div>`:noneP(why)}</div>`;
    const prods=`<div class="mc-prods" data-section="mc-prods">${prodRow(ref,'mine',V.pa,V.wa,sa)+prodRow(ref,'theirs',V.pb,V.wb,sb)}</div>`;
    const box=g?gapBox(ref,M,V,g,opt,answers):plainBox(ref,V,age,V.pairs.length>0);
    const details=`<details class="matchup-more mc-agemore" data-section="mc-upgrades"><summary>${esc(upSummary)}</summary>${upgradeTable(ref,V.ra,V.rb,{res:[a.res,b.res],end:[V.wa?V.wa[1]:Infinity,V.wb?V.wb[1]:Infinity]})}`
      +(age==='all'?`<h4 class="matchup-heading">${L("5분 단위 생산 명령","Production orders by 5-minute window")}</h4>${bandTable(ref,M)}`:'')
      +L('<p class="compact-note">전투·경제 열 줄 = 이 구간 끝까지 올린 단계(전투·나무·농장 0~3, 금·돌 채광·수레 0~2)와 그 단계의 명령 시각. 유닛 계열 승급·베틀·고유 기술은 이름 그대로, 아이콘 아래 = 연구 명령 시각(완료 아님). 시각 규칙(복기 카드와 같음): 같은 연구를 몇 초 안에 다시 누른 것은 한 번으로, 한참 뒤 다시 누른 것은 앞 명령이 취소된 것으로 보고 마지막 명령 시각을 써요. 문명이 무료로 받는 기술은 명령이 없어 빠져요(그 줄은 실제보다 낮은 단계로 보일 수 있음).</p></details>',"<p class=\"compact-note\">Military and economic rows show the highest tier ordered and its order time. Unit upgrades, Loom and unique technologies appear by name. Rapid repeats count once; a later repeat replaces the earlier order. Free civilization technologies have no order and may not appear.</p></details>");
    return section('mc-army','⚔',title,`<p class="mc-when">${esc(when)} · ${L("명령 기준","Order counts")}</p>`+box+prods+pairs+details);
  }
  // ctx (from context()): open = the age this match spent longest in, spent = seconds, made = orders per age
  // APP-20: the same tabs and sections in every match; a civ outside the table or a match without orders
  // keeps the layout and says why in each place
  function cardHtml(ref,mine,theirs,ctx){
    const known=!!(ref?.civs?.[mine]&&ref?.civs?.[theirs]);
    // no match context at all = the match has no analysis yet
    const reason=known?(ctx?null:L('이 경기는 분석이 없어 생산 명령을 비교할 수 없어요',"No analysis for this match")):ref?message("{0}: 1v1 랭크 문명 기술표에 없는 문명이라 비교하지 않아요","{0}: outside the ranked 1v1 tech tree",[mine,theirs].filter(c=>!ref?.civs?.[c]).map(c=>civLabel(ref,c)||L('문명 확인 전',"Unknown civilization")).join(', ')):L('문명 기술표를 불러오지 못했어요',"Could not load the tech tree");
    const me=civLabel(ref,mine)||L('문명 확인 전',"Unknown civilization"),them=civLabel(ref,theirs)||L('문명 확인 전',"Unknown civilization");
    const open=AGES.includes(ctx?.open)?ctx.open:3,decided=AGES.includes(ctx?.open)&&ctx.spent>0;
    // APP-17: both sides' actual production and research commands, on top of each age tab and in an "전체" tab
    const M=known&&ctx?armyModel(ref,[mine,theirs],ctx?.army):null,flow=M?flowSentence(ref,M,ctx?.open,ctx?.result):'';
    const flowWhy=reason||(M?L('이 경기를 가른 시대엔 흐름을 말할 만큼 양쪽 생산·연구 명령이 없어요',"Too few orders in the main phase to describe its flow"):L('생산 명령 기록이 없어 흐름 문장을 만들 수 없어요',"No production orders to summarize"));
    const opt={decided:decided?ctx.open:null,result:ctx?.result};
    const tabs=AGES.map(a=>`<button type="button" role="tab" class="mc-agetab" data-age="${a}" aria-selected="${a===open}">${ageLabel(a)}${decided&&a===ctx.open?L('<small>이 경기</small>',"<small>Main phase</small>"):''}</button>`).join('')
      +L('<button type="button" role="tab" class="mc-agetab" data-age="all" aria-selected="false">전체<small>실제 명령</small></button>',"<button type=\"button\" role=\"tab\" class=\"mc-agetab\" data-age=\"all\" aria-selected=\"false\" >All<small>Recorded orders</small></button>");
    const panels=AGES.map(a=>{
      const view=M?ageView(ref,M,a):null;
      const made=view?Object.fromEntries((view.pb?.rows||[]).filter(r=>r.root!=null).map(r=>[r.root,r.n])):madeByRoot(ref,theirs,ctx?.made?.[a]);
      const matchup=known?summary(ref,mine,theirs,a,made):null;
      const answers=matchup?compositionAnswers(ref,mine,theirs,a,matchup):[];
      return message("<div class=\"mc-agepanel\" role=\"tabpanel\" data-age=\"{0}\" aria-label=\"{1}시대\"{2}>{3}{4}</div>","<div class=\"mc-agepanel\" role=\"tabpanel\" data-age=\"{0}\" aria-label=\"{1} Age\"{2}>{3}{4}</div>",a,ageLabel(a),a===open?'':' hidden',armySection(ref,M,a,opt,reason,view,answers),known?agePanel(ref,mine,theirs,a,matchup,answers):emptyAgeRows(a,reason));
    }).join('')
      +`<div class="mc-agepanel" role="tabpanel" data-age="all" aria-label="${L("경기 전체","Entire match")}" hidden>${armySection(ref,M,'all',opt,reason,M?ageView(ref,M,'all'):null)}</div>`;
    const minutes=decided?Math.max(1,Math.round(ctx.spent/60)):0;
    return `<div class="matchup-card"><div class="mc-head"><span class="mc-kicker">MATCHUP · ${esc(me)}</span><strong class="mc-vs">VS ${esc(them)}</strong>`
      +`<span class="mc-legend"><span><span class="mc-key mc-key-mine"></span>${L("연보라 = 내 ","Purple: my ")}${esc(me)}</span><span><span class="mc-key mc-key-theirs"></span>${L("빨강 = 상대 ","Red: opponent ")}${esc(them)}</span><span>${L("칼끝 = 맞는 쪽","Sword points at the target")}</span></span></div>`
      +`<div class="mc-ages" role="tablist" aria-label="${L("시대별 매치업","Matchup by age")}">${tabs}</div>`
      +`<p class="mc-decided" data-section="mc-decided">${decided?message("이 경기는 {0}시대에서 갈렸어요 — 가장 오래 이어진 시대(약 {1}분)","{0} Age was the longest phase (about {1} min)",ageLabel(ctx.open),minutes):L('양쪽 시대 도달 기록이 없어 이 경기를 가른 시대를 정할 수 없어요 — 성주시대를 먼저 보여 줘요',"Age times unavailable. Castle Age shown first.")}</p>`
      +`<p class="mc-flow" data-section="mc-flow"><b>${L("흐름","How it played out")}</b>${esc(flow||flowWhy)}</p>`
      +panels
      +L('<p class="mc-note">칼 위 ×N = 칼을 든 쪽이 같은 자원으로 싸울 때 유리한 정도(1:1 처치 시간 × 비용, 원거리 상대는 다가가는 시간 포함). 그 시대에 만들 수 있는 유닛만, 그때까지 할 수 있는 대장간·계열 업그레이드·문명 보너스는 모두 했다고 보고 계산(성에서 하는 연구는 성주시대부터) — 컨트롤·진형·병력 수는 제외. 줄을 누르면 근거 수치.</p></div>',"<p class=\"mc-note\">×N is an equal-resource 1v1 model score based on cost and estimated time to kill, including approach time. It assumes available upgrades and civilization bonuses for this age. It excludes micro, formation and army size. Select a row for the calculation.</p></div>");
  }
  function chainCell(ref,l,side){
    if(l.final==null)return '<span class="matchup-none">—</span>';
    return `<span class="mu-chain">${l.chain.map(id=>icon(ref,'u',id,{side,crossed:l.missing.includes(id),tip:`${sideLabel(side)} ${unitName(ref,id)}${l.missing.includes(id)?L(' 없음'," unavailable"):''}`})).join('')}</span>`;
  }
  // targetSide: whose units the rows are; the attackers are the other side
  function counterTable(ref,rows,targetTitle,attackerTitle,targetSide){
    if(!rows.length)return L('<p class="compact-note">공격 보너스가 있는 조합 없음</p>',"<p class=\"compact-note\">No bonus damage matchups</p>");
    const attackerSide=other(targetSide);
    const cell=(target,h)=>{
      const why=h.parts.map(x=>message("왜: {0}{1} '{2}' 방어 클래스를 가짐 → 추가 피해 +{3}","Why: {0} has the ‘{2}’ armor class → +{3} bonus damage",sided(ref,target,targetSide),josa(unitName(ref,target),'은','는'),className(ref,x.cls),x.amount));
      return `<span class="mu-hit">${icon(ref,'u',h.unit,{side:attackerSide,tip:[`${sided(ref,h.unit,attackerSide)} → ${sided(ref,target,targetSide)}`,message("타격당 추가 피해 +{0} ({1})","+{0} bonus damage per hit ({1})",h.total,parts(ref,h)),...why].join('\n')})}<b>+${h.total}</b></span>`;
    };
    return `<div class="table-scroll"><table class="timeline matchup-table matchup-grid"><thead><tr><th scope="col">${esc(targetTitle)}</th><th scope="col">${esc(attackerTitle)}</th></tr></thead><tbody>`
      +rows.map(r=>`<tr><th scope="row">${icon(ref,'u',r.target,{side:targetSide,tip:unitTip(ref,r.target,targetSide)})}</th><td>${r.hits.map(h=>cell(r.target,h)).join('')}</td></tr>`).join('')+'</tbody></table></div>';
  }
  function html(ref,mine,theirs,ctx){
    const title=L('<div class="summary-label"><span id="civ-matchup-title">문명 매치업 및 전략 복기</span>',"<div class=\"summary-label\"><span id=\"civ-matchup-title\">Civilization matchup and strategy review</span>")+(ref?.game_build?message("<small>게임 빌드 {0} 기술표·유닛 데이터</small>","<small>Tech tree and unit data · Build {0}</small>",esc(ref.game_build)):'')+'</div>';
    const cmp=compare(ref,mine,theirs);
    const moreTitle=L('자세히 — 계열·기술 비교, 상성 수치, 문명 보너스',"Details — unit lines, technologies, matchups and civilization bonuses");
    if(!cmp){
      const lacking=[mine,theirs].filter(c=>!ref?.civs?.[c]).map(c=>civLabel(ref,c)||L('문명 확인 전',"Unknown civilization"));
      return `<section class="civ-matchup" data-section="matchup" aria-labelledby="civ-matchup-title">${title}${cardHtml(ref,mine,theirs,ctx)}<details class="matchup-more" data-section="mc-more"><summary>${moreTitle}</summary><p class="compact-note">${ref?message("{0}: 1v1 랭크 문명 기술표에 없는 문명이라 비교하지 않아요.","{0}: outside the ranked 1v1 tech tree.",esc(lacking.join(', '))):L('문명 기술표를 불러오지 못했어요.',"Could not load the tech tree.")}</p></details></section>`;
    }
    const names=[civLabel(ref,mine),civLabel(ref,theirs)];
    const head=`<thead><tr><th scope="col"></th><th scope="col">${L("나 · ","Me · ")}${esc(names[0])}</th><th scope="col">${L("상대 · ","Opponent · ")}${esc(names[1])}</th></tr></thead>`;
    const diff=cmp.lines.filter(l=>l.differs&&(l.a.final!=null||l.b.final!=null));
    const lineRows=diff.map(l=>`<tr><td>${chainCell(ref,l.a,'mine')}</td><td>${chainCell(ref,l.b,'theirs')}</td></tr>`).join('');
    const lineHead=`<thead><tr><th scope="col">${L("나 · ","Me · ")}${esc(names[0])}</th><th scope="col">${L("상대 · ","Opponent · ")}${esc(names[1])}</th></tr></thead>`;
    const techRows=cmp.techs.filter(t=>t.group!=='dock'&&(t.a.length||t.b.length)).map(t=>`<tr><th scope="row">${esc((english()?GROUP_EN:GROUP_KO)[t.group]||t.group)}</th>${[t.a,t.b].map((ids,i)=>`<td>${ids.length?`<span class="mu-chain">${ids.map(id=>icon(ref,'t',id,{side:i?'theirs':'mine',crossed:true,tip:message("{0}: {1} 없음","{0}: lacks {1}",i?L('상대',"Opponent"):L('나',"Me"),techName(ref,id))})).join('')}</span>`:'<span class="matchup-none">—</span>'}</td>`).join('')}</tr>`).join('');
    const bonus=cmp.sides.map((s,i)=>`<section class="matchup-bonus-side"><b>${i?L('상대',"Opponent"):L('나',"Me")} · ${esc(names[i])}</b>${((english()?civInfo?.lines(s.name):s.civ.description)||[]).map(r=>r.startsWith('#')?`<b>${esc(r.slice(1))}</b>`:`<span>${esc(r)}</span>`).join('')}</section>`).join('');
    return `<section class="civ-matchup" data-section="matchup" aria-labelledby="civ-matchup-title">${title}${cardHtml(ref,mine,theirs,ctx)}`
      +`<details class="matchup-more" data-section="mc-more"><summary>${moreTitle}</summary>`
      +`<h4 class="matchup-heading">${L("병종 계열이 다른 곳 ","Differences in unit lines ")}<small>${L("흐린 ✕ = 없음","Faded ✕ = unavailable")}</small></h4>${lineRows?`<div class="table-scroll"><table class="timeline matchup-table matchup-grid matchup-lines">${lineHead}<tbody>${lineRows}</tbody></table></div>`:L('<p class="compact-note">공통 병종 계열은 양측 같음</p>',"<p class=\"compact-note\">Common unit lines are the same</p>")}`
      +`<h4 class="matchup-heading">${L("기술 결손","Missing technologies")}</h4>${techRows?`<div class="table-scroll"><table class="timeline matchup-table matchup-grid">${head}<tbody>${techRows}</tbody></table></div>`:L('<p class="compact-note">양측 결손 없음</p>',"<p class=\"compact-note\">No technology gaps on either side</p>")}`
      +`<h4 class="matchup-heading">${L("상대 병종 ← 공격 보너스를 갖는 내 병종","Opponent units ← Your bonus damage")}</h4>${counterTable(ref,cmp.counters[0],message("상대 · {0}","Opponent · {0}",names[1]),message("나 · {0} (타격당)","Me · {0} (per hit)",names[0]),'theirs')}`
      +`<h4 class="matchup-heading">${L("내 병종 ← 공격 보너스를 갖는 상대 병종","Your units ← Opponent bonus damage")}</h4>${counterTable(ref,cmp.counters[1],message("나 · {0}","Me · {0}",names[0]),message("상대 · {0} (타격당)","Opponent · {0} (per hit)",names[1]),'mine')}`
      +`<details class="matchup-bonus"><summary>${L("문명 보너스 (게임 문구)","Civilization bonuses (game text)")}</summary><div class="matchup-bonus-grid">${bonus}</div></details>`
      +`<p class="compact-note">${L("아래 두 표는 시대와 상관없이 각 계열의 최종 유닛끼리 방어 클래스별 공격 보너스(공격 − 상대 클래스 방어, 0 미만은 0)만 더한 값이에요. 기본 공격·방어·체력·비용, 대장간·문명 보너스는 넣지 않았어요.","These tables compare bonus damage by armor class for the final units in each line. Base attack, armor, HP, costs, blacksmith upgrades and civilization bonuses are excluded.")}</p></details></section>`;
  }

  // tooltip for [data-tip] inside the section: hover with a mouse, tap on a phone, focus with a keyboard
  function installTips(){
    if(typeof document==='undefined')return;
    let box=null,anchor=null,pinned=false;
    const hide=()=>{if(box){box.remove();box=null;anchor=null;pinned=false;}};
    const show=el=>{
      if(anchor===el)return;
      hide();
      box=document.createElement('div');box.className='mu-tip';box.setAttribute('role','tooltip');box.textContent=el.dataset.tip;
      (el.closest('dialog')||document.body).appendChild(box);
      const r=el.getBoundingClientRect();
      box.style.maxWidth=Math.min(260,window.innerWidth-16)+'px';
      const bw=box.offsetWidth,h=box.offsetHeight,left=Math.max(8,Math.min(r.left+r.width/2-bw/2,window.innerWidth-bw-8));
      const top=r.bottom+6+h>window.innerHeight-8&&r.top-6-h>8?r.top-6-h:r.bottom+6;
      box.style.left=left+'px';box.style.top=Math.max(8,top)+'px';anchor=el;
    };
    const tipOf=t=>t instanceof Element?t.closest('.civ-matchup [data-tip]'):null;
    // a click pins the tip (a tap also fires mouseover first); a second click on a pinned tip closes it
    document.addEventListener('click',e=>{const el=tipOf(e.target);if(el){if(anchor===el&&pinned)hide();else{show(el);pinned=true;}}else if(box)hide();});
    if(typeof window.matchMedia==='function'&&window.matchMedia('(hover: hover)').matches){
      document.addEventListener('mouseover',e=>{const el=tipOf(e.target);if(el)show(el);});
      document.addEventListener('mouseout',e=>{if(anchor&&!pinned&&tipOf(e.target)===anchor&&!anchor.contains(e.relatedTarget))hide();});
    }
    document.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});
    // age tabs of the summary card
    document.addEventListener('click',e=>{
      const tab=e.target instanceof Element?e.target.closest('.civ-matchup .mc-agetab'):null;
      if(!tab)return;
      const card=tab.closest('.matchup-card'),age=tab.dataset.age;
      // keep the tab bar where it was on screen (APP-18): panels differ in height
      const bar=tab.closest('.mc-ages')||tab,before=bar.getBoundingClientRect().top;
      card.querySelectorAll('.mc-agetab').forEach(b=>b.setAttribute('aria-selected',String(b===tab)));
      card.querySelectorAll('.mc-agepanel').forEach(p=>{p.hidden=p.dataset.age!==age;});
      const moved=bar.getBoundingClientRect().top-before,scroller=tab.closest('.review-body')||document.scrollingElement;
      if(moved&&scroller)scroller.scrollTop+=moved;
    });
    window.addEventListener('scroll',hide,true);
    window.addEventListener('resize',hide);
  }

  function load(fetchImpl){
    if(data)return Promise.resolve(data);
    if(loading)return loading;
    const f=fetchImpl||(typeof fetch==='function'?fetch:null);
    if(!f)return Promise.resolve(null);
    // revalidate: the table is regenerated after each game patch under the same name
    loading=f('data/civ-reference.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(j=>{data=j?.schema_version===1?j:null;return data;}).catch(()=>null).finally(()=>{loading=null;});
    return loading;
  }
  // From the match: which age to open (the one the match spent longest in, from the first arrival of either
  // player to the next age's first arrival or the end) and the opponent's production orders per age (their own
  // arrivals; Dark Age orders count with Feudal). Missing data → that part is left out.
  const AGE_KEY={2:'봉건',3:'성주',4:'왕정'};
  function context(match){
    if(!match)return null;
    const reach=(m,a)=>{const v=m?.age_checkpoints?.[AGE_KEY[a]]?.reached_seconds;return Number.isFinite(v)?v:null;};
    const first=a=>{const v=[reach(match.mine,a),reach(match.theirs,a)].filter(x=>x!=null);return v.length?Math.min(...v):null;};
    const out={},dur=Number(match.duration);
    if(Number.isFinite(dur)&&dur>0){
      const t={2:first(2),3:first(3),4:first(4),5:null},spent=[];
      for(const a of AGES)if(t[a]!=null&&t[a]<dur)spent.push([a,Math.min(dur,t[a+1]??dur)-t[a]]);
      const best=spent.sort((x,y)=>y[1]-x[1]||y[0]-x[0])[0];
      if(best&&best[1]>0){out.open=best[0];out.spent=Math.round(best[1]);}
    }
    const tl=match.theirs?.full_timeline;
    if(Array.isArray(tl)){
      const r3=reach(match.theirs,3),r4=reach(match.theirs,4),made={2:{},3:{},4:{}};
      for(const e of tl){
        const n=Number(e?.amount);
        if(e?.kind!=='QUEUE'&&e?.kind!=='TRAIN'||!(n>0)||!e.label||e.label==='Villager')continue;
        const a=r4!=null&&e.seconds>=r4?4:r3!=null&&e.seconds>=r3?3:2;
        made[a][e.label]=(made[a][e.label]||0)+n;
      }
      out.made=made;
    }
    // APP-17: both sides' production and research commands, compact (also goes into the placeholder's data attribute)
    const ev=m=>Array.isArray(m?.full_timeline)?m.full_timeline.filter(e=>(e?.kind==='QUEUE'||e?.kind==='TRAIN'||e?.kind==='RESEARCH'||e?.kind==='BUILD')&&e.label&&Number.isFinite(e.seconds))
      .map(e=>e.kind==='RESEARCH'?[e.seconds,'R',e.label]:e.kind==='BUILD'?[e.seconds,'B',e.label]:[e.seconds,'Q',e.label,Number(e.amount)||0]).sort((x,y)=>x[0]-y[0]):null;
    const em=ev(match.mine),et=ev(match.theirs);
    if(Number.isFinite(dur)&&dur>0&&(em||et)){
      const R=m=>({2:reach(m,2),3:reach(m,3),4:reach(m,4)});
      out.army={dur,reach:{mine:R(match.mine),theirs:R(match.theirs)},ev:{mine:em||[],theirs:et||[]}};
    }
    // APP-19: the match result softens or sharpens the no-army sentence ('win' | 'loss'; anything else = unknown)
    if(match.result==='win'||match.result==='loss')out.result=match.result;
    return Object.keys(out).length?out:null;
  }
  // HTML now if the table is loaded; otherwise a placeholder that is filled once it loads.
  // match: {duration, mine: metrics, theirs: metrics} (optional)
  function mount(mine,theirs,match){
    const ctx=context(match);
    if(data)return html(data,mine,theirs,ctx);
    load().then(ref=>{
      if(typeof document==='undefined')return;
      document.querySelectorAll('[data-civ-matchup]').forEach(el=>{
        const [a,b,c]=JSON.parse(el.dataset.civMatchup||'[]');
        el.outerHTML=html(ref,a,b,c);
      });
    });
    return `<section class="civ-matchup" data-section="matchup" data-civ-matchup="${esc(JSON.stringify([mine,theirs,ctx]))}"><div class="summary-label"><span>${L("문명 매치업 및 전략 복기","Civilization matchup and strategy review")}</span></div><p class="compact-note">${L("문명 기술표를 불러오는 중…","Loading the tech tree…")}</p></section>`;
  }
  const api={lineStatus,bonusVs,pair,compare,summary,html,mount,load,linesAt,statAt,boostAt,context,cardHtml,madeByRoot,
    cleanQueue,cleanResearch,TIER_LINES,ECO_LINES,tierLevels,techNames,sideState,statActual,produced,armyModel,ageView,flowSentence,armyGap,gapSentence,gapFlow,milTiming,GAP};
  if(typeof module==='object'&&module.exports)module.exports=api;else{global.SSAPOCivMatchup=api;installTips();}
})(typeof window==='undefined'?globalThis:window);
