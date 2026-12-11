from pathlib import Path
from types import SimpleNamespace as O
from unittest import TestCase
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from raid_evidence import RaidTracker


def building(number, x, y):
    return O(object_id=109, instance_id=number, name='Town Center', position=O(x=x, y=y))


class RaidEvidenceTests(TestCase):
    def setUp(self):
        self.match = O(players=[O(number=1, objects=[building(101, 30, 30)]),
                                O(number=2, objects=[building(102, 90, 90)])])
        self.tracker = RaidTracker(self.match, 6540)

    def test_repeated_villager_targets_still_count_after_100_minutes(self):
        tracker = self.tracker
        tracker.observe(6200, 'BUILD', dict(player_id=2, building_id=621, x=85, y=100, object_ids=[301]))
        tracker.observe(6202, 'BUILD', dict(player_id=2, building_id=50, x=88, y=99, object_ids=[302, 303]))
        tracker.observe(6204, 'ORDER', dict(player_id=1, x=88, y=99, target_id=301))
        tracker.observe(6204.2, 'ORDER', dict(player_id=1, x=88, y=99, target_id=301))
        tracker.observe(6260, 'BUILD', dict(player_id=1, building_id=82, x=40, y=40, object_ids=[401]))
        tracker.observe(6300, 'ORDER', dict(player_id=2, x=40, y=40, target_id=201))
        tracker.observe(6320, 'ORDER', dict(player_id=2, x=30, y=30, target_id=101))
        tracker.observe(6501, 'ORDER', dict(player_id=1, x=88, y=99, target_id=302))
        tracker.observe(6505, 'ORDER', dict(player_id=1, x=86, y=98, target_id=303))
        tracker.observe(6550, 'ORDER', dict(player_id=1, x=88, y=99, target_id=301))
        self.assertEqual(tracker.result(2), [
            {'side': 'theirs', 'site': [85, 100], 'targets': 3, 'episodes': [
                {'first_seconds': 6204, 'last_seconds': 6204.2, 'targets': 1},
                {'first_seconds': 6501, 'last_seconds': 6505, 'targets': 2,
                 'other_side_pressure': {'first_seconds': 6300, 'last_seconds': 6320,
                                         'castles': 1, 'town_centers': 1}},
            ]},
        ])

    def test_site_ownership_and_prior_worker_evidence_are_required(self):
        tracker = self.tracker
        tracker.observe(200, 'ORDER', dict(player_id=1, x=90, y=89, target_id=299))
        tracker.observe(201, 'BUILD', dict(player_id=2, building_id=1665, x=87, y=87, object_ids=[299]))
        tracker.observe(400, 'BUILD', dict(player_id=2, building_id=50, x=88, y=89, object_ids=[10, 11, 12]))
        tracker.observe(402, 'ORDER', dict(player_id=2, x=90, y=89, target_id=10))
        tracker.observe(520, 'ORDER', dict(player_id=1, x=90, y=89, target_id=299))
        tracker.observe(521, 'ORDER', dict(player_id=1, x=30, y=30, target_id=11))
        tracker.observe(522, 'ORDER', dict(player_id=1, x=90, y=89, target_id=12))
        self.assertEqual(tracker.result(1), [])
