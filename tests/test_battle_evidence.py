from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace as O
from unittest import TestCase
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from battle_evidence import battle_evidence, home_pressure, replay_end


def order(second, side, ids, target=None, explicit=True):
    return dict(kind='MOVE' if target is None else 'ORDER', seconds=second, side=side,
                selected_count=len(ids) if explicit else None, ids=ids, target_id=target,
                x=40, y=42)


def action(second, player, kind, *ids):
    return O(timestamp=timedelta(seconds=second), player=player,
             type=O(name=kind), payload={'object_ids': ids})


class BattleEvidenceTests(TestCase):
    def setUp(self):
        self.own = O(number=2, objects=[O(object_id=82, instance_id=100)])
        self.other = O(number=1, objects=[])
        self.match = O(players=[self.own, self.other], restored_at=timedelta(0), duration=timedelta(seconds=303),
                       actions=[action(292, self.other, 'DELETE', 31, 32, 42),
                                action(303, self.other, 'RESIGN')])
        self.orders = [
            order(191, 'theirs', [11, 12, 13, 21]),
            order(201, 'mine', [51], 11),
            order(203, 'mine', [52], 12),
            order(205, 'mine', [53], 13),
            order(220, 'mine', [11, 12], 21, explicit=False),
            order(232, 'mine', [11, 12], 21),
            order(233, 'mine', [11, 12], 21),
            order(239, 'theirs', [13, 21]),
            order(250, 'mine', [53], 13),
            order(284, 'mine', [11, 13], 21),
            order(287, 'theirs', [31, 32], 100),
            order(289, 'theirs', [42], 105),
        ]
        self.view = dict(size=144, command_activity=self.orders, initial_buildings=[
            dict(label='Town Center', side='mine', x=45, y=23),
            dict(label='Town Center', side='theirs', x=98, y=121),
        ])
        self.workshop = dict(full_timeline=[dict(kind='BUILD', label='Siege Workshop', seconds=170, x=20, y=61)])

    def test_corroborated_switch_and_explicit_deletions_before_resignation(self):
        result = battle_evidence(self.view, self.match, self.own, {}, self.workshop, replay_end(self.match, self.own))
        self.assertEqual(result, {
            'conversion': dict(side='mine', first_seconds=232, last_seconds=284,
                               first_count=2, count=3, workshop_seconds=170),
            'withdrawal': dict(side='theirs', count=2, delete_seconds=292, resign_seconds=303),
        })

    def test_guards_against_stale_targets_and_unrelated_deletions(self):
        self.view['command_activity'] = [row for row in self.orders if row['seconds'] in {191, 201, 203, 205}]
        self.view['command_activity'].append(order(270, 'mine', [11, 12, 13], 21))
        self.view['command_activity'].append(order(287, 'theirs', [31, 32], 100, explicit=False))
        self.assertIsNone(battle_evidence(self.view, self.match, self.own, {}, self.workshop, replay_end(self.match, self.own)))

    def test_earlier_switch_does_not_replace_the_endgame_verdict(self):
        self.match.duration = timedelta(seconds=700)
        self.match.actions = []
        self.assertIsNone(battle_evidence(self.view, self.match, self.own, {}, self.workshop, None))

    def test_only_resigning_players_late_gg_is_used(self):
        def chat(second, player, message):
            return O(timestamp=timedelta(seconds=second), player=player, message=message)
        self.match.chat = [chat(10, self.other, 'gg'), chat(275, self.own, 'gg'),
                           chat(278, self.other, 'not a gg'), chat(290, self.other, 'GG WP!')]
        self.assertEqual(replay_end(self.match, self.own),
                         {'side': 'theirs', 'resign_seconds': 303, 'gg_seconds': 290})

    def test_home_pressure_requires_direct_targets_that_were_moved_by_the_defender(self):
        self.view['command_activity'] = [order(260, 'theirs', [11, 12, 13])]
        for time, unit in zip((270, 274, 279), (11, 12, 13)):
            self.view['command_activity'].append({**order(time, 'mine', [51], unit), 'x':98, 'y':120})
        self.assertEqual(home_pressure(self.view, {}, {}, 303),
                         dict(side='mine', first_seconds=270, last_seconds=279, count=3))
        self.assertIsNone(home_pressure(self.view, {}, {}, 278))
