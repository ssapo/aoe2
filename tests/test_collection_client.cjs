const {test}=require('node:test'),assert=require('node:assert/strict');
const create=require('../site/collection-client.js');const id=199325,key='a'.repeat(32),response=(body,ok=true)=>({ok,json:async()=>body});
function harness(fetch){let clock=0;const states=[],reports=[];const client=create({fetch,onState:s=>states.push(s),applyReport:async r=>reports.push(r),wait:async ms=>{clock+=ms;},now:()=>clock});return {client,states,reports};}
test('one click warms server, posts once and displays exact profile',async()=>{
 const calls=[];const h=harness(async(url,options)=>{calls.push([url,options]);if(url.endsWith('/health'))return response({status:'ok'});if(url.endsWith('/collect'))return response({job_id:key,profile_id:id});return response({state:'complete',profile_id:id,report:{profile:{id},matches:[]}});});
 await h.client.start('https://example.onrender.com',id);assert.equal(calls.filter(x=>x[1]?.method==='POST').length,1);assert.equal(h.reports.length,1);assert.equal(h.states.at(-1),'complete');
});
test('rate limit does not start a poll or erase prior results',async()=>{
 const h=harness(async url=>url.endsWith('/health')?response({status:'ok'}):response({error:'busy'},false));await assert.rejects(h.client.start('https://example.onrender.com',id),/busy/);assert.equal(h.reports.length,0);assert(!h.states.includes('complete'));
});
test('account mismatch is never applied',async()=>{
 const h=harness(async url=>url.endsWith('/health')?response({status:'ok'}):url.endsWith('/collect')?response({job_id:key,profile_id:id}):response({profile_id:id,state:'complete',report:{profile:{id:1},matches:[]}}));await assert.rejects(h.client.start('https://example.onrender.com',id));assert.equal(h.reports.length,0);
});
test('cancelled collection ignores an outstanding result',async()=>{
 let resolve;const h=harness(async url=>url.endsWith('/health')?response({status:'ok'}):url.endsWith('/collect')?response({job_id:key,profile_id:id}):new Promise(r=>{resolve=r;}));const task=h.client.start('https://example.onrender.com',id);while(!resolve)await new Promise(r=>setImmediate(r));h.client.stop();resolve(response({profile_id:id,state:'complete',report:{profile:{id},matches:[]}}));await task;assert.equal(h.reports.length,0);
});
test('the server answer about publishing (DEC-01) reaches the page with the complete state',async()=>{
 const seen=[];const client=create({fetch:async url=>url.endsWith('/health')?response({status:'ok'}):url.endsWith('/collect')?response({job_id:key,profile_id:id}):response({state:'complete',profile_id:id,shared:'requested',report:{profile:{id},matches:[]}}),
  onState:(s,shared)=>seen.push([s,shared]),applyReport:async()=>{},wait:async()=>{},now:()=>0});
 await client.start('https://example.onrender.com',id);assert.deepEqual(seen.at(-1),['complete','requested']);
});
// APP-28: progress of a running collection
const view=create.progressView;
test('running job progress reaches the page and the bar never goes backwards',async()=>{
 const answers=[{state:'queued',profile_id:id,progress:{stage:'queued',label:'대기 중',fraction:0}},
  {state:'running',profile_id:id,progress:{stage:'analyse',label:'분석 중',current:1,total:2,match_id:525387497,fraction:0.4}},
  {state:'running',profile_id:id,progress:{stage:'download',label:'리플 받는 중',current:2,total:2,match_id:525387498,fraction:0.2}},
  {state:'complete',profile_id:id,report:{profile:{id},matches:[]}}];
 const seen=[];const client=create({fetch:async url=>url.endsWith('/health')?response({status:'ok'}):url.endsWith('/collect')?response({job_id:key,profile_id:id}):response(answers.shift()),
  onState:(s,shared,info)=>seen.push([s,info?.progress??null]),applyReport:async()=>{},wait:async()=>{},now:()=>0});
 await client.start('https://example.onrender.com',id);
 assert.deepEqual(seen.map(x=>x[0]),['waking','requesting','running','running','running','running','complete']);
 assert.equal(seen[2][1],null);assert.equal(seen[3][1].stage,'queued');assert.equal(seen[4][1].fraction,0.4);
 assert.equal(seen[5][1].stage,'download');assert.equal(seen[5][1].fraction,0.4);
});
test('an older server without progress keeps the old text and a moving bar',async()=>{
 const seen=[];let polls=0;const client=create({fetch:async url=>url.endsWith('/health')?response({status:'ok'}):url.endsWith('/collect')?response({job_id:key,profile_id:id}):response(++polls<3?{state:'running',profile_id:id}:{state:'complete',profile_id:id,report:{profile:{id},matches:[]}}),
  onState:(s,shared,info)=>seen.push([s,info]),applyReport:async()=>{},wait:async()=>{},now:()=>0});
 await client.start('https://example.onrender.com',id);
 const running=seen.filter(x=>x[0]==='running');assert.equal(running.length,3);assert(running.every(x=>x[1].progress===null));
 const shown=view('running',running[0][1]);assert.equal(shown.fraction,null);assert.equal(shown.title,'경기와 리플을 분석하고 있어요');assert.equal(shown.step,null);assert.equal(shown.done,1);
 assert.equal(view('running',{progress:'nonsense'}).fraction,null);assert.equal(view('running',{}).fraction,null);
});
test('every state has the same parts: title, hint, elapsed, bar value, five steps',()=>{
 const states=[['waking',{}],['waking',{elapsedMs:20000}],['requesting',{}],['running',{}],['running',{progress:{stage:'queued',label:'대기 중',fraction:0}}],
  ['running',{progress:{stage:'listing',label:'경기 목록 받는 중',fraction:0}}],['running',{progress:{stage:'wrapup',label:'문명·상대 ELO 확인 중',fraction:.85}}],
  ['running',{progress:{stage:'new-stage',fraction:.5}}],['complete',{}],['complete',{shared:'requested'}],['failed',{message:'busy'}]];
 for(const [state,info] of states){
  const v=view(state,info);assert.deepEqual(Object.keys(v).sort(),['done','elapsed','fraction','hint','step','steps','title','tone'],state);
  assert.deepEqual(v.steps,['서버','목록','리플','분석','저장']);assert(v.title&&v.hint,state);assert(v.fraction===null||v.fraction>=0&&v.fraction<=1);
  assert(v.step===null||v.step>=0&&v.step<5);assert(['busy','updated','failed'].includes(v.tone));
 }
});
test('stage lines, steps and the cold start line',()=>{
 assert.equal(view('waking',{elapsedMs:1000}).title,'수집 서버에 연결하는 중');
 const cold=view('waking',{elapsedMs:9000});assert.equal(cold.title,'서버를 깨우는 중(처음엔 30~60초)');assert.equal(cold.step,0);assert.equal(cold.fraction,null);assert.equal(cold.elapsed,'0:09');
 const download=view('running',{elapsedMs:75000,progress:{stage:'download',label:'리플 받는 중',current:1,total:2,match_id:525387497,fraction:.05}});
 assert.equal(download.title,'리플 받는 중 · 1/2');assert.equal(download.step,2);assert.equal(download.done,2);assert.equal(download.elapsed,'1:15');assert.equal(download.fraction,.05);
 const analyse=view('running',{progress:{stage:'analyse',label:'분석 중',current:2,total:2,match_id:525387497,fraction:.57}});
 assert.equal(analyse.title,'분석 중 · 2/2 · #525387497');assert.equal(analyse.step,3);
 assert.equal(view('running',{progress:{stage:'engine',label:'엔진 재현 중',current:1,total:1,match_id:7,fraction:.6}}).title,'엔진 재현 중 · 1/1 · #7');
 assert.equal(view('running',{progress:{stage:'queued',label:'대기 중',fraction:0}}).step,1);
 assert.equal(view('running',{progress:{stage:'listing',label:'경기 목록 받는 중',current:0,total:0,fraction:0}}).title,'경기 목록 받는 중');
 const save=view('running',{progress:{stage:'save',label:'저장 중',current:2,total:2,fraction:.95}});assert.equal(save.title,'저장 중');assert.equal(save.step,4);
 assert.equal(view('running',{progress:{stage:'analyse',label:'분석 중',fraction:9}}).fraction,1);
 const arriving=view('running',{progress:{stage:'done',label:'완료',current:2,total:2,fraction:1}});assert.equal(arriving.title,'결과를 불러오는 중');assert.equal(arriving.fraction,.97);assert.equal(arriving.step,4);
 const unknown=view('running',{progress:{stage:'constructor',fraction:.3}});assert.equal(unknown.step,null);assert.equal(unknown.title,'수집 중');
 const done=view('complete',{shared:'requested'});assert.equal(done.fraction,1);assert.equal(done.done,5);assert.equal(done.tone,'updated');assert.match(done.hint,/공개 수집을 요청/);
 const failed=view('failed',{message:'다른 수집을 진행 중이에요.',last:analyse});
 assert.equal(failed.tone,'failed');assert.equal(failed.step,3);assert.equal(failed.fraction,.57);assert.equal(failed.hint,'다른 수집을 진행 중이에요.');
 const early=view('failed',{message:'x',last:cold});assert.equal(early.fraction,0);assert.equal(early.step,0);
});
test('the page has the bar and the five steps, and the script versions were raised',()=>{
 const fs=require('node:fs'),path=require('node:path'),html=fs.readFileSync(path.join(__dirname,'../site/index.html'),'utf8');
 const box=html.match(/<section id="collection-feedback"[\s\S]*?<\/section>/)[0];
 assert.match(box,/id="collection-bar"[^>]*role="progressbar"[^>]*aria-valuemin="0"[^>]*aria-valuemax="100"/);
 assert.equal((box.match(/<li[ >]/g)||[]).length,view('waking').steps.length);
 for(const idName of ['collection-title','collection-elapsed','collection-percent','collection-steps','collection-hint','collection-dismiss'])assert(box.includes(`id="${idName}"`),idName);
 assert.match(html,/collection-client\.js\?v=20261205-progress/);assert.ok(Number(html.match(/app\.js\?v=(\d{8})/)?.[1])>=20261205,'app.js version raised since the progress bar');
});
