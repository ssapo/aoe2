(function(root){
 'use strict';
 // APP-28: the feedback box shows the same parts in every state - stage line, elapsed time, bar, steps, hint.
 const STEPS=['서버','목록','리플','분석','저장'];
 // APP-34: the texts come from i18n.js (the page's language)
 const I18N=()=>root.SSAPOI18n||(typeof module==='object'&&typeof require==='function'?require('./i18n.js'):null);
 const T=(key,params)=>{const i=I18N();return i?i.t(key,params):key;};
 const STAGE_STEP={queued:1,starting:1,listing:1,download:2,analyse:3,engine:3,wrapup:4,save:4,done:4};
 function elapsedText(ms){const s=Math.max(0,Math.floor((Number(ms)||0)/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
 // state: waking | requesting | running | complete | failed. info: {progress (from the server, may be missing on an
 // older server), elapsedMs, shared, message, last (the last busy view, kept for the failed state)}.
 // Returns {title, hint, elapsed, fraction (0-1, null = not known: moving bar), step (current index or null),
 // done (steps finished), steps, tone}.
 function progressView(state,info={}){
  const elapsedMs=Number(info.elapsedMs)||0,base={steps:STEPS,elapsed:elapsedText(elapsedMs),tone:'busy'};
  if(state==='waking')return {...base,step:0,done:0,fraction:null,title:T(elapsedMs<4000?'cc.connecting':'cc.waking'),hint:T('cc.wakingHint')};
  if(state==='requesting')return {...base,step:0,done:0,fraction:null,title:T('cc.requesting'),hint:T('cc.wait')};
  if(state==='complete')return {...base,tone:'updated',step:null,done:STEPS.length,fraction:1,title:T('cc.complete'),hint:T(info.shared==='requested'?'cc.shared':'cc.local')};
  if(state==='failed'){
   const last=info.last||{};
   return {...base,tone:'failed',step:Number.isInteger(last.step)?last.step:null,done:Number.isInteger(last.done)?last.done:0,fraction:Number.isFinite(last.fraction)?last.fraction:0,title:T('cc.failed'),hint:info.message||T('cc.retry')};
  }
  const p=info.progress&&typeof info.progress==='object'&&typeof info.progress.stage==='string'?info.progress:null;
  // an older server sends no progress: the old text and a moving bar
  if(!p)return {...base,step:null,done:1,fraction:null,title:T('cc.analysing'),hint:T('cc.doneHint')};
  const step=Object.hasOwn(STAGE_STEP,p.stage)?STAGE_STEP[p.stage]:null,english=I18N()?.lang()==='en',parts=[english&&Object.hasOwn(STAGE_STEP,p.stage)&&p.stage!=='done'?T('cc.stage.'+p.stage):typeof p.label==='string'&&p.label?p.label:T('cc.collecting')];
  const total=Number(p.total)||0,current=Number(p.current)||0;
  if(['download','analyse','engine'].includes(p.stage)&&total>0)parts.push(current+'/'+total);
  if(['analyse','engine'].includes(p.stage)&&Number.isInteger(p.match_id))parts.push('#'+p.match_id);
  // the collector is done but the result is still on its way to this page: not 100% yet
  if(p.stage==='done')parts[0]=T('cc.loading');
  const fraction=Number.isFinite(p.fraction)?Math.min(p.stage==='done'?.97:1,Math.max(0,p.fraction)):null;
  return {...base,step,done:step===null?1:step,fraction,title:parts.join(' · '),hint:T(p.stage==='queued'?'cc.queuedHint':'cc.doneHint')};
 }
 function createClient({fetch:request=root.fetch.bind(root),onState,applyReport,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
  let generation=0;
  const stop=()=>{generation++;};
  async function start(endpoint,profileId){
   const mine=++generation,active=()=>mine===generation;
   if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(endpoint))throw Error(T('cc.noServer'));
   const began=now();onState('waking');
   let ready=false;
   while(active()&&now()-began<120000){
    try{const r=await request(endpoint+'/health',{signal:AbortSignal.timeout(20000)});ready=r.ok&&(await r.json()).status==='ok';if(ready)break;}catch(e){}
    await wait(3000);
   }
   if(!active())return;
   if(!ready)throw Error(T('cc.noWake'));
   onState('requesting');
   // One explicit POST; uncertain writes are never replayed automatically.
   const response=await request(endpoint+'/collect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile_id:profileId}),signal:AbortSignal.timeout(20000)});
   const job=await response.json();if(!active())return;
   if(!response.ok)throw Error(job.error||T('cc.notAccepted'));
   if(!/^[a-f0-9]{32}$/.test(job.job_id)||job.profile_id!==profileId)throw Error(T('cc.badReply'));
   let progress=null,best=0;
   while(active()&&now()-began<480000){
    onState('running',undefined,{progress});await wait(2500);if(!active())return;
    const result=await request(endpoint+'/jobs/'+job.job_id,{signal:AbortSignal.timeout(20000)});const data=await result.json();if(!active())return;
    if(!result.ok||data.profile_id!==profileId)throw Error(data.error||T('cc.noStatus'));
    if(data.state==='failed')throw Error(data.message||T('cc.couldNot'));
    // the bar never goes backwards, whatever a single answer says
    if(data.progress&&typeof data.progress==='object'){best=Math.max(best,Math.min(1,Number(data.progress.fraction)||0));progress={...data.progress,fraction:best};}
    if(data.state==='complete'){
     if(data.report?.profile?.id!==profileId||!Array.isArray(data.report.matches)||data.report.sync_error)throw Error(T('cc.wrongProfile'));
     await applyReport(data.report);if(active())onState('complete',data.shared);return;
    }
   }
   if(active())throw Error(T('cc.tooLong'));
  }
  return {start,stop};
 }
 createClient.progressView=progressView;
 if(typeof module==='object'&&module.exports)module.exports=createClient;else root.createCollectionClient=createClient;
})(typeof window==='undefined'?globalThis:window);
