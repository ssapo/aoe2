from pathlib import Path
import sys
import unittest
import json
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from review import summarize,comparisons,enrich_report
from opening import classify

def event(t,label,amount=1,kind='QUEUE'):
    return {'seconds':t,'label':label,'amount':amount,'kind':kind}
def metrics(events,feudal=600,castle=1300,**extra):
    return {'full_timeline':events,'age_checkpoints':{'봉건':{'reached_seconds':feudal},'성주':{'reached_seconds':castle}},
            'age_commands':{'봉건':feudal-130,'성주':castle-160},**extra}

class ReviewTests(unittest.TestCase):
    def test_opening_sequence_is_independent_of_first_unit_and_later_totals(self):
        cases=json.loads((Path(__file__).parent/'fixtures/openings.json').read_text(encoding='utf-8'))
        for case in cases:
            with self.subTest(case['name']):
                self.assertEqual(classify(case['metrics'],case['duration'])['opening'],case['opening'])
        own=summarize(cases[0]['metrics'],1600)
        self.assertEqual(own['first_military_unit'],'Spearman')
        self.assertEqual(own['opening'],'scouts')

    def test_order_quantities_are_not_action_count_or_living_population(self):
        m=metrics([event(10,'Villager',5),event(20,'Villager',-2),event(30,'Fishing Ship',2),event(700,'Scout Cavalry',3),event(1500,'Villager',1)])
        r=summarize(m,1500)
        self.assertEqual(r['villager_requests'],6)
        self.assertEqual(r['military_requests'],3)
        self.assertEqual(r['first_military_seconds'],700)
        self.assertEqual(r['checkpoints'][2]['villager_requests'],5)
        self.assertEqual(sum(p['villager_requests'] for p in r['phases']),6)
        self.assertNotIn('villagers_alive',r)
        self.assertNotIn('tc_idle',r)

    def test_missing_quantity_and_partial_timeline_never_become_zero(self):
        e=event(20,'Villager');e.pop('amount')
        r=summarize(metrics([e,event(700,'Scout Cavalry')]),1200)
        self.assertIsNone(r['villager_requests'])
        self.assertIsNone(r['checkpoints'][0]['villager_requests'])
        self.assertFalse(summarize({'timeline':[e]},1200)['available'])
        self.assertNotEqual(summarize(metrics([event(700,'Kona')]),1200)['first_military_unit'],summarize(metrics([event(700,'Condottiero')]),1200)['first_military_unit'])

    def test_first_military_delay_is_split_from_age_arrival_delay(self):
        m=metrics([event(686,'Scout Cavalry')],feudal=603)
        o=metrics([event(607,'Scout Cavalry')],feudal=532)
        f=comparisons(summarize(m,1600),summarize(o,1600),m,o)
        first=next(x for x in f if x['key']=='first-military')
        self.assertEqual((first['verdict'],first['headline']),('behind','1분 19초 늦음'))
        self.assertIn('차이의 대부분은 봉건 도달 시각',first['insight'])
        self.assertIn('8초 차이',first['insight'])
        self.assertIn('봉건을 누르기 전 빌드',first['action'])

    def test_age_research_gap_is_not_reported_as_tc_idle(self):
        m=metrics([event(450,'Villager'),event(650,'Villager'),event(800,'Villager'),event(1000,'Villager')])
        r=summarize(m,1400)
        self.assertFalse(r['villager_command_gaps'][0]['review_candidate'])
        self.assertTrue(r['villager_command_gaps'][-1]['review_candidate'])
        other=metrics([event(700,'Scout Cavalry')])
        f=comparisons(r,summarize(other,1400),m,other)
        self.assertFalse(any('TC 유휴' in x['title']+x['headline'] for x in f))
        gap=next(x for x in f if x['key']=='villager-gap')
        self.assertEqual(gap['verdict'],'behind')
        self.assertIn('8명분',gap['insight'])

    def test_personal_median_excludes_current_future_and_other_map(self):
        def row(i,time,feudal,mapname='Arabia'):
            return {'id':i,'started_at':time,'analysis':{'map':mapname,'civilization':'Franks','duration_game_seconds':1600,
                'metrics':metrics([event(feudal+60,'Scout Cavalry',2)],feudal=feudal),
                'opponents':[{'metrics':metrics([event(700,'Scout Cavalry')])}]}}
        current=row(5,5,620)
        report={'matches':[row(6,6,100),current,row(1,1,600),row(2,2,640),row(3,3,660),row(4,4,100,'Arena')]}
        enrich_report(report)
        b=current['analysis']['review']['personal_benchmarks'][0]
        self.assertEqual(b['samples'],3)
        self.assertEqual(b['median_seconds'],640)
        self.assertEqual(b['delta_seconds'],-20)
        self.assertNotIn('percentile',b)

    def test_restored_record_does_not_invent_early_zero_checkpoints(self):
        r=summarize(metrics([event(1100,'Villager'),event(1300,'Scout Cavalry')],feudal=1200,castle=1500,recording_restored=True),1700)
        self.assertTrue(all(p['seconds']>=1100 for p in r['checkpoints']))
        self.assertEqual(r['phases'][0]['stage'],'기록 구간')

    KEYS=['age-1','first-military','age-2','age-3','early-military','castle-military','villager-gap','upgrades']

    def test_comparison_cards_are_the_same_eight_in_every_match_and_told_once(self):
        # 12-04 (user): "나 봉건 빠름" and "상대 봉건 늦음" were the same fact twice, and a card existed only past a threshold
        full=metrics([event(700,'Scout Cavalry',3)])
        nothing={'full_timeline':[event(10,'Villager')],'age_checkpoints':{},'age_commands':{}}
        for mine,theirs in ((full,full),(full,nothing),(nothing,nothing)):
            cards=comparisons(summarize(mine,1600),summarize(theirs,1600),mine,theirs)
            self.assertEqual([c['key'] for c in cards],self.KEYS)
            self.assertTrue(all(c['headline'] and c['verdict'] in {'ahead','behind','even','split','none'} for c in cards))
        cards={c['key']:c for c in comparisons(summarize(nothing,1600),summarize(nothing,1600),nothing,nothing)}
        self.assertEqual((cards['age-1']['verdict'],cards['age-1']['headline']),('none','둘 다 봉건에 가지 않았어요'))
        self.assertEqual(cards['first-military']['headline'],'둘 다 병력 생산 요청이 없어요')
        cards={c['key']:c for c in comparisons(summarize(full,1600),summarize(nothing,1600),full,nothing)}
        self.assertEqual((cards['age-1']['verdict'],cards['age-1']['headline']),('ahead','나만 봉건에 갔어요'))
        same={c['key']:c for c in comparisons(summarize(full,1600),summarize(full,1600),full,full)}
        self.assertEqual((same['age-1']['verdict'],same['age-1']['headline']),('even','거의 같은 시각'))
        report={'matches':[{'id':1,'started_at':1,'analysis':{'map':'Arabia','civilization':'Franks','duration_game_seconds':1600,
                'metrics':full,'opponents':[{'metrics':full}]}}]}
        review=enrich_report(report)['matches'][0]['analysis']['review']
        self.assertEqual([c['key'] for c in review['comparisons']],self.KEYS)
        self.assertEqual((review['own_findings'],review['opponent_findings']),([],[]))

    def test_feudal_card_says_why_from_the_villagers_that_came_out_not_the_queued_ones(self):
        def side(feudal,requests):
            m=metrics([event(700,'Scout Cavalry')],feudal=feudal)
            m['age_checkpoints']['봉건']['unit_requests_before_click']={'Villager':requests}
            return m
        housing=lambda own,other,blocked=0:{'own':{'feudal_clicked':True,'blocked_seconds':0,'villagers':{'start':3,'trained':own}},
                                             'opponent':{'feudal_clicked':True,'blocked_seconds':blocked,'villagers':{'start':3,'trained':other}}}
        card=lambda m,o,h=None:comparisons(summarize(m,1600),summarize(o,1600),m,o,h)[0]
        late,early=side(660,41),side(600,17)  # the queued requests (41 against 17) are not what came out
        c=card(late,early,housing(21,18))
        self.assertEqual((c['verdict'],c['headline']),('behind','1분 늦음'))
        self.assertIn('주민을 3명 더 뽑고 올렸어요',c['insight'])
        self.assertIn('빌드 차이',c['insight'])
        self.assertIn('누를 때 주민 나 24 · 상대 21',c['evidence'])
        self.assertNotIn('41',c['evidence']+c['insight'])
        c=card(late,early,housing(16,19))
        self.assertIn('주민도 3명 적은데 더 늦었어요',c['insight'])
        c=card(early,late,housing(18,18,blocked=40))
        self.assertEqual(c['verdict'],'ahead')
        self.assertIn('주민 수는 같아요',c['insight'])
        self.assertIn('상대는 누르기 전 인구가 40초 막혀 있었어요',c['insight'])
        self.assertEqual(card(late,early)['insight'],'')  # no count of what came out: the numbers only, no guess

    def test_castle_card_explains_the_gap_by_the_army_made_in_feudal(self):
        stay=metrics([event(700,'Archer',12)],castle=1500)
        rush=metrics([],castle=1200)
        cards={c['key']:c for c in comparisons(summarize(stay,1700),summarize(rush,1700),stay,rush)}
        self.assertEqual((cards['age-2']['verdict'],cards['age-2']['headline']),('behind','5분 늦음'))
        self.assertIn('나는 봉건에서 병력을 12 더 요청하며 머물렀어요',cards['age-2']['insight'])
        self.assertIn('봉건에 머문 시간 나 15분 · 상대 10분',cards['age-2']['evidence'])
        self.assertEqual(cards['early-military']['verdict'],'ahead')
        self.assertIn('상대는 15분까지 병력 요청이 없었어요',cards['early-military']['insight'])

    def test_upgrade_card_lists_every_shared_upgrade_over_a_minute_apart(self):
        m=metrics([],first_research_commands={'Fletching':700,'Wheelbarrow':800,'Bloodlines':900})
        o=metrics([],first_research_commands={'Fletching':900,'Wheelbarrow':830,'Forging':1000})
        c=comparisons(summarize(m,1600),summarize(o,1600),m,o)[-1]
        self.assertEqual((c['verdict'],c['headline']),('ahead','내가 먼저 1개 · 상대가 먼저 0개'))
        # APP-29: the five blacksmith lines as line name + level for both sides, in every match; no tech names
        self.assertEqual(c['rows'],['전투','근접 공격: 나 0단계 · 상대 1단계 16:40','보병 방어: 나 0단계 · 상대 0단계','기병 방어: 나 0단계 · 상대 0단계',
            '원거리 공격: 나 1단계 11:40 · 상대 1단계 15:00','궁사 방어: 나 0단계 · 상대 0단계',
            '경제','나무: 나 0단계 · 상대 0단계','농장: 나 0단계 · 상대 0단계','금 채광: 나 0단계 · 상대 0단계','돌 채광: 나 0단계 · 상대 0단계',
            '수레: 나 1단계 13:20 · 상대 1단계 13:50',
            '원거리 공격 1단계: 내가 3분 20초 먼저 (나 11:40 봉건 · 상대 15:00 봉건)','나만 누름: 혈통'])
        m2=metrics([],first_research_commands={'Forging':600,'Iron Casting':1390,'Ring Archer Armor':2000})
        rows=comparisons(summarize(m2,2100),summarize(o,2100),m2,o)[-1]['rows']
        self.assertEqual(rows[1],'근접 공격: 나 2단계 23:10 · 상대 1단계 16:40')
        self.assertEqual(rows[5],'궁사 방어: 나 3단계 33:20 · 상대 0단계')
        none=comparisons(summarize(metrics([]),1600),summarize(metrics([]),1600),metrics([]),metrics([]))[-1]
        self.assertEqual((none['verdict'],len(none['rows'])),('none',12))
        self.assertFalse(any(w in ' '.join(rows+c['rows']) for w in ('용광로','갑옷','거푸집','궁사 공격')))
        # follow-up: economy lines as level numbers too (unit-line upgrades keep names), and one time rule with the
        # matchup card: a research pressed again well after the first press counts at the last press
        R=lambda t,label:event(t,label,kind='RESEARCH')
        m3=metrics([R(700,'Double-Bit Axe'),R(1300,'Gold Mining'),R(1800,'Gold Shaft Mining'),R(1207,'Forging'),R(1209,'Forging'),R(1374,'Forging'),R(1500,'Hand Cart')],
                   first_research_commands={'Double-Bit Axe':700,'Gold Mining':1300,'Gold Shaft Mining':1800,'Forging':1207,'Hand Cart':1500})
        o3=metrics([R(600,'Double-Bit Axe'),R(1400,'Bow Saw'),R(1600,'Horse Collar'),R(1320,'Stone Mining')])
        c3=comparisons(summarize(m3,2100),summarize(o3,2100),m3,o3)[-1]
        self.assertEqual(c3['rows'][:12],['전투','근접 공격: 나 1단계 22:54 · 상대 0단계','보병 방어: 나 0단계 · 상대 0단계','기병 방어: 나 0단계 · 상대 0단계',
            '원거리 공격: 나 0단계 · 상대 0단계','궁사 방어: 나 0단계 · 상대 0단계',
            '경제','나무: 나 1단계 11:40 · 상대 2단계 23:20','농장: 나 0단계 · 상대 1단계 26:40','금 채광: 나 2단계 30:00 · 상대 0단계',
            '돌 채광: 나 0단계 · 상대 1단계 22:00','수레: 나 2단계 25:00 · 상대 0단계'])
        self.assertEqual(c3['rows'][12:],['나무 1단계: 상대가 1분 40초 먼저 (나 11:40 봉건 · 상대 10:00 봉건)'])
        self.assertFalse(any(w in ' '.join(c3['rows']+[c3['evidence']]) for w in ('도끼','활톱','쟁기','목장','수직갱','손수레','외바퀴','석재')))

    def test_cards_carry_the_two_numbers_side_by_side(self):
        # 12-04 (user): the boxes were busy; the screen shows my number and theirs in two columns
        m=metrics([event(700,'Archer',12)],castle=1500)
        o=metrics([],castle=1200)
        cards={c['key']:c for c in comparisons(summarize(m,1700),summarize(o,1700),m,o)}
        self.assertEqual((cards['age-2']['mine'],cards['age-2']['theirs']),('25:00','20:00'))
        self.assertEqual((cards['early-military']['mine'],cards['early-military']['theirs']),('12','0'))
        self.assertNotIn('mine',cards['age-3'])  # nothing to compare: the reason only

if __name__=='__main__':unittest.main()
