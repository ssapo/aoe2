from pathlib import Path
from unittest import TestCase
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from castle_pressure import castle_pressure


def order(seconds, target_id, x=56, kind='ORDER'):
    return dict(kind=kind, seconds=seconds, target_id=target_id, x=x, y=49, side='mine')


class CastlePressureTests(TestCase):
    def setUp(self):
        self.defender = {'full_timeline': [
            dict(kind='BUILD', label='Castle', seconds=1200, x=56, y=49),
            dict(kind='BUILD', label='Castle', seconds=1250, x=57, y=49),
        ]}

    def get_windows(self, orders):
        return castle_pressure({'size': 120, 'command_activity': orders}, {}, self.defender)

    def test_only_the_same_enemy_castle_keeps_the_attack_window(self):
        rows = [order(1100, 10), order(1500, 10), order(1590, 10), order(1690, 10), order(1760, 10),
                order(1810, 30, x=57), order(1850, 10, kind='MOVE'), order(2200, 10)]
        self.assertEqual(self.get_windows(rows), [
            dict(side='mine', first_seconds=1500, last_seconds=1760, central=True),
        ])

    def test_different_ids_have_separate_windows_even_at_the_same_site(self):
        rows = [order(1500, 10), order(1600, 10), order(1700, 20), order(1800, 20)]
        self.assertEqual(self.get_windows(rows), [])
