(function(root){
 'use strict';
 // APP-28: the feedback box shows the same parts in every state - stage line, elapsed time, bar, steps, hint.
 const STEPS=['서버','목록','리플','분석','저장'];
 const STAGE_STEP={queued:1,starting:1,listing:1,download:2,analyse:3,engine:3,wrapup:4,save:4,done:4};
 function elapsedText(ms){const s=Math.max(0,Math.floor((Number(ms)||0)/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
 // state: waking | requesting | running | complete | failed. info: {progress (from the server, may be missing on an
 // older server), elapsedMs, shared, message, last (the last busy view, kept for the failed state)}.
 // Returns {title, hint, elapsed, fraction (0-1, null = not known: moving bar), step (current index or null),
 // done (steps finished), steps, tone}.
 function progressView(state,info={}){
  const elapsedMs=Number(info.elapsedMs)||0,base={steps:STEPS,elapsed:elapsedText(elapsedMs),tone:'busy'};
  if(state==='waking')return {...base,step:0,done:0,fraction:null,title:elapsedMs<4000?'수집 서버에 연결하는 중':'서버를 깨우는 중(처음엔 30~60초)',hint:'서버가 쉬고 있었다면 깨어나는 데 시간이 걸려요. 이 화면을 그대로 두면 이어서 수집해요.'};
  if(state==='requesting')return {...base,step:0,done:0,fraction:null,title:'수집을 요청하는 중',hint:'잠시만 기다려 주세요.'};
  if(state==='complete')return {...base,tone:'updated',step:null,done:STEPS.length,fraction:1,title:'수집 결과를 불러왔어요',hint:info.shared==='requested'?'다른 기기에도 보이도록 공개 수집을 요청했어요. 보통 10~20분 뒤 공개 기록에 들어가요.':'새 결과는 이 브라우저에 저장되고 공개 기록과 경기별로 합쳐져요. 다른 기기에서는 공개 수집에 들어간 경기만 보여요.'};
  if(state==='failed'){
   const last=info.last||{};
   return {...base,tone:'failed',step:Number.isInteger(last.step)?last.step:null,done:Number.isInteger(last.done)?last.done:0,fraction:Number.isFinite(last.fraction)?last.fraction:0,title:'수집을 시작하거나 완료하지 못했어요',hint:info.message||'잠시 후 다시 눌러주세요.'};
  }
  const p=info.progress&&typeof info.progress==='object'&&typeof info.progress.stage==='string'?info.progress:null;
  // an older server sends no progress: the old text and a moving bar
  if(!p)return {...base,step:null,done:1,fraction:null,title:'경기와 리플을 분석하고 있어요',hint:'완료되면 이 화면에 결과를 표시해요.'};
  const step=Object.hasOwn(STAGE_STEP,p.stage)?STAGE_STEP[p.stage]:null,parts=[typeof p.label==='string'&&p.label?p.label:'수집 중'];
  const total=Number(p.total)||0,current=Number(p.current)||0;
  if(['download','analyse','engine'].includes(p.stage)&&total>0)parts.push(current+'/'+total);
  if(['analyse','engine'].includes(p.stage)&&Number.isInteger(p.match_id))parts.push('#'+p.match_id);
  // the collector is done but the result is still on its way to this page: not 100% yet
  if(p.stage==='done')parts[0]='결과를 불러오는 중';
  const fraction=Number.isFinite(p.fraction)?Math.min(p.stage==='done'?.97:1,Math.max(0,p.fraction)):null;
  return {...base,step,done:step===null?1:step,fraction,title:parts.join(' · '),hint:p.stage==='queued'?'앞선 수집이 끝나면 바로 시작해요.':'완료되면 이 화면에 결과를 표시해요.'};
 }
 function createClient({fetch:request=root.fetch.bind(root),onState,applyReport,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
  let generation=0;
  const stop=()=>{generation++;};
  async function start(endpoint,profileId){
   const mine=++generation,active=()=>mine===generation;
   if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(endpoint))throw Error('수집 서버가 아직 연결되지 않았어요.');
   const began=now();onState('waking');
   let ready=false;
   while(active()&&now()-began<120000){
    try{const r=await request(endpoint+'/health',{signal:AbortSignal.timeout(20000)});ready=r.ok&&(await r.json()).status==='ok';if(ready)break;}catch(e){}
    await wait(3000);
   }
   if(!active())return;
   if(!ready)throw Error('수집 서버를 깨우지 못했어요. 잠시 후 다시 눌러주세요.');
   onState('requesting');
   // One explicit POST; uncertain writes are never replayed automatically.
   const response=await request(endpoint+'/collect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile_id:profileId}),signal:AbortSignal.timeout(20000)});
   const job=await response.json();if(!active())return;
   if(!response.ok)throw Error(job.error||'수집 요청을 접수하지 못했어요.');
   if(!/^[a-f0-9]{32}$/.test(job.job_id)||job.profile_id!==profileId)throw Error('수집 요청 응답이 맞지 않아요.');
   let progress=null,best=0;
   while(active()&&now()-began<480000){
    onState('running',undefined,{progress});await wait(2500);if(!active())return;
    const result=await request(endpoint+'/jobs/'+job.job_id,{signal:AbortSignal.timeout(20000)});const data=await result.json();if(!active())return;
    if(!result.ok||data.profile_id!==profileId)throw Error(data.error||'수집 상태를 확인하지 못했어요.');
    if(data.state==='failed')throw Error(data.message||'수집하지 못했어요.');
    // the bar never goes backwards, whatever a single answer says
    if(data.progress&&typeof data.progress==='object'){best=Math.max(best,Math.min(1,Number(data.progress.fraction)||0));progress={...data.progress,fraction:best};}
    if(data.state==='complete'){
     if(data.report?.profile?.id!==profileId||!Array.isArray(data.report.matches)||data.report.sync_error)throw Error('결과 파일의 계정이 맞지 않아요.');
     await applyReport(data.report);if(active())onState('complete',data.shared);return;
    }
   }
   if(active())throw Error('수집 결과를 기다리는 시간이 길어졌어요. 잠시 후 다시 확인해 주세요.');
  }
  return {start,stop};
 }
 createClient.progressView=progressView;
 if(typeof module==='object'&&module.exports)module.exports=createClient;else root.createCollectionClient=createClient;
})(typeof window==='undefined'?globalThis:window);
