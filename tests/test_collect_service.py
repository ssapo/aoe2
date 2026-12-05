import sys,unittest,threading,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from collect_service import Jobs,Busy,Dispatcher,DISPATCH_URL

class ServiceTests(unittest.TestCase):
    def test_duplicate_requests_share_one_job_and_global_concurrency_is_bounded(self):
        gate=threading.Event();calls=[]
        def run(pid):calls.append(pid);gate.wait(2);return {'profile':{'id':pid},'matches':[]}
        jobs=Jobs(runner=run)
        try:
            key,_=jobs.start(199325);self.assertEqual(jobs.start(199325)[0],key)
            with self.assertRaises(Busy):jobs.start(26260702)
            gate.set();jobs.pool.shutdown(wait=True)
            self.assertEqual(calls,[199325]);self.assertEqual(jobs.get(key)['state'],'complete')
        finally:gate.set();jobs.pool.shutdown(wait=True)

    def test_wrong_account_and_errors_never_complete(self):
        jobs=Jobs(runner=lambda pid:{'profile':{'id':1},'matches':[]})
        key,_=jobs.start(199325);jobs.pool.shutdown(wait=True);self.assertEqual(jobs.get(key)['state'],'failed');self.assertNotIn('report',jobs.get(key))

    def test_invalid_profile_cannot_reach_runner(self):
        jobs=Jobs(runner=lambda pid:self.fail('called'))
        try:
            for value in ['../secret','1; echo x','0','-1']:
                with self.assertRaises(ValueError):jobs.start(value)
        finally:jobs.pool.shutdown(wait=True)

class ServiceHTTPTests(unittest.TestCase):
    def test_health_post_poll_and_origin_rejection_over_http(self):
        import json,urllib.request,urllib.error
        from http.server import ThreadingHTTPServer
        from collect_service import Handler
        jobs=Jobs(runner=lambda pid:{'profile':{'id':pid},'matches':[]})
        class TestHandler(Handler):pass
        TestHandler.jobs=jobs
        server=ThreadingHTTPServer(('127.0.0.1',0),TestHandler)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        base=f'http://127.0.0.1:{server.server_port}'
        try:
            self.assertEqual(json.load(urllib.request.urlopen(base+'/health'))['status'],'ok')
            request=urllib.request.Request(base+'/collect',data=b'{"profile_id":199325}',headers={'Content-Type':'application/json','Origin':'https://ssapo.github.io'})
            response=urllib.request.urlopen(request);self.assertEqual(response.status,202);self.assertEqual(response.headers['Access-Control-Allow-Origin'],'https://ssapo.github.io');job=json.load(response)
            jobs.pool.shutdown(wait=True)
            result=json.load(urllib.request.urlopen(base+'/jobs/'+job['job_id']))
            self.assertEqual(result['report']['profile']['id'],199325)
            bad=urllib.request.Request(base+'/collect',data=b'{"profile_id":199325}',headers={'Content-Type':'application/json','Origin':'https://other.example'})
            with self.assertRaises(urllib.error.HTTPError) as error:urllib.request.urlopen(bad)
            self.assertEqual(error.exception.code,403)
        finally:server.shutdown();server.server_close();thread.join(2);jobs.pool.shutdown(wait=True)


class FakeResponse:
    def __init__(self,status):self.status=status
    def __enter__(self):return self
    def __exit__(self,*a):return False

class DispatchTests(unittest.TestCase):
    """DEC-01: a direct collection asks GitHub to run the published collection for the same profile."""
    TOKEN='github_pat_FAKE_for_test_only'
    def test_without_token_nothing_is_sent(self):
        d=Dispatcher(token='',opener=lambda *a,**k:self.fail('sent'))
        self.assertFalse(d.enabled);self.assertEqual(d.request(199325),'off')

    def test_request_shape_cooldown_and_retry_after_failure(self):
        import json
        sent=[];now=[1000.0];status=[204]
        def opener(request,timeout):sent.append(request);return FakeResponse(status[0])
        d=Dispatcher(token=self.TOKEN,opener=opener,clock=lambda:now[0])
        self.assertEqual(d.request('199325'),'requested')
        r=sent[0]
        self.assertEqual((r.full_url,r.get_method()),(DISPATCH_URL,'POST'))
        self.assertEqual(json.loads(r.data),{'ref':'main','inputs':{'profile_id':'199325'}})
        self.assertEqual(r.get_header('Authorization'),'Bearer '+self.TOKEN)
        self.assertEqual(r.get_header('Accept'),'application/vnd.github+json')
        self.assertEqual(d.request(199325),'recent');self.assertEqual(len(sent),1)
        self.assertEqual(d.request(26260702),'requested')        # another profile is not held back
        now[0]+=1801;status[0]=500
        self.assertEqual(d.request(199325),'failed')
        status[0]=204;self.assertEqual(d.request(199325),'requested')  # a failure does not start the cooldown
        def broken(request,timeout):raise OSError('network down '+request.get_header('Authorization'))
        self.assertEqual(Dispatcher(token=self.TOKEN,opener=broken).request(1),'failed')
        with self.assertRaises(ValueError):d.request('../x')

    def test_token_is_never_shown(self):
        d=Dispatcher(token=self.TOKEN,opener=lambda *a,**k:FakeResponse(204))
        self.assertNotIn(self.TOKEN,repr(d)+str(d)+repr([d]))

    def test_finished_job_records_the_request_and_failed_job_sends_nothing(self):
        calls=[]
        class Fake:
            enabled=True
            def request(self,pid):calls.append(pid);return 'requested'
        jobs=Jobs(runner=lambda pid:{'profile':{'id':pid},'matches':[]},dispatcher=Fake())
        key,_=jobs.start(199325);jobs.pool.shutdown(wait=True)
        self.assertEqual(jobs.get(key)['state'],'complete');self.assertEqual(jobs.get(key)['shared'],'requested');self.assertEqual(calls,[199325])
        jobs=Jobs(runner=lambda pid:{'profile':{'id':1},'matches':[]},dispatcher=Fake())
        key,_=jobs.start(199325);jobs.pool.shutdown(wait=True)
        self.assertEqual(jobs.get(key)['state'],'failed');self.assertEqual(calls,[199325])

    def test_health_says_whether_publishing_is_on_without_the_token(self):
        import json,urllib.request
        from http.server import ThreadingHTTPServer
        from collect_service import Handler
        jobs=Jobs(runner=lambda pid:{'profile':{'id':pid},'matches':[]},dispatcher=Dispatcher(token=self.TOKEN,opener=lambda *a,**k:FakeResponse(204)))
        class TestHandler(Handler):pass
        TestHandler.jobs=jobs
        server=ThreadingHTTPServer(('127.0.0.1',0),TestHandler)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            raw=urllib.request.urlopen(f'http://127.0.0.1:{server.server_port}/health').read().decode()
            self.assertTrue(json.loads(raw)['publish']);self.assertNotIn(self.TOKEN,raw)
        finally:server.shutdown();server.server_close();thread.join(2);jobs.pool.shutdown(wait=True)

class ProgressTests(unittest.TestCase):
    """APP-28: queued and running jobs say how far they are."""
    def test_running_job_reports_the_collectors_progress_file_and_cleans_it_up(self):
        import json
        gate=threading.Event();ready=threading.Event();files=[]
        def run(pid,progress=None):
            files.append(progress)
            progress.write_text(json.dumps({'stage':'analyse','label':'ignored','current':1,'total':2,'match_id':525387497,'fraction':0.37}),encoding='utf-8')
            ready.set();gate.wait(5);return {'profile':{'id':pid},'matches':[]}
        clock=[100.0];jobs=Jobs(runner=run,clock=lambda:clock[0])
        try:
            key,_=jobs.start(199325);self.assertTrue(ready.wait(5));clock[0]=112.5
            row=jobs.get(key)
            self.assertEqual(row['state'],'running');self.assertEqual(row['profile_id'],199325)
            self.assertEqual(row['progress'],{'stage':'analyse','label':'분석 중','current':1,'total':2,'fraction':0.37,'match_id':525387497,'elapsed_seconds':12.5})
            self.assertFalse(set(row)&{'created','started','progress_file','last_progress'})
            # an answer never goes backwards, and a half-written or foreign file keeps the last good answer
            files[0].write_text(json.dumps({'stage':'download','current':2,'total':2,'fraction':0.1}),encoding='utf-8')
            later=jobs.get(key)['progress'];self.assertEqual((later['stage'],later['label'],later['current'],later['fraction']),('download','리플 받는 중',2,0.37))
            files[0].write_text('{"stage":',encoding='utf-8');self.assertEqual(jobs.get(key)['progress']['stage'],'download')
            files[0].write_text(json.dumps({'stage':'<b>x</b>','fraction':0.9}),encoding='utf-8');self.assertEqual(jobs.get(key)['progress']['fraction'],0.37)
            gate.set();jobs.pool.shutdown(wait=True)
            done=jobs.get(key);self.assertEqual(done['state'],'complete');self.assertNotIn('progress',done)
            self.assertEqual(set(done),{'profile_id','state','report','shared'})
            self.assertFalse(files[0].exists());self.assertEqual(list(files[0].parent.iterdir()),[])
        finally:
            gate.set();jobs.pool.shutdown(wait=True)
            if jobs.progress_folder:jobs.progress_folder.rmdir()
    def test_queued_and_not_yet_reporting_jobs_and_old_style_runners(self):
        gate=threading.Event();ready=threading.Event()
        def run(pid):ready.set();gate.wait(5);raise RuntimeError('boom')
        clock=[50.0];jobs=Jobs(runner=run,clock=lambda:clock[0])
        try:
            key,_=jobs.start(199325);self.assertTrue(ready.wait(5));clock[0]=53.0
            progress=jobs.get(key)['progress']
            self.assertEqual((progress['stage'],progress['label'],progress['fraction'],progress['current'],progress['total'],progress['match_id']),('starting','수집 준비 중',0.0,0,0,None))
            self.assertIsNone(jobs.progress_folder)
            gate.set();jobs.pool.shutdown(wait=True)
            failed=jobs.get(key);self.assertEqual(failed['state'],'failed');self.assertNotIn('progress',failed);self.assertEqual(set(failed),{'profile_id','state','message'})
        finally:gate.set();jobs.pool.shutdown(wait=True)
        waiting=Jobs(runner=run,clock=lambda:9.0);waiting.rows['k']={'profile_id':1,'state':'queued','created':2.0}
        queued=waiting.get('k');waiting.pool.shutdown(wait=True)
        self.assertEqual(queued['progress'],{'stage':'queued','label':'대기 중','current':0,'total':0,'fraction':0.0,'match_id':None,'position':1,'elapsed_seconds':7.0})
    def test_progress_file_reader_refuses_what_it_does_not_know(self):
        import json,tempfile
        from collect_service import read_progress
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'p.json';self.assertIsNone(read_progress(path))
            path.write_text(json.dumps({'stage':'save','current':-3,'total':1,'fraction':7,'match_id':'12'}),encoding='utf-8')
            self.assertEqual(read_progress(path),{'stage':'save','current':0,'total':1,'fraction':1.0,'match_id':None})
            path.write_text(json.dumps({'stage':'done','pad':'x'*5000}),encoding='utf-8');self.assertIsNone(read_progress(path))
            path.write_text('[]',encoding='utf-8');self.assertIsNone(read_progress(path))
    def test_collector_is_started_with_the_progress_file_only_when_one_is_given(self):
        import json,tempfile,collect_service
        from unittest.mock import patch
        commands=[]
        def fake_run(command,**options):
            commands.append(command);Path(command[command.index('--output')+1]).write_text(json.dumps({'profile':{'id':199325},'matches':[]}),encoding='utf-8')
            return type('Result',(),{'returncode':0})()
        with patch.object(collect_service.urllib.request,'urlopen',side_effect=OSError('offline')),patch.object(collect_service.subprocess,'run',side_effect=fake_run):
            collect_service.collect(199325);collect_service.collect(199325,progress=Path('some')/'progress.json')
        self.assertNotIn('--progress',commands[0]);self.assertEqual(commands[1][-2:],['--progress',str(Path('some')/'progress.json')])
        self.assertEqual(commands[0][-2:],['--limit','2'])
    def test_health_says_the_server_reports_progress(self):
        import json,urllib.request
        from http.server import ThreadingHTTPServer
        from collect_service import Handler
        Handler.jobs=Jobs(runner=lambda pid:{'profile':{'id':pid},'matches':[]})
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{server.server_address[1]}/health',timeout=5) as h:self.assertIs(json.loads(h.read())['progress'],True)
        finally:server.shutdown();server.server_close();Handler.jobs.pool.shutdown(wait=True)
