// APP-34: Korean / English screen. Every message id has both languages, the page's static text is wired to the
// dictionary, and the list line and the analysis window rendered in English carry no Hangul in the parts this step
// translated. Left Korean for later, and therefore cut out before the check:
//  - strings the collector wrote into the data (insight cards, practice goals, notes, opening labels of the 2000+
//    references, failure causes): step ④ stores keys + values instead of sentences;
//  - the civ matchup card (civ-matchup.js) and civ descriptions (civ-info.js), and the map tooltips of
//    building-map.js (drawn at runtime, not in this HTML): step ③;
//  - data-* attribute values: ages are data keys ("봉건"), not shown.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const I18N=require('../site/i18n.js');
const site=path.join(__dirname,'../site');
const read=file=>fs.readFileSync(path.join(site,file),'utf8');
const {unpack}=require('../site/report-store.js');
const json=file=>unpack(JSON.parse(read(file)));
const HANGUL=/[\uac00-\ud7a3]/;

test('every message id has Korean and English, and English uses no slot Korean lacks',()=>{
  const keys=Object.keys(I18N.dict);
  assert.ok(keys.length>300);
  for(const key of keys){
    const {ko,en}=I18N.dict[key];
    assert.ok(typeof ko==='string'&&ko.length,`${key} ko`);
    assert.ok(typeof en==='string'&&en.length,`${key} en`);
    const slots=s=>new Set([...s.matchAll(/\{(\w+)\}/g)].map(m=>m[1]));
    for(const slot of slots(en))assert.ok(slots(ko).has(slot),`${key}: {${slot}}`);
    if(key!=='settings.lang')assert.doesNotMatch(en,HANGUL,`${key} en has Hangul`);
  }
  for(const word of Object.keys(I18N.terms))assert.notEqual(I18N.term(word,'en'),word,word);
  assert.equal(I18N.t('age.reached',{age:I18N.age('봉건','en')},'en'),'Feudal reached');
  assert.equal(I18N.t('age.reached',{age:I18N.age('봉건','ko')},'ko'),'봉건 도달');
});

test('the page text is wired to the dictionary and the dropdown is in the settings dialog',()=>{
  const html=read('index.html');
  for(const [,key] of html.matchAll(/data-i18n(?:-title|-placeholder|-aria)?="([^"]+)"/g))assert.ok(I18N.dict[key],key);
  const body=html.slice(html.indexOf('<body>'));
  // every Korean text node sits in an element that has data-i18n (the language names are written in their own language)
  for(const [,,attrs,text] of body.matchAll(/<([a-z0-9]+)([^>]*)>([^<]*[\uac00-\ud7a3][^<]*)</g))
    if(text!=='한국어')assert.match(attrs,/data-i18n="/,text);
  // every Korean title / aria-label / placeholder has its data-i18n-* twin
  for(const [tag] of body.matchAll(/<[a-z][^>]*>/g))for(const [attr,twin] of [['title','title'],['aria-label','aria'],['placeholder','placeholder']]){
    const value=tag.match(new RegExp(` ${attr}="([^"]*)"`))?.[1];
    if(value&&HANGUL.test(value))assert.ok(tag.includes(`data-i18n-${twin}="`),tag.slice(0,120));
  }
  const dialog=html.slice(html.indexOf('<dialog id="settings-dialog"'),html.indexOf('</dialog>'));
  assert.match(dialog,/<select id="lang-select"><option value="ko"[^>]*>한국어<\/option><option value="en"[^>]*>English<\/option><\/select>/);
  assert.ok(html.indexOf('i18n.js?v=')<html.indexOf('app.js?v='),'i18n.js loads before app.js');
});

async function loadSite(){
  const ctx=vm.createContext({console,URL,Intl,Date,Math,JSON,Promise,setTimeout,clearTimeout});
  ctx.window=ctx;ctx.globalThis=ctx;
  for(const file of ['i18n.js','civ-info.js','field-control.js','state-curve.js','housing.js','engine-income.js','opening.js','ranked-benchmarks.js','civ-matchup.js','verdict.js','moment.js'])
    vm.runInContext(read(file),ctx,{filename:file});
  const ref=json('data/civ-reference.json');
  await ctx.SSAPOCivMatchup.load(()=>Promise.resolve({ok:true,json:()=>ref}));
  const app=read('app.js');
  const body=app.slice(app.indexOf('  const fmtTime'),app.indexOf('  let loadRequest=null;'));
  vm.runInContext(`
    const $=()=>null,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let report={profile:{id:26260702,name:'ssapo'},matches:[]},filter='all',visible=12,rankedData=null,selectedProfile=26260702,selectedName='ssapo',collectBusy=false;
    ${body}
    globalThis.__app={workspaceHtml,verdictLine,matchCivs,kindBadge,rankedText,setReport:r=>{report=r;},setRanked:d=>{rankedData=d;}};
  `,ctx,{filename:'app.js'});
  return ctx;
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Hangul strings found in the data (left for step ④)
function dataStrings(value,out=new Set()){
  if(typeof value==='string'){if(HANGUL.test(value))out.add(value);}
  else if(Array.isArray(value))value.forEach(v=>dataStrings(v,out));
  else if(value&&typeof value==='object')Object.values(value).forEach(v=>dataStrings(v,out));
  return out;
}
function leftover(html,data){
  let text=html;
  const a=text.indexOf('data-section="matchup"'),b=text.indexOf('data-section="basics"');
  if(a>=0&&b>a)text=text.slice(0,a)+text.slice(b);
  text=text.replace(/ data-[\w-]+="[^"]*"/g,'');
  // as the site shows them: old upgrade cards renamed (APP-29), opponent cards told from the opponent's side
  const swap=s=>s.replace(/나 (?=\d)/g,'__P__ ').replace(/상대 (?=\d)/g,'나 ').replace(/__P__ /g,'상대 ');
  const strings=[...data].flatMap(s=>[s,s.replace(/궁사 공격/g,'원거리 공격'),swap(s)]).sort((x,y)=>y.length-x.length);
  for(const s of strings)text=text.split(esc(s)).join('').split(s).join('');
  return [...new Set(text.match(/[^<>"]*[\uac00-\ud7a3][^<>"]*/g)||[])];
}

test('English: the list line and the analysis window have no Hangul outside the parts left for later',async()=>{
  const ctx=await loadSite();
  const main=json('data/report.json'),old=json('data/profiles/199325/report.json'),ranked=json('data/ranked-benchmarks.json');
  const oldest=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/old_revision_match.json'),'utf8'));
  ctx.__app.setRanked(ranked);
  const rankedStrings=dataStrings(ranked);
  const samples=[old.matches.find(m=>!m.analysis),oldest,...main.matches.slice(0,25),main.matches.find(m=>m.analysis?.engine_income)].filter(Boolean);
  ctx.SSAPOI18n.setLang('en',false);
  try{
    for(const m of samples){
      ctx.__app.setReport({profile:{id:26260702,name:'ssapo'},matches:[m]});
      const data=new Set([...dataStrings(m),...rankedStrings]);
      const html=ctx.__app.workspaceHtml(m);
      assert.doesNotMatch(html,/undefined|NaN|\[object Object\]/,String(m.id));
      assert.deepEqual(leftover(html,data),[],`analysis window #${m.id}`);
      const line=ctx.__app.verdictLine(m)+ctx.__app.matchCivs(m)+ctx.__app.kindBadge(m)+ctx.__app.rankedText(m)+ctx.__app.rankedText(m,true)+(ctx.SSAPOHousing.badge(m.analysis?.housing)||'');
      assert.deepEqual(leftover(line,data),[],`list line #${m.id}`);
    }
  }finally{ctx.SSAPOI18n.setLang('ko',false);}
});

test('both languages draw the same sections in the same order',async()=>{
  const ctx=await loadSite();
  const main=json('data/report.json');
  ctx.__app.setRanked(json('data/ranked-benchmarks.json'));
  const sections=html=>[...html.matchAll(/data-section="([^"]+)"/g)].map(x=>x[1]);
  for(const m of [main.matches[0],main.matches.find(m=>m.analysis?.engine_income)].filter(Boolean)){
    ctx.__app.setReport({profile:{id:26260702,name:'ssapo'},matches:[m]});
    const ko=sections(ctx.__app.workspaceHtml(m));
    ctx.SSAPOI18n.setLang('en',false);
    try{assert.deepEqual(sections(ctx.__app.workspaceHtml(m)),ko,String(m.id));}finally{ctx.SSAPOI18n.setLang('ko',false);}
  }
});

test('the verdict takes a language and keeps its tone and kind',()=>{
  const V=require('../site/verdict.js');
  const main=json('data/report.json');
  for(const m of main.matches.slice(0,40)){
    const ko=V.of(m,'ko'),en=V.of(m,'en');
    assert.equal(en.tone,ko.tone);assert.equal(en.kind,ko.kind);
    assert.doesNotMatch(en.text+en.short+en.label+V.feudal(m,'en')+V.engine(m,'en'),HANGUL,String(m.id));
    assert.match(ko.label,/ · 가장 큰 차이$/);
  }
});
