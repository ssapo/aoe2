"""Regression checks for evidence quality and preservation of successful data."""
from datetime import timedelta
import gzip
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace as Obj
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import collect


class CollectorTests(unittest.TestCase):
    def test_profile_links_and_ids(self):
        self.assertEqual(collect.profile_id('1234'),1234)
        for invalid in ['https://www.aoe2insights.com/user/1234/','0','-10','https://example.com/user/1234/','https://aoe2insights.com/match/1234/']:
            with self.assertRaises(ValueError): collect.profile_id(invalid)

    def test_gzip_zip_and_size_guards(self):
        payload = b'valid replay header bytes '+b'X'*70
        self.assertEqual(collect.decode_replay(gzip.compress(payload)),payload)
        output=io.BytesIO()
        with zipfile.ZipFile(output,'w') as archive: archive.writestr('../game.aoe2record',payload)
        self.assertEqual(collect.decode_replay(output.getvalue()),payload)
        with self.assertRaises(ValueError): collect.decode_replay(b'<html>not replay content</html>')
        with patch.object(collect,'MAX_REPLAY',10):
            with self.assertRaises(ValueError): collect.decode_replay(gzip.compress(payload))

    def test_replay_url_host_validation(self):
        row={'id':10,'matchurls':[{'profile_id':1,'url':'https://x.blob.core.windows.net.evil.test/a'},
             {'profile_id':1,'url':'https://x.blob.core.windows.net/a'}]}
        urls=collect.replay_urls(row,1)
        self.assertNotIn('evil.test',' '.join(urls))
        self.assertIn('https://x.blob.core.windows.net/a',urls)

    def test_command_timing_not_completion(self):
        p=Obj(number=1,eapm=35)
        action=Obj(player=p,timestamp=timedelta(seconds=400),type=Obj(name='RESEARCH'),payload={'technology_id':101,'technology':'Feudal Age'})
        action2=Obj(player=p,timestamp=timedelta(seconds=410),type=Obj(name='RESEARCH'),payload={'technology_id':101,'technology':'Feudal Age'})
        metrics=collect.command_metrics(Obj(actions=[action,action2]),p)
        self.assertEqual(metrics['age_commands']['봉건'],400)
        self.assertNotIn('tc_idle',metrics)
        self.assertEqual(metrics['command_counts']['Feudal Age'],2)
        cards=collect.coaching(metrics,[{'metrics':{'age_commands':{'봉건':360}}}],2)
        self.assertIn('40초 늦음',cards[0]['title'])
        self.assertIn('실제 시대 도달 시간은 아님',cards[0]['evidence'])
        self.assertFalse(any('패인' in c['title'] for c in cards))

    def test_team_timing_not_misrepresented_as_duel(self):
        cards=collect.coaching({'age_commands':{'봉건':400}},[{'metrics':{'age_commands':{'봉건':360}}}],4)
        self.assertFalse(any('상대보다' in c['title'] for c in cards))

    def test_api_failure_preserves_success(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            original={'schema_version':1,'updated_at':'original','profile':{'id':1234},'matches':[{'id':2,'analysis_status':'complete'}]}
            collect.write_json(path,original)
            with patch.object(sys,'argv',['collect','--profile-id','1234','--output',str(path)]), patch.object(collect,'fetch',side_effect=OSError('offline')):
                with self.assertRaises(OSError):collect.main()
            saved=json.loads(path.read_text(encoding='utf-8'))
            self.assertEqual(saved['matches'],original['matches'])
            self.assertEqual(saved['updated_at'],'original')
            self.assertTrue(saved['sync_error'])
            status=json.loads((path.parent/'status.json').read_text(encoding='utf-8'))
            self.assertEqual(status['last_checked_at'],saved['last_checked_at'])
            self.assertEqual(status['updated_at'],'original')
            self.assertEqual(status['sync_error'],saved['sync_error'])
            self.assertNotIn('matches',status)

    def test_profile_switch_does_not_mix_histories(self):
        payload={'result':{'code':0},'profiles':[{'profile_id':222,'alias':'New Player'}],
                 'matchHistoryStats':[{'id':99,'startgametime':10,'completiontime':20,'matchhistoryreportresults':[{'profile_id':222,'resulttype':1,'civilization_id':0},{'profile_id':333,'resulttype':0,'civilization_id':1}]}]}
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'profile':{'id':111},'matches':[{'id':1,'analysis_status':'complete'}]})
            with patch.object(sys,'argv',['collect','--profile-id','222','--limit','0','--output',str(path)]),patch.object(collect,'fetch',return_value=json.dumps(payload).encode()):
                collect.main()
            saved=json.loads(path.read_text(encoding='utf-8'))
            self.assertEqual([m['id'] for m in saved['matches']],[99])
            self.assertEqual(saved['profile']['id'],222)
            self.assertEqual(saved['matches'][0]['civilization'],'Armenians')

    def test_api_civilization_numbers_are_not_replay_ids(self):
        # The match-history API numbers civilizations its own way (15 = Franks; in replays 15 = Aztecs).
        self.assertEqual([collect.civilization_name(i) for i in (5,6,15,21,22,30,63)],
                         ['Britons','Bulgarians','Franks','Hindustanis','Italians','Maya','Danes'])
        self.assertEqual(collect.civilization_name(53),'문명 ID 53')
        self.assertEqual(collect.civilization_name(None),'문명 확인 전')
        import aocref
        data=json.loads((Path(aocref.__file__).parent/'data/datasets/100.json').read_text(encoding='utf-8'))
        replay_names={v['name'] for v in data['civilizations'].values()}
        self.assertEqual(set(collect.API_CIVILIZATIONS.values()),replay_names)
        self.assertEqual(len(set(collect.API_CIVILIZATIONS.values())),len(collect.API_CIVILIZATIONS))

    def test_member_civilization_wins_over_a_zero_in_results(self):
        # 520386901: results said 0 for a Britons player, the member entry said 5.
        match={'id':7,'startgametime':10,'completiontime':20,
               'matchhistoryreportresults':[{'profile_id':333,'resulttype':1,'civilization_id':21},{'profile_id':222,'resulttype':0,'civilization_id':0}],
               'matchhistorymember':[{'profile_id':333,'civilization_id':21},{'profile_id':222,'civilization_id':5,'oldrating':1000,'newrating':990}]}
        row=collect.metadata(match,222,{})
        self.assertEqual(row['civilization'],'Britons')
        self.assertEqual([(p['is_self'],p['civilization']) for p in row['players']],[(False,'Hindustanis'),(True,'Britons')])
        self.assertEqual([p.get('rating_before') for p in row['players']],[None,1000])
        del match['matchhistorymember']
        self.assertEqual(collect.metadata(match,222,{})['civilization'],'Armenians')

    def test_replay_decides_civilizations_of_analysed_rows(self):
        row={'civilization':'Aztecs','players':[{'is_self':False,'civilization':'Chinese'},{'is_self':True,'civilization':'Aztecs'}],
             'analysis':{'civilization':'Franks','opponents':[{'civilization':'Bulgarians'}]}}
        collect.replay_civilizations(row)
        self.assertEqual(row['civilization'],'Franks')
        self.assertEqual([p['civilization'] for p in row['players']],['Bulgarians','Franks'])
        pending={'civilization':'Franks','players':[{'is_self':True,'civilization':'Franks'},{'is_self':False,'civilization':'Danes'}],'analysis':None}
        collect.replay_civilizations(pending)
        self.assertEqual([p['civilization'] for p in pending['players']],['Franks','Danes'])
        team={'civilization':'x','players':[{'is_self':True,'civilization':'a'},{'is_self':False,'civilization':'b'},{'is_self':False,'civilization':'c'}],
              'analysis':{'civilization':'Franks','opponents':[{'civilization':'Huns'},{'civilization':'Goths'}]}}
        collect.replay_civilizations(team)
        self.assertEqual((team['civilization'],[p['civilization'] for p in team['players']]),('Franks',['a','b','c']))

    def test_kept_rows_outside_the_api_window_are_repaired(self):
        payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
        kept={'id':5,'started_at':1,'players_count':2,'analysis_status':'complete','civilization':'Franks',
              'players':[{'profile_id':1234,'is_self':True,'civilization':'Aztecs'},{'profile_id':9,'is_self':False,'civilization':'문명 ID 63'}],
              'analysis':{'civilization':'Franks','map':'Arabia','opponents':[{'name':'x','civilization':'Danes'}]}}
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':{'id':1234},'matches':[kept]})
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit','0','--output',str(path)]),patch.object(collect,'fetch',return_value=json.dumps(payload).encode()),patch('review.enrich_report'):
                collect.main()
            saved=json.loads(path.read_text(encoding='utf-8'))['matches'][0]
            self.assertEqual([p['civilization'] for p in saved['players']],['Franks','Danes'])

    def test_ranked_rating_is_read_once_per_stored_match_and_kept(self):
        # user 12-04: the opponent's ranked rating also beside quick-play matches
        payload={'result':{'code':0},'statGroups':[{'id':5,'members':[{'profile_id':111}]},{'id':6,'members':[{'profile_id':333}]},{'id':7,'members':[{'profile_id':111},{'profile_id':333}]}],
                 'leaderboardStats':[{'statgroup_id':5,'leaderboard_id':3,'rating':1110,'wins':7,'losses':3},{'statgroup_id':5,'leaderboard_id':4,'rating':900,'wins':1,'losses':1},
                                     {'statgroup_id':7,'leaderboard_id':3,'rating':2000,'wins':1,'losses':0},{'statgroup_id':6,'leaderboard_id':4,'rating':950,'wins':1,'losses':1}]}
        asked=[]
        def fake(url,limit=0):
            asked.append(url);return json.dumps(payload).encode()
        rows=[{'id':1,'players':[{'profile_id':111},{'profile_id':222}]},{'id':2,'players':[{'profile_id':333},{'profile_id':222,'ranked_1v1':{'rating':5}}]}]
        kept={(1,222):{'rating':1087,'games':43,'checked_at':'old'}}
        with patch.object(collect,'fetch',fake):
            collect.ranked_1v1(rows,kept,'now')
        self.assertEqual(len(asked),1)
        self.assertIn('profile_ids=%5B111%2C333%5D',asked[0])
        self.assertEqual(rows[0]['players'],[{'profile_id':111,'ranked_1v1':{'rating':1110,'games':10,'checked_at':'now'}},{'profile_id':222,'ranked_1v1':kept[(1,222)]}])
        self.assertEqual(rows[1]['players'][0]['ranked_1v1'],{'rating':None,'checked_at':'now'})  # no ranked 1v1 record
        self.assertEqual(rows[1]['players'][1]['ranked_1v1'],{'rating':5})
        def broken(url,limit=0):raise OSError('down')
        rows=[{'id':3,'players':[{'profile_id':444}]}]
        with patch.object(collect,'fetch',broken):
            collect.ranked_1v1(rows,{},'now')
        self.assertEqual(rows,[{'id':3,'players':[{'profile_id':444}]}])  # left out: the next run asks again

    def test_first_run_accepts_null_profile(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':None,'matches':[]})
            payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit','0','--output',str(path)]),patch.object(collect,'fetch',return_value=json.dumps(payload).encode()):
                collect.main()
            self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['profile']['id'],1234)
            status=json.loads((path.parent/'status.json').read_text(encoding='utf-8'))
            self.assertIsNone(status['sync_error'])
            self.assertEqual(status['schema_version'],1)
            self.assertEqual(status['last_checked_at'],json.loads(path.read_text(encoding='utf-8'))['last_checked_at'])

    def test_write_json_retries_a_briefly_held_file(self):
        real=collect.os.replace
        calls=[]
        def flaky(src,dst):
            calls.append(dst)
            if len(calls)<3:
                raise PermissionError('held')
            return real(src,dst)
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            with patch.object(collect.os,'replace',side_effect=flaky),patch.object(collect.time,'sleep'):
                collect.write_json(path,{'a':1})
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')),{'a':1})
            self.assertEqual(len(calls),3)

    def test_analysis_deadline(self):
        with patch.dict('os.environ',{},clear=False) as env:
            env.pop('AOE2_ANALYSIS_DEADLINE',None)
            self.assertTrue(collect.has_time())
            env['AOE2_ANALYSIS_DEADLINE']='1'
            self.assertFalse(collect.has_time())
            env['AOE2_ANALYSIS_DEADLINE']='9999999999'
            self.assertTrue(collect.has_time())
            env['AOE2_ANALYSIS_DEADLINE']='soon'
            self.assertTrue(collect.has_time())

    def test_no_replay_is_fetched_after_the_deadline(self):
        payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
        rows=[{'id':1,'started_at':10,'players_count':2,'analysis_status':'complete','map':'Old',
               'analysis':{'analysis_revision':4,'map':'Old','opponents':[]}}]
        asked=[]
        def fetch(url,limit=None):
            if 'getRecentMatchHistory' in url:
                return json.dumps(payload).encode()
            asked.append(url)
            return b'replay'
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':{'id':1234},'matches':rows})
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit','5','--header-limit','0','--output',str(path)]),patch.object(collect,'fetch',side_effect=fetch),patch('review.enrich_report'),patch.dict('os.environ',{'AOE2_ANALYSIS_DEADLINE':'1'}):
                collect.main()
            self.assertEqual(asked,[])
            saved=json.loads(path.read_text(encoding='utf-8'))['matches'][0]
            self.assertEqual(saved['analysis']['analysis_revision'],4)

    def test_archived_pending_match_can_receive_its_first_analysis(self):
        payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
        rows=[{'id':12,'started_at':10,'players_count':2,'analysis_status':'pending','analysis':None}]
        result={'analysis_revision':collect.ANALYSIS_REVISION,'map':'Arabia','opponents':[],'villager_raids':[]}

        def fetch(url, limit=None):
            return json.dumps(payload).encode() if 'getRecentMatchHistory' in url else b'recording'

        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':{'id':1234},'matches':rows})
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit','0',
                                          '--upgrade-limit','1','--header-limit','0','--output',str(path)]), \
                 patch.object(collect,'fetch',side_effect=fetch), \
                 patch.object(collect,'analyze_replay',return_value=result) as analyze, patch('review.enrich_report'):
                collect.main()
            saved=json.loads(path.read_text(encoding='utf-8'))['matches'][0]
        analyze.assert_called_once_with(b'recording',1234)
        self.assertEqual(saved['analysis_status'],'complete')
        self.assertEqual(saved['analysis'],result)

    def test_upgrade_limit_brings_outdated_analyses_up_to_date(self):
        payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
        rows=[{'id':i,'started_at':i,'players_count':2,'analysis_status':'complete','map':'Old',
               'analysis':{'analysis_revision':4,'map':'Old','opponents':[]}} for i in (1,2,3)]
        newer={'analysis_revision':collect.ANALYSIS_REVISION,'map':'Arabia','opponents':[]}
        asked=[]
        def fetch(url,limit=None):
            if 'getRecentMatchHistory' in url:
                return json.dumps(payload).encode()
            asked.append(url)
            return b'replay'
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':{'id':1234},'matches':rows})
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit','0','--upgrade-limit','2','--header-limit','0','--output',str(path)]),patch.object(collect,'fetch',side_effect=fetch),patch.object(collect,'analyze_replay',return_value=newer),patch('review.enrich_report'):
                collect.main()
            saved={m['id']:m for m in json.loads(path.read_text(encoding='utf-8'))['matches']}
            self.assertEqual(len(asked),2)
            self.assertEqual([saved[i]['analysis']['analysis_revision'] for i in (3,2,1)],[collect.ANALYSIS_REVISION,collect.ANALYSIS_REVISION,4])

    def test_kept_rows_outside_the_api_window_are_upgraded_within_the_budget(self):
        payload={'result':{'code':0},'profiles':[],'matchHistoryStats':[]}
        def kept(match_id,started,revision):
            return {'id':match_id,'started_at':started,'players_count':2,'analysis_status':'complete','map':'Old',
                    'analysis':{'analysis_revision':revision,'map':'Old','opponents':[]}}
        rows=[kept(1,10,4),kept(2,30,4),kept(3,20,collect.ANALYSIS_REVISION),kept(4,40,4),
              {'id':5,'started_at':50,'players_count':2,'analysis_status':'unavailable','analysis':None,
               'attempt_revision':collect.ANALYSIS_REVISION,'attempts':3}]
        newer={'analysis_revision':collect.ANALYSIS_REVISION,'map':'Arabia','opponents':[]}
        asked=[]
        def fetch(url,limit=None):
            if 'getRecentMatchHistory' in url:
                return json.dumps(payload).encode()
            asked.append(url)
            if 'gameId=4&' in url:
                raise OSError('expired replay')
            return b'replay'
        def run(limit):
            with patch.object(sys,'argv',['collect','--profile-id','1234','--limit',str(limit),'--header-limit','0','--output',str(path)]),patch.object(collect,'fetch',side_effect=fetch),patch.object(collect,'analyze_replay',return_value=newer),patch('review.enrich_report'):
                collect.main()
            return {m['id']:m for m in json.loads(path.read_text(encoding='utf-8'))['matches']}
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'report.json'
            collect.write_json(path,{'schema_version':1,'profile':{'id':1234},'matches':rows})
            saved=run(2)
            # newest outdated rows first: 4 (its replay is gone) and 2; 1 waits for the next run
            self.assertEqual([u.split('gameId=')[1].split('&')[0] for u in asked],['4','2'])
            self.assertEqual(saved[4]['analysis']['analysis_revision'],4)
            self.assertEqual(saved[4]['analysis_upgrade'],{'revision':collect.ANALYSIS_REVISION,'attempts':1})
            self.assertEqual(saved[2]['analysis'],newer)
            self.assertEqual(saved[2]['map'],'Arabia')
            self.assertNotIn('analysis_upgrade',saved[2])
            self.assertEqual(saved[1]['analysis']['analysis_revision'],4)
            self.assertEqual(saved[3]['analysis']['analysis_revision'],collect.ANALYSIS_REVISION)
            self.assertEqual(saved[5]['analysis_status'],'unavailable')
            asked.clear()
            saved=run(0)
            self.assertEqual(asked,[])
            saved=run(5)
            self.assertEqual(saved[1]['analysis'],newer)
            run(5);run(5)
            asked.clear()
            saved=run(5)
            # three failed tries at this revision: the lost replay is not asked for again
            self.assertEqual(asked,[])
            self.assertEqual(saved[4]['analysis']['analysis_revision'],4)

    def test_upgrade_failure_keeps_success_and_has_bounded_retries(self):
        old={'analysis':{'analysis_revision':4,'metrics':{'preserved':True}},'analysis_status':'complete'}
        row=dict(old)
        with patch.object(collect,'fetch',side_effect=OSError('expired replay')):
            self.assertTrue(collect.upgrade_analysis(row,old,{'id':123},1))
        self.assertEqual(row['analysis'],old['analysis'])
        self.assertEqual(row['analysis_status'],'complete')
        row['analysis_upgrade']['attempts']=3
        with patch.object(collect,'fetch') as remote:
            self.assertFalse(collect.upgrade_analysis(row,row,{'id':123},1))
            remote.assert_not_called()

    def test_upgrade_success_replaces_analysis_and_clears_retry_state(self):
        old={'analysis':{'analysis_revision':4},'analysis_status':'complete'}
        row=dict(old)
        newer={'analysis_revision':collect.ANALYSIS_REVISION,'metrics':{'age_checkpoints':{}}}
        with patch.object(collect,'fetch',return_value=b'replay'),patch.object(collect,'analyze_replay',return_value=newer):
            self.assertTrue(collect.upgrade_analysis(row,old,{'id':123},1))
        self.assertEqual(row['analysis'],newer)
        self.assertNotIn('analysis_upgrade',row)


if __name__=='__main__': unittest.main()


def _de_entry(profile, civ, choice, kind=2, pool=()):
    import struct
    s = lambda b: b'\x60\x0a' + struct.pack('<H', len(b)) + b
    return (struct.pack('<Ii', 15, 1) + b'\xff\x02\x02' + bytes.fromhex('97948273') + bytes([74])
            + struct.pack('<I', choice)[:3] + b'\x00' + struct.pack('<II', civ, len(pool))
            + b''.join(struct.pack('<I', c) for c in pool) + s(b'') + b'\x00' + s(b'') + s(b'name')
            + struct.pack('<Ii', kind, profile) + b'\x00' * 16)


def test_random_civ_flags_reads_the_civ_choice(monkeypatch):
    import io as _io
    blob = (b'\x00' * 40 + _de_entry(26260702, 6, 1) + _de_entry(5744571, 2, 0, pool=(2,))
            + _de_entry(77, 9, 2) + _de_entry(-1, 1, 1, kind=1))
    monkeypatch.setattr('mgz.fast.header.decompress', lambda _h: _io.BytesIO(blob))
    # 1 = Random, 0 = picked; an unknown value and an empty slot are left out
    assert collect.random_civ_flags(b'x') == {26260702: True, 5744571: False}


def test_civ_choices_fill_from_analysis_or_header_within_the_budget(monkeypatch):
    players = lambda: [{'profile_id': 1, 'is_self': True}, {'profile_id': 2, 'is_self': False}]
    rows = [
        {'id': 10, 'started_at': 5, 'players': players(), 'analysis': {'analysis_revision': 30, 'random_civ': True, 'opponents': [{'random_civ': False}]}},
        {'id': 11, 'started_at': 4, 'players': players(), 'analysis': None},
        {'id': 12, 'started_at': 3, 'players': players(), 'analysis': {'analysis_revision': 29, 'random_civ': True, 'opponents': [{}]}},
        {'id': 13, 'started_at': 2, 'players': players(), 'civ_choice': {'1': False}},
        {'id': 14, 'started_at': 1, 'players': players(), 'civ_choice_tries': 2},
    ]
    asked = []
    def fetch(url, limit=None):
        asked.append(url.split('gameId=')[1].split('&')[0])
        if '=12&' in url:
            raise OSError('expired')
        return b'replay'
    monkeypatch.setattr(collect, 'fetch', fetch)
    monkeypatch.setattr(collect, 'decode_replay', lambda raw: raw)
    monkeypatch.setattr(collect, 'random_civ_flags', lambda decoded: {1: False, 2: True})
    collect.civ_choices(rows, 1, 5)
    assert asked == ['11', '12']                       # 10 from its analysis, 13 and 14 left alone
    assert rows[0]['civ_choice'] == {'1': True, '2': False}
    assert rows[1]['civ_choice'] == {'1': False, '2': True}
    assert 'civ_choice' not in rows[2] and rows[2]['civ_choice_tries'] == 1
    asked.clear()
    collect.civ_choices(rows, 1, 0)
    assert asked == []
    collect.civ_choices(rows, 1, 5)
    assert asked == ['12'] and rows[2]['civ_choice_tries'] == 2
    asked.clear()
    collect.civ_choices(rows, 1, 5)
    assert asked == []


def test_random_civ_flags_unreadable_header_is_empty(monkeypatch):
    def boom(_h): raise RuntimeError('bad')
    monkeypatch.setattr('mgz.fast.header.decompress', boom)
    assert collect.random_civ_flags(b'x') == {}
