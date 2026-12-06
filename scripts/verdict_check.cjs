// APP-33: how often each signal of site/verdict.js points at the winner, on every published 1v1 match.
// The result is hidden from the signal; 50% would mean it says nothing. Run: node scripts/verdict_check.cjs
const fs=require('fs'),path=require('path');
const V=require('../site/verdict.js');
const data=path.join(__dirname,'../site/data');
const files=[path.join(data,'report.json'),...fs.readdirSync(path.join(data,'profiles')).map(p=>path.join(data,'profiles',p,'report.json'))].filter(f=>fs.existsSync(f));
const stats={},seen=new Set();
for(const file of files)for(const m of JSON.parse(fs.readFileSync(file,'utf8')).matches){
  const a=m.analysis;
  if(!a||!['win','loss'].includes(m.result)||a.opponents?.length!==1||seen.has(m.id))continue;
  seen.add(m.id);
  for(const s of V.signals(a,a.opponents[0],a.duration_game_seconds)){
    if(s.worse===null)continue;
    const row=stats[s.kind]||(stats[s.kind]=[0,0]);
    row[0]+=(s.worse?'loss':'win')===m.result?1:0;row[1]++;
  }
}
console.log(`matches ${seen.size}`);
for(const [kind,[hit,all]] of Object.entries(stats).sort((x,y)=>y[1][0]/y[1][1]-x[1][0]/x[1][1]))
  console.log(`${kind.padEnd(12)} ${String(hit).padStart(4)}/${String(all).padEnd(4)} ${Math.round(hit/all*100)}%`);
