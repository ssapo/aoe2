"""APP-32: a failed analysis keeps its cause, and an old failure without one gets one more try."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import collect  # noqa: E402


class AnalysisErrorTests(unittest.TestCase):
    def run_main(self, folder, previous, analyse):
        output = Path(folder) / 'report.json'
        if previous is not None:
            output.write_text(json.dumps({'schema_version': 1, 'profile': {'id': 1234}, 'matches': previous}), encoding='utf-8')
        listing = {'result': {'code': 0}, 'profiles': [], 'matchHistoryStats': [
            {'id': 7, 'startgametime': 7, 'completiontime': 8,
             'matchhistoryreportresults': [{'profile_id': 1234}, {'profile_id': 5}]}]}
        saved, calls = [], []

        def fetch(url, limit=None):
            return json.dumps(listing).encode() if 'getRecentMatchHistory' in url else b'raw'

        def analysed(raw, own_id):
            calls.append(raw)
            return analyse()

        with patch.object(sys, 'argv', ['collect', '--profile-id', '1234', '--output', str(output), '--limit', '2']), \
                patch.object(collect, 'fetch', side_effect=fetch), patch.object(collect, 'analyze_replay', side_effect=analysed), \
                patch.object(collect, 'metadata', side_effect=lambda m, own, names: {'id': int(m['id']), 'started_at': m['startgametime'], 'players_count': 2}), \
                patch.object(collect, 'replay_urls', return_value=['https://example.invalid/replay']), \
                patch.object(collect, 'civ_choices'), patch.object(collect, 'replay_civilizations'), \
                patch.object(collect, 'ranked_1v1'), \
                patch.object(collect, 'write_report', side_effect=lambda path, data: saved.append(json.loads(json.dumps(data)))), \
                patch.object(collect, 'print', create=True):
            collect.main()
        return {m['id']: m for m in saved[-1]['matches']}, calls

    def broken(self):
        raise ValueError('unexpected header')

    def test_failure_records_its_cause(self):
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, None, self.broken)
        self.assertEqual(rows[7]['analysis_status'], 'parser_error')
        self.assertEqual(rows[7]['analysis_error'], 'ValueError: unexpected header')
        self.assertEqual(len(calls), 1)

    def test_old_failure_without_cause_gets_one_more_try(self):
        old = [{'id': 7, 'started_at': 7, 'analysis_status': 'parser_error', 'attempts': 3, 'analysis_note': 'x'}]
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, old, self.broken)
        # no attempt_revision (saved before APP-36): counted as an older revision, so the tries start over
        self.assertEqual((rows[7]['attempts'], rows[7]['analysis_error']), (1, 'ValueError: unexpected header'))
        self.assertEqual(len(calls), 1)

    def test_failure_with_cause_is_not_tried_again(self):
        old = [{'id': 7, 'started_at': 7, 'analysis_status': 'parser_error', 'attempts': 3, 'analysis_note': 'x',
                'analysis_error': 'ValueError: unexpected header', 'attempt_revision': collect.ANALYSIS_REVISION}]
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, old, self.broken)
        self.assertEqual(calls, [])
        self.assertEqual(rows[7]['analysis_error'], 'ValueError: unexpected header')

    def test_server_error_page_is_no_replay_not_a_parser_failure(self):
        def not_replay():
            raise ValueError(collect.NOT_A_REPLAY)
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, None, not_replay)
        self.assertEqual(rows[7]['analysis_status'], 'unavailable')
        self.assertEqual(rows[7]['analysis_note'], collect.SERVER_NO_REPLAY)
        # an old row (parser_error, 4 tries) is asked again, and analysed once the server gives the replay
        old = [{'id': 7, 'started_at': 7, 'analysis_status': 'parser_error', 'attempts': 4, 'analysis_note': 'x',
                'analysis_error': 'ValueError: ' + collect.NOT_A_REPLAY}]
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, old, lambda: {'map': 'Arabia'})
        self.assertEqual(len(calls), 1)
        self.assertEqual((rows[7]['analysis_status'], rows[7]['attempts']), ('complete', 1))
        # after 8 tries (in this analysis revision) it stops asking and stays 'no replay'
        old[0]['attempts'] = 8
        old[0]['attempt_revision'] = collect.ANALYSIS_REVISION
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, old, not_replay)
        self.assertEqual(calls, [])
        self.assertEqual((rows[7]['analysis_status'], rows[7]['analysis_note']), ('unavailable', collect.SERVER_NO_REPLAY))

    def test_non_replay_answer_is_described(self):
        for body, says in ((b'{"error":"not found"}', '(응답 21바이트: {"error":"not found"})'), (b'short', '(응답 5바이트)')):
            with self.assertRaises(ValueError) as caught:
                collect.decode_replay(body)
            self.assertTrue(str(caught.exception).startswith(collect.NOT_A_REPLAY))
            self.assertTrue(str(caught.exception).endswith(says), str(caught.exception))

    def test_recording_starting_with_angle_bracket_is_a_replay(self):
        # #525469000: its header length is 0x000A5F3C, so the file starts with b'<_\\n\\x00' — a real replay
        body = b'<_\n\x00\x00\x00\x00\x00' + bytes(range(256)) * 4
        self.assertEqual(collect.decode_replay(body), body)
        self.assertEqual(collect.decode_replay(b'{\x01\x00\x00' + bytes(100)), b'{\x01\x00\x00' + bytes(100))
        with self.assertRaises(ValueError):
            collect.decode_replay(b'<!DOCTYPE html><html><body>error</body></html>')

    def test_failed_match_gets_fresh_tries_after_an_analysis_revision(self):
        old = [{'id': 7, 'started_at': 7, 'analysis_status': 'parser_error', 'attempts': 4, 'analysis_note': 'x',
                'analysis_error': 'ValueError: something', 'attempt_revision': collect.ANALYSIS_REVISION - 1}]
        with tempfile.TemporaryDirectory() as folder:
            rows, calls = self.run_main(folder, old, lambda: {'map': 'Arabia'})
        self.assertEqual(len(calls), 1)
        self.assertEqual((rows[7]['analysis_status'], rows[7]['attempts'], rows[7]['attempt_revision']),
                         ('complete', 1, collect.ANALYSIS_REVISION))
        self.assertNotIn('analysis_error', rows[7])


if __name__ == '__main__':
    unittest.main()
