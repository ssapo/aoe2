"""Evidence-linked coaching from recorded orders, not a game-state simulation."""
from statistics import median
from opening import classify

AGES = ('봉건', '성주', '왕정')
STAGES = ('암흑', '봉건', '성주', '왕정')
CIVILIAN = {'Villager', 'Fishing Ship', 'Trade Cart', 'Trade Cog', 'Transport Ship', 'Fishing Boat'}
TC_RESEARCH = {'Loom', 'Wheelbarrow', 'Hand Cart', 'Town Watch', 'Town Patrol', 'Feudal Age', 'Castle Age', 'Imperial Age'}
FIRST_UNIT_FAMILIES = {
    'Scout Cavalry': ('scouts', '정찰 기병'), 'Camel Scout': ('scouts', '정찰 기병'),
    'Archer': ('archers', '궁사'), 'Skirmisher': ('skirmishers', '척후병'),
    'Militia': ('militia', '시민군'), 'Man-at-Arms': ('militia', '보병'),
    'Spearman': ('spears', '창병'), 'Knight': ('knights', '기사'),
    'Eagle Scout': ('eagles', '독수리 정찰병'), 'Eagle Warrior': ('eagles', '독수리 전사'),
}
# APP-29 (user 12-05): the five blacksmith lines are shown as a line name + level number, never by tech name
TIERS = [('근접 공격', ('Forging', 'Iron Casting', 'Blast Furnace')),
         ('보병 방어', ('Scale Mail Armor', 'Chain Mail Armor', 'Plate Mail Armor')),
         ('기병 방어', ('Scale Barding Armor', 'Chain Barding Armor', 'Plate Barding Armor')),
         ('원거리 공격', ('Fletching', 'Bodkin Arrow', 'Bracer')),
         ('궁사 방어', ('Padded Archer Armor', 'Leather Archer Armor', 'Ring Archer Armor'))]
# follow-up (user 12-05 "경제는 똑같이 숫자로, 병사는 놉"): the five economy lines the same way; unit-line upgrades keep names
ECO_TIERS = [('나무', ('Double-Bit Axe', 'Bow Saw', 'Two-Man Saw')),
             ('농장', ('Horse Collar', 'Heavy Plow', 'Crop Rotation')),
             ('금 채광', ('Gold Mining', 'Gold Shaft Mining')),
             ('돌 채광', ('Stone Mining', 'Stone Shaft Mining')),
             ('수레', ('Wheelbarrow', 'Hand Cart'))]
TIER_TECHS = {tech: f'{label} {i}단계' for label, techs in TIERS + ECO_TIERS for i, tech in enumerate(techs, 1)}
TECHS = {**TIER_TECHS, 'Bloodlines': '혈통', 'Husbandry': '사육술', 'Ballistics': '탄도학'}


def research_times(metrics):
    """Tech -> time of its research command, by the rule the matchup card uses (civ-matchup.js cleanResearch):
    presses a few seconds apart are one command; a press well after the earlier one means the earlier research
    was cancelled, so the last one counts. Without a full timeline only the first press is known."""
    times = dict(metrics.get('first_research_commands') or {})
    last = {}
    events = [e for e in metrics.get('full_timeline') or []
              if e.get('kind') == 'RESEARCH' and e.get('label') and isinstance(e.get('seconds'), (int, float))]
    for e in sorted(events, key=lambda e: e['seconds']):
        label, at = str(e['label']), e['seconds']
        if label not in last or at - last[label] > 5:
            times[label] = at
        last[label] = at
    return times


def clock(t):
    return f'{int(t)//60}:{int(t)%60:02d}'


def reached(metrics, age):
    return (metrics.get('age_checkpoints') or {}).get(age, {}).get('reached_seconds')


def summarize(metrics, duration):
    timeline = metrics.get('full_timeline')
    if timeline is None:
        return {'available': False}
    queue = [e for e in timeline if e['kind'] in {'QUEUE', 'DE_QUEUE', 'MULTIQUEUE'}
             and isinstance(e.get('amount'), int) and not isinstance(e['amount'], bool) and e['amount'] > 0]
    military = [e for e in queue if e['label'] not in CIVILIAN and not e['label'].startswith('Unit ')]
    villagers = [e for e in queue if e['label'] == 'Villager']
    unknown = {e['label'] for e in timeline if e['kind'] in {'QUEUE', 'DE_QUEUE', 'MULTIQUEUE'} and (not isinstance(e.get('amount'), int) or isinstance(e.get('amount'), bool))}
    unknown_military = any(k not in CIVILIAN for k in unknown) or any(e['label'].startswith('Unit ') for e in queue)
    first = min(military, key=lambda e: e['seconds']) if military else None
    opening = classify(metrics, duration)
    restored = bool(metrics.get('recording_restored'))
    record_start = min((e['seconds'] for e in timeline),default=0) if restored else 0
    starts = [(record_start, '기록 구간' if restored else '암흑')] + [(reached(metrics, age), age) for age in AGES if reached(metrics, age) is not None]
    starts.sort()
    def stage_at(t):
        return next((name for at, name in reversed(starts) if at <= t), '암흑')
    def amount(events, stop=None):
        return sum(e['amount'] for e in events if stop is None or e['seconds'] <= stop)
    checkpoints = [{'seconds': t, 'villager_requests': None if 'Villager' in unknown else amount(villagers, t),
                    'military_requests': None if unknown_military else amount(military, t)}
                   for t in (300, 600, 900, 1200, 1500, 1800) if record_start <= t <= duration]
    phases = []
    for i, (at, name) in enumerate(starts):
        end = starts[i+1][0] if i+1 < len(starts) else duration
        if end <= at:
            continue
        def in_phase(e):
            return at <= e['seconds'] and (e['seconds'] < end or i==len(starts)-1 and e['seconds']==end)
        subset = [e for e in timeline if in_phase(e)]
        phases.append({'stage': name, 'start': at, 'end': end,
                       'villager_requests': None if 'Villager' in unknown else sum(e['amount'] for e in villagers if in_phase(e)),
                       'military_requests': None if unknown_military else sum(e['amount'] for e in military if in_phase(e)),
                       'research_kinds': len({e['label'] for e in subset if e['kind'] == 'RESEARCH'}),
                       'building_commands': sum(e['kind'] == 'BUILD' for e in subset)})
    research = [e for e in timeline if e['kind'] == 'RESEARCH' and e['label'] in TC_RESEARCH]
    transition = [(metrics.get('age_commands', {}).get(age), reached(metrics, age)) for age in AGES]
    gaps = []
    for left, right in zip(villagers, villagers[1:]):
        start, end = left['seconds'], right['seconds']
        if end-start < 60:
            continue
        overlaps_age = any(a is not None and b is not None and a < end and b > start for a,b in transition)
        nearby_research = any(start-120 <= e['seconds'] <= end for e in research)
        gaps.append({'start': start, 'end': end, 'seconds': round(end-start, 2), 'stage': stage_at(start),
                     'review_candidate': start < 1200 and left['amount'] == 1 and not overlaps_age and not nearby_research})
    feudal = reached(metrics, '봉건')
    return {'available': True, **opening,
            'first_military_seconds': first['seconds'] if first else None,
            'first_military_unit': first['label'] if first else None,
            'after_feudal_first_military_seconds': round(first['seconds']-feudal,2) if first and feudal is not None and first['seconds'] >= feudal else None,
            'villager_requests': None if 'Villager' in unknown else amount(villagers),
            'military_requests': None if unknown_military else amount(military),
            'military_types': len({e['label'] for e in military}),
            'research_kinds': len({e['label'] for e in timeline if e['kind'] == 'RESEARCH'}),
            'additional_tc_build_commands': metrics.get('building_orders', {}).get('Town Center', {}).get('commands', 0),
            'checkpoints': checkpoints, 'phases': phases, 'villager_command_gaps': gaps,
            'restored': bool(metrics.get('recording_restored'))}


def span(seconds):
    seconds = int(round(abs(seconds)))
    return f'{seconds}초' if seconds < 60 else f'{seconds//60}분 {seconds%60}초' if seconds % 60 else f'{seconds//60}분'


def _point(metrics, age):
    return (metrics.get('age_checkpoints') or {}).get(age) or {}


def _market(metrics, age):
    totals = {}
    for e in _point(metrics, age).get('market_previous_120s') or []:
        key = (e['kind'], e['label'])
        totals[key] = totals.get(key, 0) + e['amount']
    return ' · '.join(f'{resource} {amount} {"구매" if kind == "BUY" else "판매"}' for (kind, resource), amount in totals.items())


def comparisons(mine, theirs, my_metrics, their_metrics, housing=None):
    """The match's comparison cards: always the same eight, in the same order, each told once from my side.

    A card says first what the difference means (`headline`, `insight`), then the numbers it rests on
    (`evidence`, `rows`). `verdict` is ahead / behind / even / split (each side put more into something else)
    / none (nothing to compare, with the reason as the headline). Before 12-04 every comparison was made
    twice, once per player ("나: 봉건 22초 빠름" and "상대: 봉건 22초 늦음"), and only when it passed a threshold.
    """
    cards = []
    def add(key, stage, title, verdict, headline, evidence='', insight='', action='', rows=None):
        card = {'key': key, 'stage': stage, 'title': title, 'verdict': verdict, 'headline': headline,
                'insight': insight, 'evidence': evidence, 'action': action}
        if rows:
            card['rows'] = rows
        cards.append(card)
    def phase_at(metrics, t):
        return next((age for age in reversed(AGES) if reached(metrics, age) is not None and reached(metrics, age) <= t), '암흑')
    restored = mine.get('restored') or theirs.get('restored')
    housing = housing or {}

    def villagers_at_feudal_click(side):
        # what had come out of the town centre by the click (scripts/housing.py), not the queued requests:
        # requests count villagers queued ahead and never made (41 against 17 in one stored match)
        row = housing.get(side) or {}
        counted = row.get('villagers') or {}
        if not row.get('feudal_clicked') or not isinstance(counted.get('trained'), int) or not counted.get('trained'):
            return None
        return counted.get('start', 0) + counted['trained']

    def age_card(i, age):
        a, b = reached(my_metrics, age), reached(their_metrics, age)
        title, stage, key = f'{age} 도달', STAGES[i], f'age-{i+1}'
        if a is None and b is None:
            return add(key, stage, title, 'none', '이어 한 경기라 이 구간 기록이 없어요' if restored else f'둘 다 {age}에 가지 않았어요')
        if a is None or b is None:
            return add(key, stage, title, 'ahead' if b is None else 'behind', f'{"나" if b is None else "상대"}만 {age}에 갔어요',
                       f'{"나" if b is None else "상대"} {clock(a if b is None else b)}.',
                       action='먼저 올라간 쪽이 그 시간 동안 새 병력·기술을 썼는지 살펴보세요.')
        delta = int(a) - int(b)
        late, early = ('나', '상대') if delta > 0 else ('상대', '나')
        pick = lambda mine_value, their_value: (mine_value, their_value) if delta > 0 else (their_value, mine_value)
        evidence = f'나 {clock(a)} · 상대 {clock(b)}.'
        insight, even_insight = '', ''
        if i == 0:
            va, vb = villagers_at_feudal_click('own'), villagers_at_feudal_click('opponent')
            if va is not None and vb is not None:
                evidence += f' 누를 때 주민 나 {va} · 상대 {vb}.'
                v_late, v_early = pick(va, vb)
                if v_late - v_early >= 2:
                    insight = f'{late}는 주민을 {v_late-v_early}명 더 뽑고 올렸어요. 늦은 만큼 경제가 커서, 실수라기보다 빌드 차이에 가까워요.'
                elif v_early - v_late >= 2:
                    insight = f'{late}는 주민도 {v_early-v_late}명 적은데 더 늦었어요. 주민 생산이 끊겼거나 식량이 모자랐던 흐름이에요.'
                else:
                    insight = f'주민 수는 같아요. 같은 빌드에서 {late} 쪽 시간이 밀렸어요.'
                if abs(va - vb) >= 2:
                    even_insight = f'시각은 같은데 주민은 {"내가" if va > vb else "상대가"} {abs(va-vb)}명 더 많았어요. 같은 시간에 경제를 더 키운 쪽이에요.'
            for who, side in (('나', 'own'), ('상대', 'opponent')):
                seconds = (housing.get(side) or {}).get('blocked_seconds')
                if seconds and seconds >= 10:
                    note = f' {who}는 누르기 전 인구가 {round(seconds)}초 막혀 있었어요.'
                    if who == late:
                        insight += note
                    even_insight += note
        else:
            prev = AGES[i-1]
            pa, pb = reached(my_metrics, prev), reached(their_metrics, prev)
            phase = lambda summary: next((x for x in summary.get('phases', []) if x['stage'] == prev), None) or {}
            ma, mb = phase(mine).get('military_requests'), phase(theirs).get('military_requests')
            if pa is not None and pb is not None:
                evidence += f' {prev}에 머문 시간 나 {span(a-pa)} · 상대 {span(b-pb)}.'
            if ma is not None and mb is not None:
                evidence += f' 그동안 병력 요청 나 {ma} · 상대 {mb}.'
                m_late, m_early = pick(ma, mb)
                if m_late - m_early >= 5:
                    insight = f'{late}는 {prev}에서 병력을 {m_late-m_early} 더 요청하며 머물렀어요. 병력에 쓴 만큼 시대가 늦은, 빌드 차이예요.'
                elif m_early - m_late >= 5:
                    insight = f'{late}는 {prev}에서 병력도 {m_early-m_late} 적게 요청했는데 더 늦었어요. 경제가 밀렸거나 자원이 쌓여 있던 흐름이에요.'
                else:
                    insight = f'{prev} 병력 요청은 비슷해요. 같은 흐름에서 {late} 쪽 경제가 더 느렸어요.'
                if abs(ma - mb) >= 5:
                    even_insight = f'시각은 같은데 {"내가" if ma > mb else "상대가"} {prev}에서 병력을 {abs(ma-mb)} 더 요청했어요. 같은 시간에 병력까지 뽑은 쪽이에요.'
            if i == 2:
                ta, tb = mine.get('additional_tc_build_commands') or 0, theirs.get('additional_tc_build_commands') or 0
                if ta or tb:
                    evidence += f' 추가 TC 건설 명령 나 {ta} · 상대 {tb}.'
        for who, metrics in (('나', my_metrics), ('상대', their_metrics)):
            trades = _market(metrics, age)
            if trades:
                evidence += f' {who}는 누르기 전 2분 안에 시장 이용({trades}).'
        if abs(delta) < 20:
            return add(key, stage, title, 'even', '거의 같은 시각', evidence, even_insight.strip(),
                       '시대가 같이 바뀐 판은 그 뒤 첫 병력과 업그레이드에서 갈려요.')
        add(key, stage, title, 'behind' if delta > 0 else 'ahead', f'{span(delta)} {"늦음" if delta > 0 else "빠름"}', evidence, insight.strip(),
            '시대업을 누르기 전 2분을 먼저 돌려보세요. 주민 생산이 끊겼는지, 베틀이나 건물 순서가 달랐는지 살펴보면 좋아요.' if delta > 0
            else '시대를 먼저 올린 뒤 병력과 업그레이드도 바로 준비했는지 살펴보세요.')

    def first_military():
        first, other = mine.get('first_military_seconds'), theirs.get('first_military_seconds')
        key, stage, title = 'first-military', '봉건', '첫 병력'
        if first is None and other is None:
            return add(key, stage, title, 'none', '둘 다 병력 생산 요청이 없어요')
        if first is None or other is None:
            return add(key, stage, title, 'ahead' if other is None else 'behind', f'{"나" if other is None else "상대"}만 병력을 요청했어요',
                       f'{"나" if other is None else "상대"} {clock(first if other is None else other)}.')
        gap = int(first) - int(other)
        a, b = mine.get('after_feudal_first_military_seconds'), theirs.get('after_feudal_first_military_seconds')
        evidence = f'첫 병력 생산 요청 · 나 {clock(first)} · 상대 {clock(other)}.'
        if a is not None and b is not None:
            evidence += f' 봉건이 된 뒤 첫 요청까지 나 {span(a)} · 상대 {span(b)}.'
        first_family = FIRST_UNIT_FAMILIES.get(mine.get('first_military_unit'), (None,))[0]
        other_family = FIRST_UNIT_FAMILIES.get(theirs.get('first_military_unit'), (None,))[0]
        action = '첫 병종이나 빌드가 다르면 준비 시간도 달라져요. 어떤 병력을 먼저 준비했는지 함께 보세요.'
        if abs(gap) < 20:
            return add(key, stage, title, 'even', '거의 같은 시각', evidence,
                       '' if first_family == other_family else '병종은 달라요. 어느 쪽 병력이 먼저 상대 진영에 닿았는지가 갈라요.', action)
        insight = ''
        feudal_units = first_family == other_family and first_family in {'scouts', 'archers', 'skirmishers', 'spears', 'eagles'}
        before_castle = all(reached(m, '성주') is None or t < reached(m, '성주') for m, t in ((my_metrics, first), (their_metrics, other)))
        if feudal_units and a is not None and b is not None and before_castle:
            prep = round(a - b)
            if abs(prep) < abs(gap) / 2:
                insight = f'차이의 대부분은 봉건 도달 시각에서 왔어요. 봉건이 된 뒤 준비 시간은 {span(prep)} 차이로 비슷해요.'
                action = '생산 건물 조작보다 봉건을 누르기 전 빌드를 먼저 살펴보세요.'
            else:
                insight = f'봉건이 된 뒤 첫 병력까지 {"내가" if prep > 0 else "상대가"} {span(prep)} 더 걸렸어요. 군사 건물을 언제 지었는지에서 갈렸어요.'
                action = '군사 건물을 언제 짓고 생산을 눌렀는지 돌려보세요.'
        elif first_family != other_family:
            insight = '첫 병종이 달라요. 준비에 드는 시간이 다른 빌드라 시각만으로 잘잘못을 가리기 어려워요.'
        add(key, stage, title, 'behind' if gap > 0 else 'ahead', f'{span(gap)} {"늦음" if gap > 0 else "빠름"}', evidence, insight, action)

    def early_military():
        # military only: villager requests count villagers queued ahead and never made (77 against 32 in one
        # stored match), so they are not compared here
        key, stage, title = 'early-military', '전체', '15분까지 병력'
        at = lambda summary: next((p for p in summary.get('checkpoints', []) if p['seconds'] == 900), None)
        pa, pb = at(mine), at(theirs)
        if not pa or not pb:
            return add(key, stage, title, 'none', '이어 한 경기라 이 구간 기록이 없어요' if restored else '15분 전에 끝난 경기예요')
        ma, mb = pa['military_requests'], pb['military_requests']
        if ma is None or mb is None:
            return add(key, stage, title, 'none', '생산 수량을 읽지 못한 명령이 있어 비교하지 않아요')
        evidence = f'15분까지 병력 생산 요청 · 나 {ma} · 상대 {mb}.'
        action = '요청한 수는 실제로 나온 수와 다를 수 있어요. 그 병력이 언제 어디로 갔는지 지도에서 확인해 보세요.'
        if abs(ma - mb) < 5:
            return add(key, stage, title, 'even', '둘 다 병력이 없던 초반' if not ma and not mb else '비슷하게 요청', evidence, '', action)
        more, less = ('나', '상대') if ma > mb else ('상대', '나')
        insight = (f'{less}는 15분까지 병력 요청이 없었어요. 그 시간의 자원은 경제와 시대업으로 갔고, {more}의 병력이 그 사이에 피해를 줬는지가 승부처예요.'
                   if not min(ma, mb) else f'초반 압박은 {more} 쪽이 더 컸어요. {less}가 막는 데 주민이나 자원을 얼마나 썼는지 보세요.')
        add(key, stage, title, 'ahead' if ma > mb else 'behind', f'{"내가" if ma > mb else "상대가"} {abs(ma-mb)} 더 요청', evidence, insight, action)

    def castle_military():
        key, stage, title = 'castle-military', '성주', '성주 때 병력'
        phase = lambda summary: next((p for p in summary.get('phases', []) if p['stage'] == '성주'), None)
        pa, pb = phase(mine), phase(theirs)
        if not pa or not pb:
            return add(key, stage, title, 'none', '둘 다 성주에 간 경기에서만 비교해요')
        a, b = pa.get('military_requests'), pb.get('military_requests')
        if a is None or b is None:
            return add(key, stage, title, 'none', '생산 수량을 읽지 못한 명령이 있어 비교하지 않아요')
        rate = lambda n, p: n / max(1, p['end'] - p['start']) * 60
        ra, rb = rate(a, pa), rate(b, pb)
        evidence = (f'나 {a} ({clock(pa["start"])}–{clock(pa["end"])}) · 상대 {b} ({clock(pb["start"])}–{clock(pb["end"])}). '
                    f'각자 성주였던 구간이라 길이가 달라요. 분당으로는 나 {ra:.1f} · 상대 {rb:.1f}.')
        action = '요청한 병력이 언제 전장에 도착했는지 돌려보세요. 많이 요청한 것과 교전에서 잘 싸운 것은 따로 봐야 해요.'
        if abs(ra - rb) < 0.5:
            return add(key, stage, title, 'even', '분당 병력 요청이 비슷해요', evidence, '', action)
        more = '내가' if ra > rb else '상대가'
        longer = abs(a - b) >= 10 and (a > b) != (ra > rb)
        add(key, stage, title, 'ahead' if ra > rb else 'behind', f'{more} 분당 {abs(ra-rb):.1f} 더 요청', evidence,
            '합계는 반대예요. 성주에 머문 시간이 길어서 쌓인 수라, 생산 속도는 분당 숫자로 보세요.' if longer else '', action)

    def villager_gap():
        key, stage, title = 'villager-gap', '전체', '주민 생산 끊김'
        longest = lambda summary: max((g for g in summary.get('villager_command_gaps', []) if g['review_candidate']), key=lambda g: g['seconds'], default=None)
        ga, gb = longest(mine), longest(theirs)
        show = lambda g: f'{clock(g["start"])}–{clock(g["end"])} {round(g["seconds"])}초' if g else '없음'
        evidence = f'가장 길게 주민 요청이 없던 구간 · 나 {show(ga)} · 상대 {show(gb)}. 20분 전, 시대업·TC 연구 중이 아닌 구간만 셌어요.'
        action = '당시 생산 대기열과 인구 제한을 확인해 보세요. 여러 명을 한 번에 예약했다면 TC는 쉬지 않았을 수 있어요.'
        sa, sb = (ga or {}).get('seconds', 0), (gb or {}).get('seconds', 0)
        if not ga and not gb:
            return add(key, stage, title, 'even', '둘 다 1분 넘게 끊긴 구간이 없어요', evidence, '', action)
        if abs(sa - sb) < 30:
            return add(key, stage, title, 'even', '끊긴 길이가 비슷해요', evidence, '', action)
        mine_longer = sa > sb
        g = ga if mine_longer else gb
        add(key, g['stage'] if g['stage'] in STAGES else stage, title, 'behind' if mine_longer else 'ahead',
            f'{"내" if mine_longer else "상대"} 주민 요청이 {span(g["seconds"])} 끊겼어요', evidence,
            f'{"상대는" if mine_longer else "나는"} {"그런 구간이 없었어요" if not (gb if mine_longer else ga) else "더 짧았어요"}. 주민 한 명은 25초라 {round(g["seconds"]/25)}명분의 시간이에요.', action)

    def upgrades():
        key, stage, title = 'upgrades', '전체', '업그레이드'
        ma, mb = research_times(my_metrics), research_times(their_metrics)
        shared = sorted((ma[t], t) for t in TECHS if ma.get(t) is not None and mb.get(t) is not None)
        # the blacksmith lines: both sides' level side by side in every match, with when the latest tier was pressed
        def level(m, techs):
            got = [(i, m[t]) for i, t in enumerate(techs, 1) if m.get(t) is not None]
            return max(got) if got else (0, None)
        def side(m, techs):
            n, at = level(m, techs)
            return f'{n}단계' + (f' {clock(round(at))}' if at is not None else '')  # rounded like the matchup card
        line_rows = lambda tiers: [f'{label}: 나 {side(ma, techs)} · 상대 {side(mb, techs)}' for label, techs in tiers]
        tier_rows = ['전투'] + line_rows(TIERS) + ['경제'] + line_rows(ECO_TIERS)
        other = [t for t in TECHS if t not in TIER_TECHS]
        only_mine = [TECHS[t] for t in other if ma.get(t) is not None and mb.get(t) is None]
        only_theirs = [TECHS[t] for t in other if mb.get(t) is not None and ma.get(t) is None]
        any_tier = any(m.get(t) is not None for m in (ma, mb) for t in TIER_TECHS)
        rows, me_first, them_first = list(tier_rows), 0, 0
        for _, t in shared:
            a, b = ma[t], mb[t]
            if abs(a - b) < 60:
                continue
            me_first, them_first = me_first + (a < b), them_first + (b < a)
            rows.append(f'{TECHS[t]}: {"내가" if a < b else "상대가"} {span(a-b)} 먼저 (나 {clock(round(a))} {phase_at(my_metrics, a)} · 상대 {clock(round(b))} {phase_at(their_metrics, b)})')
        if only_mine:
            rows.append('나만 누름: ' + ', '.join(only_mine))
        if only_theirs:
            rows.append('상대만 누름: ' + ', '.join(only_theirs))
        action = '이 업그레이드가 필요한 병력으로 언제 싸웠는지 보세요. 연구가 끝나기 전에 교전했는지도 확인해 보세요.'
        evidence = (f'전투·경제 업그레이드 {len(TECHS)}개의 연구를 누른 시각이에요. 전투 다섯 줄과 경제 다섯 줄(나무·농장 0~3, '
                    '금·돌 채광·수레 0~2)은 양쪽 단계와 그 단계를 누른 시각(다시 눌렀으면 앞 명령은 취소된 것으로 보고 마지막 '
                    '시각, 상성 카드와 같은 규칙), 그 아래는 1분 넘게 차이 난 것만 적어요.')
        if not shared and not only_mine and not only_theirs and not any_tier:
            return add(key, stage, title, 'none', '둘 다 누른 업그레이드가 없어요', evidence, rows=rows)
        if not me_first and not them_first:
            headline = '같이 누른 업그레이드는 모두 1분 안쪽 차이' if shared else '같이 누른 업그레이드가 없어요'
            return add(key, stage, title, 'even', headline, evidence, '', action, rows)
        verdict = 'ahead' if me_first > them_first else 'behind' if them_first > me_first else 'split'
        add(key, stage, title, verdict, f'내가 먼저 {me_first}개 · 상대가 먼저 {them_first}개', evidence, '', action, rows)
        cards[-1].update(mine=f'{me_first}개 먼저', theirs=f'{them_first}개 먼저')

    age_card(0, '봉건')
    first_military()
    age_card(1, '성주')
    age_card(2, '왕정')
    early_military()
    castle_military()
    villager_gap()
    upgrades()
    # The two numbers a card compares, side by side (`mine`, `theirs`): the screen shows them in two columns
    # so the sentence under them only has to say what the difference means.
    at15 = lambda summary: next((p.get('military_requests') for p in summary.get('checkpoints', []) if p['seconds'] == 900), None)
    castle = lambda summary: next((p for p in summary.get('phases', []) if p['stage'] == '성주'), None)
    per_minute = lambda p: None if not p or p.get('military_requests') is None else f"분당 {p['military_requests'] / max(1, p['end'] - p['start']) * 60:.1f}"
    gap = lambda summary: max((g['seconds'] for g in summary.get('villager_command_gaps', []) if g['review_candidate']), default=None)
    time = lambda t: '—' if t is None else clock(t)
    count = lambda n: None if n is None else str(n)
    pairs = {'age-1': (time(reached(my_metrics, '봉건')), time(reached(their_metrics, '봉건'))),
             'age-2': (time(reached(my_metrics, '성주')), time(reached(their_metrics, '성주'))),
             'age-3': (time(reached(my_metrics, '왕정')), time(reached(their_metrics, '왕정'))),
             'first-military': (time(mine.get('first_military_seconds')), time(theirs.get('first_military_seconds'))),
             'early-military': (count(at15(mine)), count(at15(theirs))),
             'castle-military': (per_minute(castle(mine)), per_minute(castle(theirs))),
             'villager-gap': tuple('없음' if g is None else span(g) for g in (gap(mine), gap(theirs)))}
    for card in cards:
        a, b = pairs.get(card['key'], (None, None))
        if card['verdict'] != 'none' and a is not None and b is not None:
            card.update(mine=a, theirs=b)
    return cards


def enrich_report(report):
    matches=report.get('matches',[])
    for match in matches:
        analysis=match.get('analysis')
        if not analysis:
            continue
        duration=analysis.get('duration_game_seconds',0)
        mine=analysis.get('metrics',{})
        other=analysis.get('opponents',[])
        if len(other)!=1:
            continue
        theirs=other[0].get('metrics',{})
        a,b=summarize(mine,duration),summarize(theirs,duration)
        if not a['available'] or not b['available']:
            continue
        benchmarks=[]
        # Personal historical samples only; never manufacture global percentiles.
        earlier=[]
        for row in sorted(matches,key=lambda row:row.get('started_at') or 0,reverse=True):
            data=row.get('analysis') or {}
            if row['id']==match['id'] or (row.get('started_at') or 0)>=(match.get('started_at') or 0):
                continue
            if data.get('civilization')!=analysis.get('civilization') or data.get('map')!=analysis.get('map'):
                continue
            summary=summarize(data.get('metrics',{}),data.get('duration_game_seconds',0))
            if summary.get('available') and summary.get('opening') and summary.get('opening')==a.get('opening') and not summary.get('restored'):
                earlier.append((data,summary))
        earlier=earlier[:10]
        descriptors=[('봉건 도달',reached(mine,'봉건'),lambda data,s:reached(data.get('metrics',{}),'봉건')),
                     ('성주 도달',reached(mine,'성주'),lambda data,s:reached(data.get('metrics',{}),'성주')),
                     ('첫 병력 생산 요청',a['first_military_seconds'],lambda data,s:s['first_military_seconds'])]
        if not a.get('restored'):
            for label,value,get in descriptors:
                values=[get(data,s) for data,s in earlier if get(data,s) is not None]
                if value is None or len(values)<3:
                    continue
                typical=round(median(values),2)
                benchmarks.append({'label':label,'current_seconds':value,'median_seconds':typical,'samples':len(values),'delta_seconds':round(value-typical,2)})
        practice=None
        own_feudal,other_feudal=reached(mine,'봉건'),reached(theirs,'봉건')
        if own_feudal is not None and other_feudal is not None and own_feudal-other_feudal>=20:
            target=max(0,own_feudal-20)
            practice={'title':'다음 판은 봉건 20초 빠르게','current_seconds':own_feudal,'target_seconds':target,
                      'evidence':f'이번 {clock(own_feudal)} → 연습 목표 {clock(target)}. 이번 기록에서 20초 줄여보는 연습 목표예요.',
                      'action':'같은 맵과 빌드로 초반만 세 번 연습해 보세요. 주민 생산, 베틀, 건물 순서를 적어두면 어디서 늦어지는지 찾기 쉬워요.'}
        # revision 3 (12-04): one list of comparison cards, each told once; the per-player lists stay as empty
        # keys for readers of the old shape
        analysis['review']={'revision':6,'own':a,'opponent':b,'comparisons':comparisons(a,b,mine,theirs,analysis.get('housing')),
                            'own_findings':[],'opponent_findings':[],'personal_benchmarks':benchmarks,'practice':practice,
                            'benchmark_basis':'same_map_civilization_inferred_opening_prior_up_to_10_matches_min_3',
                            'limits':['주민·군사 수량은 생산 지시량. 실제 생산·생존 수가 아님.',
                                      '명령 간격은 TC 실제 유휴시간이 아님. 검증되지 않은 TC 유휴·교전 손실·글로벌 백분위·등급은 생성하지 않음.']}
    return report
