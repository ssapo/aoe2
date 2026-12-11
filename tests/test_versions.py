"""Version stamps (engine result, site/data/version.json) and the outdated-analysis backlog."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import backlog
import collect
import engine_income
import site_version


class VersionTests(unittest.TestCase):
    def test_engine_version_from_the_workflow_environment(self):
        self.assertIsNone(engine_income.engine_version({}))
        env = {'ENGINE_RESEARCH_COMMIT': '6780a04abcdef', 'ENGINE_PATCH_SHA': '26c6a1700ef167a8befe71b7'}
        self.assertEqual(engine_income.engine_version(env), {'research_commit': '6780a04', 'patch_sha256': '26c6a1700ef1'})
        self.assertEqual(engine_income.engine_version({'ENGINE_PATCH_SHA': 'abc'}), {'patch_sha256': 'abc'})
        env.update(ENGINE_RELEASE='engine-643642b905fd', ENGINE_NAME='R65w')
        self.assertEqual(engine_income.engine_version(env), {'release': 'engine-643642b905fd', 'name': 'R65w',
                                                             'research_commit': '6780a04', 'patch_sha256': '26c6a1700ef1'})

    def test_engine_release_is_used_only_when_it_matches_the_lock_and_the_format(self):
        import engine_release
        import hashlib
        root = Path(__file__).resolve().parents[1]
        tag = (root / 'engine/engine.lock').read_text(encoding='utf-8').strip()
        self.assertRegex(tag, r'^engine-[0-9a-f]{12}$')
        self.assertFalse((root / 'engine/switches.env').exists())  # the switches ship in the Release
        for name in ('update.yml', 'engine-check.yml'):  # the site downloads the engine, it does not build it
            text = (root / '.github/workflows' / name).read_text(encoding='utf-8')
            self.assertIn('gh release download "$tag" --repo ssapo/aoe2-data', text)
            self.assertNotIn('cargo', text)
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            data = folder / 'game.dat'
            data.write_bytes(b'dat')
            self.assertEqual(engine_release.check(folder, tag, data), (None, 'census is missing'))
            (folder / 'census').write_bytes(b'program')
            (folder / 'switches.env').write_bytes(b'GENIE_CORRECT=ids')
            sha = lambda name: hashlib.sha256((folder / name).read_bytes()).hexdigest()
            manifest = {'tag': tag, 'name': 'R65w', 'game_build': 188329, 'output_format': engine_income.ENGINE_OUTPUT_FORMAT,
                        'census_sha256': sha('census'), 'switches_sha256': sha('switches.env'),
                        'research_commit': '5782ce0abc', 'patch_sha256': '3610e4458c98ff'}
            write = lambda **changed: (folder / 'manifest.json').write_text(json.dumps(dict(manifest, **changed)), encoding='utf-8')
            write()
            lines, reason = engine_release.check(folder, tag, data)
            self.assertIsNone(reason)
            self.assertIn(f'ENGINE_RELEASE={tag}', lines)
            self.assertIn('ENGINE_NAME=R65w', lines)
            self.assertIn(f'AOE2_ENGINE_SWITCHES={folder / "switches.env"}', lines)
            write(output_format=engine_income.ENGINE_OUTPUT_FORMAT + 1)
            self.assertIn('output format', engine_release.check(folder, tag, data)[1])
            write(tag='engine-000000000000')
            self.assertIn('engine.lock names', engine_release.check(folder, tag, data)[1])
            write(census_sha256='0')
            self.assertEqual(engine_release.check(folder, tag, data)[1], 'census does not match the manifest')

    def test_site_version(self):
        v = site_version.version({'GITHUB_SHA': 'e988460123', 'ENGINE_RESEARCH_COMMIT': '6780a04aa'})
        self.assertEqual(v['analysis_revision'], collect.ANALYSIS_REVISION)
        self.assertEqual(v['site_commit'], 'e988460')
        self.assertEqual(v['engine'], {'research_commit': '6780a04'})
        self.assertNotIn('engine', site_version.version({}))
        self.assertNotIn('site_commit', site_version.version({}))

    def test_backlog_counts_retryable_outdated_analyses(self):
        r = collect.ANALYSIS_REVISION
        rows = [
            {'analysis_status': 'complete', 'analysis': {'analysis_revision': r}},
            {'analysis_status': 'complete', 'analysis': {'analysis_revision': r - 1}},
            {'analysis_status': 'complete', 'analysis': {'analysis_revision': r - 1},
             'analysis_upgrade': {'revision': r, 'attempts': 3}},
            {'analysis_status': 'complete', 'analysis': {'analysis_revision': r - 1},
             'analysis_upgrade': {'revision': r, 'attempts': 1}},
            {'analysis_status': 'pending', 'analysis': None},
        ]
        self.assertEqual(backlog.outdated({'matches': rows}), 3)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'profiles/5').mkdir(parents=True)
            (root / 'report.json').write_text(json.dumps({'matches': rows}), encoding='utf-8')
            (root / 'profiles/5/report.json').write_text(json.dumps({'matches': rows[1:2]}), encoding='utf-8')
            (root / 'profiles/6').mkdir()
            (root / 'profiles/6/report.json').write_text('not json', encoding='utf-8')
            self.assertEqual(backlog.backlog(root), 4)

    def test_analysis_made_without_the_engine_is_redone_once_a_run_has_it(self):
        # 12-03: the engine patch could not be fetched in one run, and 14 matches were analysed without it
        r = collect.ANALYSIS_REVISION
        missing = {'analysis_revision': r, 'engine_income': None, 'engine_missing': True}
        with tempfile.TemporaryDirectory() as folder:
            binary, switches, data = Path(folder) / 'census', Path(folder) / 'switches.env', Path(folder) / 'game.dat'
            binary.write_bytes(b''), switches.write_bytes(b''), data.write_bytes(b'')
            saved = {k: engine_income.os.environ.get(k) for k in ('AOE2_ENGINE_BIN', 'AOE2_ENGINE_SWITCHES', 'AOE2_ENGINE_DATA')}
            try:
                for k in saved:
                    engine_income.os.environ.pop(k, None)
                self.assertFalse(engine_income.engine_ready())
                self.assertFalse(collect.needs_upgrade(missing))  # no engine in this run either: nothing to gain
                engine_income.os.environ.update(AOE2_ENGINE_BIN=str(binary), AOE2_ENGINE_DATA=str(data))
                self.assertFalse(engine_income.engine_ready())  # the Release's switches are part of the engine
                engine_income.os.environ.update(AOE2_ENGINE_SWITCHES=str(switches))
                self.assertTrue(engine_income.engine_ready())
                self.assertTrue(collect.needs_upgrade(missing))
                self.assertFalse(collect.needs_upgrade({'analysis_revision': r, 'engine_income': None}))
                self.assertTrue(collect.needs_upgrade({'analysis_revision': r - 1}))
                # the rows of that run, from before the flag existed, are listed by match id
                listed = next(iter(collect.ANALYSED_WITHOUT_ENGINE))
                self.assertTrue(collect.needs_upgrade({'analysis_revision': r, 'engine_income': None}, listed))
                self.assertFalse(collect.needs_upgrade({'analysis_revision': r, 'engine_income': {'points': []}}, listed))
                # 12-04: redone with the engine but no verified income came out: not redone again in every run
                self.assertFalse(collect.needs_upgrade({'analysis_revision': r, 'engine_income': None, 'engine_ran': True}, listed))
                self.assertEqual(backlog.outdated({'matches': [{'id': listed, 'analysis_status': 'complete',
                                                                'analysis': {'analysis_revision': r}}]}), 1)
                self.assertEqual(backlog.outdated({'matches': [{'analysis_status': 'complete', 'analysis': missing}]}), 1)
            finally:
                for k, v in saved.items():
                    if v is None:
                        engine_income.os.environ.pop(k, None)
                    else:
                        engine_income.os.environ[k] = v

    def test_fast_deploy_changes_only_the_site_commit_and_collection_publishes_the_newest_code(self):
        # user 12-04: a screen change waited 30-60 minutes behind the collection run
        import json, os, tempfile
        from unittest.mock import patch
        import site_version
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'version.json'
            path.write_text(json.dumps({'schema_version': 1, 'analysis_revision': 7, 'built_at': 'then', 'site_commit': 'old', 'engine': {'name': 'R'}}), encoding='utf-8')
            with patch.dict(os.environ, {'SITE_COMMIT': 'abcdef0123', 'GITHUB_SHA': 'ffffffffff'}):
                site_version.main(path, site_only=True)
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')),
                             {'schema_version': 1, 'analysis_revision': 7, 'built_at': 'then', 'site_commit': 'abcdef0', 'engine': {'name': 'R'}})
        fast = (root / '.github/workflows/deploy.yml').read_text(encoding='utf-8')
        self.assertIn("- 'site/**'", fast)
        self.assertIn("- '!site/data/**'", fast)
        for word in ('collect_profiles', 'engine_release', 'AOE2_DATA_TOKEN', 'contents: write'):  # nothing but publishing
            self.assertNotIn(word, fast)
        slow = (root / '.github/workflows/update.yml').read_text(encoding='utf-8')
        pull, record, upload = (slow.index(s) for s in ('git pull --rebase --autostash origin main ||', 'python scripts/site_version.py', 'actions/upload-pages-artifact'))
        self.assertLess(pull, record)
        self.assertLess(record, upload)

    def test_backlog_is_counted_before_collecting_only_once_the_engine_is_ready(self):
        # 12-04: counted before the engine step, the matches analysed without the engine were missing from the
        # "before" number, so the run never saw progress and did not start the next one
        text = (Path(__file__).resolve().parents[1] / '.github/workflows/update.yml').read_text(encoding='utf-8')
        engine, before, collect_step = (text.index(s) for s in (
            'python scripts/engine_release.py', 'echo "BACKLOG_BEFORE=', '- name: Collect public matches'))
        self.assertLess(engine, before)
        self.assertLess(before, collect_step)

    def test_engine_missing_is_marked_only_where_the_engine_would_have_run(self):
        from types import SimpleNamespace as N
        from datetime import timedelta
        me, other, third = N(number=1), N(number=2), N(number=3)
        match = lambda players, build=188329, restored=0: N(players=players, build_version=build, restored_at=timedelta(seconds=restored))
        self.assertTrue(engine_income.engine_eligible(match([me, other]), me))
        self.assertFalse(engine_income.engine_eligible(match([me, other, third]), me))
        self.assertFalse(engine_income.engine_eligible(match([me, other], build=185872), me))
        self.assertFalse(engine_income.engine_eligible(match([me, other], restored=30), me))


if __name__ == '__main__':
    unittest.main()
