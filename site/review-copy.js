/* Localize the known report sentences written by older collectors. Match whole clauses before
   translating labels so the numbers and research order times keep their original meaning. */
(function(root){
  'use strict';
  const I=root.SSAPOI18n||(typeof module==='object'?require('./i18n.js'):null);
  const HANGUL=/[가-힣]/;
  const labels={
    '암흑':'Dark','봉건':'Feudal','성주':'Castle','왕정':'Imperial','나':'Me','내':'Me','상대':'Opponent',
    '전투':'Military','경제':'Economy','근접 공격':'Melee attack','보병 방어':'Infantry armor',
    '기병 방어':'Cavalry armor','원거리 공격':'Ranged attack','궁사 공격':'Ranged attack','궁사 방어':'Archer armor',
    '나무':'Wood','농장':'Farming','금 채광':'Gold mining','돌 채광':'Stone mining','수레':'Wheelbarrow / Hand Cart',
    '사육술':'Husbandry','혈통':'Bloodlines','탄도학':'Ballistics','식량':'food','목재':'wood','돌':'stone',
    '없음':'None','첫 병력':'First military unit','첫 병력 생산 요청':'First military production order','성주 때 병력':'Castle Age military',
    '주민 생산 끊김':'Villager production pauses','업그레이드':'Upgrades',
    '둘 다 성주에 간 경기에서만 비교해요':'Both players need to reach Castle Age to compare.',
    '같이 누른 업그레이드가 없어요':'No shared upgrade orders.',
    '둘 다 누른 업그레이드가 없어요':'Neither player ordered upgrades.',
    '둘 다 병력이 없던 초반':'Neither player ordered early military.',
    '끊긴 길이가 비슷해요':'The pauses were similar in length.',
    '비슷하게 요청':'Similar order counts',
    '거의 같은 시각':'Almost the same time',
    '둘 다 병력 생산 요청이 없어요':'Neither player ordered military.',
    '분당 병력 요청이 비슷해요':'Similar military orders per minute',
    '이어 한 경기라 이 구간 기록이 없어요':'This window is unavailable in a restored game.',
    '생산 수량을 읽지 못한 명령이 있어 비교하지 않아요':'Some order quantities are unavailable.',
    '시대를 먼저 올린 뒤 병력과 업그레이드도 바로 준비했는지 살펴보세요.':'Check whether military and upgrades followed the earlier age-up.',
    '첫 병종이나 빌드가 다르면 준비 시간도 달라져요. 어떤 병력을 먼저 준비했는지 함께 보세요.':'Different openers take different amounts of time. Compare the first unit types, too.',
    '요청한 수는 실제로 나온 수와 다를 수 있어요. 그 병력이 언제 어디로 갔는지 지도에서 확인해 보세요.':'Order counts can differ from completed units. Check when and where the units went on the map.',
    '당시 생산 대기열과 인구 제한을 확인해 보세요. 여러 명을 한 번에 예약했다면 TC는 쉬지 않았을 수 있어요.':'Check the queue and population limit. A batch of villager orders can keep the Town Center working.',
    '이 업그레이드가 필요한 병력으로 언제 싸웠는지 보세요. 연구가 끝나기 전에 교전했는지도 확인해 보세요.':'Review when those units fought and whether the research had finished.',
    '요청한 병력이 언제 전장에 도착했는지 돌려보세요. 많이 요청한 것과 교전에서 잘 싸운 것은 따로 봐야 해요.':'Check when units arrived at the fight. Order volume and combat performance tell different stories.',
    '먼저 올라간 쪽이 그 시간 동안 새 병력·기술을 썼는지 살펴보세요.':'Check whether the player who aged up first used the new units or technologies during that window.',
    '군사 건물을 언제 짓고 생산을 눌렀는지 돌려보세요.':'Rewind to check when military buildings and production were ordered.',
    '같은 맵과 빌드로 초반만 세 번 연습해 보세요. 주민 생산, 베틀, 건물 순서를 적어두면 어디서 늦어지는지 찾기 쉬워요.':'Practice the opening three times on the same map and build. Note villager production, Loom and building order.',
    '시대가 같이 바뀐 판은 그 뒤 첫 병력과 업그레이드에서 갈려요.':'When age-up times are close, compare the first units and upgrades that follow.',
    '생산 건물 조작보다 봉건을 누르기 전 빌드를 먼저 살펴보세요.':'Review the build before clicking Feudal.',
    '첫 병종이 달라요. 준비에 드는 시간이 다른 빌드라 시각만으로 잘잘못을 가리기 어려워요.':'The first unit types differ. Their builds take different amounts of preparation.',
    '병종은 달라요. 어느 쪽 병력이 먼저 상대 진영에 닿았는지가 갈라요.':'Unit types differ. Check which reached the other side first.',
    '합계는 반대예요. 성주에 머문 시간이 길어서 쌓인 수라, 생산 속도는 분당 숫자로 보세요.':'The totals point the other way because the time in Castle Age differs. Use the per-minute rates.',
    '각자 성주였던 구간이라 길이가 달라요.':'Each player spent a different length of time in Castle Age.',
  };
  const name=s=>labels[s]??s;
  const subject=s=>s==='나'||s==='내'||s==='내가'||s==='나는'?'I':'The opponent';
  const duration=s=>s.replace(/(\d+)분/g,'$1 min').replace(/(\d+)초/g,'$1 sec');
  const rules=[
    [/^(봉건|성주|왕정) 도달$/,(_,a)=>name(a)+' reached'],
    [/^다음 판은 봉건 (\d+)초 빠르게$/,(_,n)=>'Next game: reach Feudal '+n+' sec earlier'],
    [/^(\d+)분까지 병력$/,'Military by $1 min'],
    [/^둘 다 (봉건|성주|왕정)에 가지 않았어요$/,(_,a)=>'Neither player reached '+name(a)+' Age.'],
    [/^(나|상대)만 (봉건|성주|왕정)에 갔어요$/,(_,who,a)=> (who==='나'?'Only I reached ':'Only the opponent reached ')+name(a)+' Age.'],
    [/^(나|상대)만 병력을 요청했어요$/,(_,who)=>who==='나'?'Only I ordered military.':'Only the opponent ordered military.'],
    [/^(.+?) (빠름|늦음)$/,(_,d,dir)=>duration(d)+(dir==='빠름'?' earlier':' later')],
    [/^(내가|상대가) (분당 )?([\d.]+) 더 요청$/,(_,who,rate,n)=>subject(who)+' ordered '+n+' more'+(rate?' per minute':'')],
    [/^내가 먼저 (\d+)개 · 상대가 먼저 (\d+)개$/,'Earlier orders: me $1 · opponent $2'],
    [/^(\d+)개 먼저$/,'$1 earlier'],
    [/^분당 ([\d.]+)$/,'$1 per min'],
    [/^둘 다 (\d+)분 넘게 끊긴 구간이 없어요$/,'Neither side paused for over $1 min.'],
    [/^(내|상대) 주민 요청이 (.+?) 끊겼어요$/,(_,who,d)=>subject(who)+' paused villager orders for '+duration(d)+'.'],
    [/^(\d+)분 전에 끝난 경기예요$/,'The match ended before $1 min.'],
    [/^같이 누른 업그레이드는 모두 (\d+)분 안쪽 차이$/,'Shared upgrades were ordered within $1 min of each other.'],
    [/^시대업을 누르기 전 (\d+)분을 먼저 돌려보세요\. 주민 생산이 끊겼는지, 베틀이나 건물 순서가 달랐는지 살펴보면 좋아요\.$/,'Review the $1 min before clicking up. Check villager production, Loom and building order.'],
    [/^(나는|상대는) 주민을 (\d+)명 더 뽑고 올렸어요\. 늦은 만큼 경제가 커서, 실수라기보다 빌드 차이에 가까워요\.$/,(_,who,n)=>subject(who)+' trained '+n+' more villagers before aging up, suggesting a different build.'],
    [/^(나는|상대는) 주민도 (\d+)명 적은데 더 늦었어요\. 주민 생산이 끊겼거나 식량이 모자랐던 흐름이에요\.$/,(_,who,n)=>subject(who)+' aged up later with '+n+' fewer villagers, which may point to a pause or a food shortage.'],
    [/^주민 수는 같아요\. 같은 빌드에서 (나|상대) 쪽 시간이 밀렸어요\.$/,(_,who)=>'Villager counts matched; '+(who==='나'?'I reached the next age later.':'the opponent reached the next age later.')],
    [/^(나는|상대는) 누르기 전 인구가 (\d+)초 막혀 있었어요\.$/,(_,who,n)=>subject(who)+' was population-capped for '+n+' sec before clicking up.'],
    [/^시각은 같은데 주민은 (내가|상대가) (\d+)명 더 많았어요\. 같은 시간에 경제를 더 키운 쪽이에요\.$/,(_,who,n)=>subject(who)+' had '+n+' more villagers at a similar age-up time.'],
    [/^(나는|상대는) (봉건|성주)에서 병력을 (\d+) 더 요청하며 머물렀어요\. 병력에 쓴 만큼 시대가 늦은, 빌드 차이예요\.$/,(_,who,a,n)=>subject(who)+' stayed longer in '+name(a)+' Age and ordered '+n+' more military units.'],
    [/^(나는|상대는) (봉건|성주)에서 병력도 (\d+) 적게 요청했는데 더 늦었어요\. 경제가 밀렸거나 자원이 쌓여 있던 흐름이에요\.$/,(_,who,a,n)=>subject(who)+' stayed longer in '+name(a)+' Age despite ordering '+n+' fewer military units.'],
    [/^(봉건|성주) 병력 요청은 비슷해요\. 같은 흐름에서 (나|상대) 쪽 경제가 더 느렸어요\.$/,(_,a,who)=>'Similar military orders in '+name(a)+' Age; '+(who==='나'?'my economy was slower.':'the opponent’s economy was slower.')],
    [/^시각은 같은데 (내가|상대가) (봉건|성주)에서 병력을 (\d+) 더 요청했어요\. 같은 시간에 병력까지 뽑은 쪽이에요\.$/,(_,who,a,n)=>subject(who)+' ordered '+n+' more military units in '+name(a)+' Age at a similar age-up time.'],
    [/^(나는|상대는) (\d+)분까지 병력 요청이 없었어요\. 그 시간의 자원은 경제와 시대업으로 갔고, .*?의 병력이 그 사이에 피해를 줬는지가 승부처예요\.$/,(_,who,n)=>subject(who)+' issued no military orders by '+n+' min. Check whether the other side dealt damage in that window.'],
    [/^초반 압박은 (나|상대) 쪽이 더 컸어요\. .*? 막는 데 주민이나 자원을 얼마나 썼는지 보세요\.$/,(_,who)=>'Early pressure was stronger from '+(who==='나'?'my side':'the opponent')+'. Review the cost of defending it.'],
    [/^(나는|상대는) (그런 구간이 없었어요|더 짧았어요)\. 주민 한 명은 (\d+)초라 (\d+)명분의 시간이에요\.$/,(_,who,pause,s,n)=>subject(who)+(pause.startsWith('그런')?' had no such pause.':' had a shorter pause.')+' At '+s+' sec per villager, that is time for about '+n+' villagers.'],
    [/^차이의 대부분은 봉건 도달 시각에서 왔어요\. 봉건이 된 뒤 준비 시간은 (.*?) 차이로 비슷해요\.$/,(_,d)=>'Most of the gap came from reaching Feudal. Preparation times differed by '+duration(d)+'.'],
    [/^봉건이 된 뒤 첫 병력까지 (내가|상대가) (.*?) 더 걸렸어요\. 군사 건물을 언제 지었는지에서 갈렸어요\.$/,(_,who,d)=>subject(who)+' took '+duration(d)+' longer to order military after reaching Feudal. Check military building timings.'],
    [/^(나|상대) (\d+:\d+)\.$/,(_,who,t)=>name(who)+' '+t+'.'],
    [/^나 (\d+:\d+) · 상대 (\d+:\d+)\.$/,'Me $1 · Opponent $2.'],
    [/^누를 때 주민 나 (\d+) · 상대 (\d+)\.$/,'Villagers at age-up order: me $1 · opponent $2.'],
    [/^(봉건|성주)에 머문 시간 나 (.*?) · 상대 (.*?)\.$/,(_,a,x,y)=>'Time in '+name(a)+' Age: me '+duration(x)+' · opponent '+duration(y)+'.'],
    [/^그동안 병력 요청 나 (\d+) · 상대 (\d+)\.$/,'Military orders in that window: me $1 · opponent $2.'],
    [/^추가 TC 건설 명령 나 (\d+) · 상대 (\d+)\.$/,'Extra Town Center orders: me $1 · opponent $2.'],
    [/^(나는|상대는) 누르기 전 (\d+)분 안에 시장 이용\((.*)\)\.$/,(_,who,n,orders)=>subject(who)+' used the market within '+n+' min of clicking up ('+orders.replace(/(식량|목재|돌) (\d+) (구매|판매)/g,(_,res,count,act)=>(act==='구매'?'bought ':'sold ')+count+' '+name(res))+').'],
    [/^첫 병력 생산 요청 · 나 (.*?) · 상대 (.*?)\.$/,'First military order: me $1 · opponent $2.'],
    [/^봉건이 된 뒤 첫 요청까지 나 (.*?) · 상대 (.*?)\.$/,(_,x,y)=>'Time from Feudal to first military order: me '+duration(x)+' · opponent '+duration(y)+'.'],
    [/^(\d+)분까지 병력 생산 요청 · 나 (\d+) · 상대 (\d+)\.$/,'Military orders by $1 min: me $2 · opponent $3.'],
    [/^나 (\d+) \((.*?)\) · 상대 (\d+) \((.*?)\)\.$/,'Me $1 ($2) · Opponent $3 ($4).'],
    [/^분당으로는 나 ([\d.]+) · 상대 ([\d.]+)\.$/,'Per minute: me $1 · opponent $2.'],
    [/^가장 길게 주민 요청이 없던 구간 · 나 (.*?) · 상대 (.*?)\. (\d+)분 전, 시대업·TC 연구 중이 아닌 구간만 셌어요\.$/,
      (_,a,b,n)=>'Longest villager order pause: me '+duration(name(a))+' · opponent '+duration(name(b))+'. Before '+n+' min, excluding age-up and Town Center research.'],
    [/^이번 (.*?) → 연습 목표 (.*?)\.$/,'This match $1 → Practice goal $2.'],
    [/^이번 기록에서 (\d+)초 줄여보는 연습 목표예요\.$/,'Aim to cut $1 sec from this result.'],
    [/^전투·경제 업그레이드 (\d+)개의 연구를 누른 시각이에요\..*차이 난 것만 적어요\.$/s,'Order times for $1 military and economic upgrades. The first rows show each side’s highest level and order time. Later repeated orders replace earlier ones. The remaining rows show gaps over one minute.'],
  ];
  const termPattern=Object.keys(labels).filter(k=>k.length<10).sort((a,b)=>b.length-a.length).join('|');
  function row(text){
    // Only use word substitutions for the structured rows whose syntax we know.
    if(!/^(?:.+: 나 \d+단계 ·|.+: 나 \d+단계 \d+:|.+: (내가|상대가) .+ 먼저 \(|(?:나|상대)만 누름:)/.test(text))return null;
    return duration(text.replace(/(\d+)단계/g,'Level $1').replace(/(.+?): (내가|상대가) (.*?) 먼저 \((.*?)\)$/,(_,tech,who,gap,times)=>tech+': '+subject(who)+' ordered it '+gap+' earlier ('+times+')')
      .replace(/^나만 누름:/,'Only I ordered:').replace(/^상대만 누름:/,'Only opponent ordered:')
      .replace(new RegExp(termPattern,'g'),name));
  }
  function translate(text){
    if(typeof text!=='string'||!HANGUL.test(text))return text;
    if(Object.hasOwn(labels,text))return labels[text];
    for(const [pattern,replace] of rules){
      if(pattern.test(text)){
        const result=text.replace(pattern,replace);
        if(!HANGUL.test(result))return result;
      }
    }
    const blocked=text.match(/^(.*\.) ((?:나는|상대는) 누르기 전 인구가 \d+초 막혀 있었어요\.)$/);
    if(blocked)return translate(blocked[1])+' '+translate(blocked[2]);
    const combined=text.split(/(?<=\.) (?=[^\d])/);
    if(combined.length>1){
      const parts=combined.map(translate);
      if(parts.every(s=>!HANGUL.test(s)))return parts.join(' ');
    }
    return row(text)??duration(text);
  }
  function display(text, fallback='English wording is unavailable for this older report entry.'){
    if(I?.lang()!=='en'||typeof text!=='string')return text;
    const result=translate(text);
    return HANGUL.test(result)?fallback:result;
  }
  const api={display,translate};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.SSAPOReviewCopy=api;
})(typeof window==='undefined'?globalThis:window);
