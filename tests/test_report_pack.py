"""REPO-05: report.json stores command_activity packed and gets back exactly the same rows."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

from report_pack import pack_report, pack_rows, unpack_report, unpack_rows  # noqa: E402

ROWS = [
    {'x': 57.229, 'y': 26.354, 'seconds': 2.94, 'side': 'mine', 'kind': 'MOVE', 'selected_count': 1, 'group': 1,
     'units': {'Scout Cavalry': 1}},
    {'x': 50.5, 'y': 31.0, 'seconds': 3.95, 'side': 'theirs', 'kind': 'GATHER', 'selected_count': None},
    {'x': 1.0, 'y': 2.0, 'seconds': 4.0, 'side': 'mine', 'kind': 'MOVE', 'selected_count': 3, 'units': {'Scout Cavalry': 1},
     'units_unknown': 2, 'label': 'extra key'},
]


def report(rows):
    return {'schema_version': 1, 'profile': {'id': 1}, 'matches': [
        {'id': 1, 'analysis': {'map_view': {'size': 120, 'command_activity': rows}}},
        {'id': 2, 'analysis': None},
        {'id': 3},
    ]}


class ReportPackTest(unittest.TestCase):
    def test_rows_round_trip_with_null_and_missing_keys(self):
        self.assertEqual(unpack_rows(json.loads(json.dumps(pack_rows(ROWS)))), ROWS)

    def test_repeated_values_are_stored_once(self):
        packed = pack_rows(ROWS)
        self.assertEqual(sum(1 for v in packed['table'] if v == {'Scout Cavalry': 1}), 1)

    def test_pack_report_leaves_the_input_alone(self):
        data = report([dict(r) for r in ROWS])
        packed = pack_report(data)
        self.assertIn('command_activity', data['matches'][0]['analysis']['map_view'])
        view = packed['matches'][0]['analysis']['map_view']
        self.assertNotIn('command_activity', view)
        self.assertEqual(view['size'], 120)
        self.assertEqual(unpack_report(json.loads(json.dumps(packed))), data)

    def test_collector_writes_packed_and_reads_rows(self):
        import collect
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'report.json'
            collect.write_json(path, report(ROWS))
            raw = json.loads(path.read_text(encoding='utf-8'))
            self.assertIn('command_activity_packed', raw['matches'][0]['analysis']['map_view'])
            self.assertEqual(collect.read_json(path, {}), report(ROWS))

    def test_unpacked_report_is_unchanged(self):
        data = report(ROWS)
        self.assertEqual(unpack_report(json.loads(json.dumps(data))), data)


if __name__ == '__main__':
    unittest.main()
