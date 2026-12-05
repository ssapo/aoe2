"""APP-28: the collector's progress file (scripts/collect.py --progress)."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import collect


class ProgressTests(unittest.TestCase):
    def read(self, path):
        return json.loads(Path(path).read_text(encoding='utf-8'))

    def test_stages_carry_match_count_and_a_fraction_that_never_goes_back(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'progress.json'
            ticks = iter(range(100, 200))
            progress = collect.Progress(path, clock=lambda: next(ticks))
            seen = []
            progress.stage('listing'); seen.append(self.read(path))
            progress.plan(2)
            progress.next_match(11); seen.append(self.read(path))
            progress.stage('analyse'); seen.append(self.read(path))
            progress.stage('engine'); seen.append(self.read(path))
            progress.stage('download'); seen.append(self.read(path))  # a second replay address for the same match
            progress.next_match(12); seen.append(self.read(path))
            progress.stage('analyse'); seen.append(self.read(path))
            progress.next_match(13); seen.append(self.read(path))  # more than planned: the total grows
            progress.stage('wrapup'); seen.append(self.read(path))
            progress.stage('save'); seen.append(self.read(path))
            progress.stage('done'); seen.append(self.read(path))
            fractions = [row['fraction'] for row in seen]
            self.assertEqual(fractions, sorted(fractions))
            self.assertEqual(fractions[0], 0.0)
            self.assertEqual(fractions[-1], 1.0)
            self.assertTrue(all(0 <= f <= 1 for f in fractions))
            self.assertEqual([seen[1][k] for k in ('stage', 'label', 'current', 'total', 'match_id')], ['download', '리플 받는 중', 1, 2, 11])
            self.assertEqual([seen[2][k] for k in ('stage', 'label', 'current', 'total', 'match_id')], ['analyse', '분석 중', 1, 2, 11])
            self.assertEqual(seen[3]['label'], '엔진 재현 중')
            self.assertEqual(seen[4]['fraction'], seen[3]['fraction'])  # back to download: the fraction stays
            self.assertEqual((seen[6]['current'], seen[6]['total'], seen[6]['match_id']), (2, 2, 12))
            self.assertEqual((seen[7]['current'], seen[7]['total']), (3, 3))
            self.assertIsNone(seen[8]['match_id'])
            self.assertEqual(seen[0]['started_at'], 100)
            self.assertGreater(seen[-1]['updated_at'], seen[0]['updated_at'])
            self.assertEqual(set(collect.PROGRESS_STAGES), {'listing', 'download', 'analyse', 'engine', 'wrapup', 'save', 'done'})

    def test_write_is_a_rename_and_leaves_no_partial_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'progress.json'
            progress = collect.Progress(path)
            replaced = []
            real = collect.os.replace
            with patch.object(collect.os, 'replace', side_effect=lambda a, b: (replaced.append((Path(a), Path(b))), real(a, b))[1]):
                progress.stage('listing')
                progress.stage('save')
            self.assertEqual({b for _, b in replaced}, {path})
            self.assertTrue(all(a.parent == path.parent and a != path for a, _ in replaced))
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['progress.json'])
            self.assertEqual(self.read(path)['stage'], 'save')

    def test_unwritable_path_and_no_path_never_fail(self):
        with tempfile.TemporaryDirectory() as folder:
            missing = Path(folder) / 'no-such-folder' / 'deeper' / 'progress.json'
            progress = collect.Progress(missing)
            for step in ('listing', 'wrapup', 'save', 'done'):
                progress.stage(step)
            progress.next_match(5)
            self.assertFalse(missing.exists())
            blocked = Path(folder) / 'is-a-folder'
            blocked.mkdir()
            collect.Progress(blocked).stage('listing')  # the target is a directory
            self.assertTrue(blocked.is_dir())
        silent = collect.Progress()
        silent.plan('x')
        silent.next_match(1)
        silent.stage('done')
        self.assertIsNone(silent.path)

    def run_main(self, folder, extra):
        """main() over a fake match list of two new matches; returns the progress snapshots seen on the way."""
        output = Path(folder) / 'report.json'
        listing = {'result': {'code': 0}, 'profiles': [], 'matchHistoryStats': [
            {'id': n, 'startgametime': n, 'completiontime': n + 1,
             'matchhistoryreportresults': [{'profile_id': 1234}, {'profile_id': 5}]} for n in (7, 8)]}
        snapshots = []
        watch = Path(folder) / 'progress.json'

        def snap():
            if watch.exists():
                snapshots.append(json.loads(watch.read_text(encoding='utf-8')))

        def fetch(url, limit=None):
            snap()
            return json.dumps(listing).encode() if 'getRecentMatchHistory' in url else b'raw'

        def analyse(raw, own_id):
            snap()
            return {'map': 'Arabia'}

        def stored(*a, **k):
            snap()

        with patch.object(sys, 'argv', ['collect', '--profile-id', '1234', '--output', str(output), '--limit', '2', *extra]), \
                patch.object(collect, 'fetch', side_effect=fetch), patch.object(collect, 'analyze_replay', side_effect=analyse), \
                patch.object(collect, 'metadata', side_effect=lambda m, own, names: {'id': int(m['id']), 'started_at': m['startgametime'], 'players_count': 2}), \
                patch.object(collect, 'replay_urls', return_value=['https://example.invalid/replay']), \
                patch.object(collect, 'civ_choices', side_effect=stored), patch.object(collect, 'replay_civilizations'), \
                patch.object(collect, 'ranked_1v1'), patch.object(collect, 'write_report', side_effect=stored), \
                patch.object(collect, 'print', create=True):
            collect.main()
        snap()
        return snapshots, watch

    def test_main_reports_every_stage_in_order(self):
        with tempfile.TemporaryDirectory() as folder:
            snapshots, watch = self.run_main(folder, ['--progress', str(Path(folder) / 'progress.json')])
            self.assertEqual([(s['stage'], s['current'], s['total'], s['match_id']) for s in snapshots], [
                ('listing', 0, 0, None), ('download', 1, 2, 8), ('analyse', 1, 2, 8),
                ('download', 2, 2, 7), ('analyse', 2, 2, 7), ('wrapup', 2, 2, None), ('save', 2, 2, None), ('done', 2, 2, None)])
            fractions = [s['fraction'] for s in snapshots]
            self.assertEqual(fractions, sorted(fractions))
            self.assertEqual(fractions[-1], 1.0)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['progress.json'])

    def test_main_without_the_option_writes_nothing(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(collect.os.environ, {}, clear=False):
            collect.os.environ.pop('AOE2_PROGRESS_FILE', None)
            snapshots, watch = self.run_main(folder, [])
            self.assertEqual(snapshots, [])
            self.assertEqual(list(Path(folder).iterdir()), [])
            self.assertIsNone(collect.PROGRESS.path)

    def test_environment_variable_names_the_file_too(self):
        with tempfile.TemporaryDirectory() as folder:
            with patch.dict(collect.os.environ, {'AOE2_PROGRESS_FILE': str(Path(folder) / 'progress.json')}):
                snapshots, watch = self.run_main(folder, [])
            self.assertEqual(snapshots[-1]['stage'], 'done')


if __name__ == '__main__':
    unittest.main()