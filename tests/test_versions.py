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
        self.assertEqual(backlog.outdated({'matches': rows}), 2)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'profiles/5').mkdir(parents=True)
            (root / 'report.json').write_text(json.dumps({'matches': rows}), encoding='utf-8')
            (root / 'profiles/5/report.json').write_text(json.dumps({'matches': rows[1:2]}), encoding='utf-8')
            (root / 'profiles/6').mkdir()
            (root / 'profiles/6/report.json').write_text('not json', encoding='utf-8')
            self.assertEqual(backlog.backlog(root), 3)

    def test_analysis_made_without_the_engine_is_redone_once_a_run_has_it(self):
        # 12-03: the engine patch could not be fetched in one run, and 14 matches were analysed without it
        r = collect.ANALYSIS_REVISION
        missing = {'analysis_revision': r, 'engine_income': None, 'engine_missing': True}
        with tempfile.TemporaryDirectory() as folder:
            binary, data = Path(folder) / 'census', Path(folder) / 'game.dat'
            binary.write_bytes(b''), data.write_bytes(b'')
            saved = {k: engine_income.os.environ.get(k) for k in ('AOE2_ENGINE_BIN', 'AOE2_ENGINE_DATA')}
            try:
                for k in saved:
                    engine_income.os.environ.pop(k, None)
                self.assertFalse(engine_income.engine_ready())
                self.assertFalse(collect.needs_upgrade(missing))  # no engine in this run either: nothing to gain
                engine_income.os.environ.update(AOE2_ENGINE_BIN=str(binary), AOE2_ENGINE_DATA=str(data))
                self.assertTrue(engine_income.engine_ready())
                self.assertTrue(collect.needs_upgrade(missing))
                self.assertFalse(collect.needs_upgrade({'analysis_revision': r, 'engine_income': None}))
                self.assertTrue(collect.needs_upgrade({'analysis_revision': r - 1}))
                # the rows of that run, from before the flag existed, are listed by match id
                listed = next(iter(collect.ANALYSED_WITHOUT_ENGINE))
                self.assertTrue(collect.needs_upgrade({'analysis_revision': r, 'engine_income': None}, listed))
                self.assertFalse(collect.needs_upgrade({'analysis_revision': r, 'engine_income': {'points': []}}, listed))
                self.assertEqual(backlog.outdated({'matches': [{'id': listed, 'analysis_status': 'complete',
                                                                'analysis': {'analysis_revision': r}}]}), 1)
                self.assertEqual(backlog.outdated({'matches': [{'analysis_status': 'complete', 'analysis': missing}]}), 1)
            finally:
                for k, v in saved.items():
                    if v is None:
                        engine_income.os.environ.pop(k, None)
                    else:
                        engine_income.os.environ[k] = v

    def test_backlog_is_counted_before_collecting_only_once_the_engine_is_ready(self):
        # 12-04: counted before the engine step, the matches analysed without the engine were missing from the
        # "before" number, so the run never saw progress and did not start the next one
        text = (Path(__file__).resolve().parents[1] / '.github/workflows/update.yml').read_text(encoding='utf-8')
        engine, before, collect_step = (text.index(s) for s in (
            'echo "AOE2_ENGINE_BIN=', 'echo "BACKLOG_BEFORE=', '- name: Collect public matches'))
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
