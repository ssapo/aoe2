"""Find repeated orders targeting known villagers in the same area of a 1v1 replay."""

from collections import defaultdict
from math import hypot, isfinite

from unit_kinds import VILLAGER_TASKS


TOWN_CENTER = 'Town Center'
FOUNDATIONS = {82: 'Castle', 109: TOWN_CENTER, 621: TOWN_CENTER}
# Standard economic buildings. Donjons are excluded because Serjeants can build them.
WORKER_BUILDINGS = {50, 68, 70, 84, 109, 562, 584, 621}
SITE_RADIUS = 21
HOME_DISTANCE_MARGIN = 8
ORDER_GAP = 45
MIN_SPAN = 90
MIN_DISTINCT_VILLAGERS = 3
FRONT_ORDER_GAP = 120
FRONT_LOOKBACK = 300


def nearby_site(sites, x, y):
    return min(((hypot(x - sx, y - sy), sx, sy) for sx, sy in sites),
               default=(float('inf'), None, None))


def groups_at_gap(events, gap):
    groups = []
    for event in events:
        if not groups or event[0] - groups[-1][-1][0] > gap:
            groups.append([])
        groups[-1].append(event)
    return groups


def structure_windows(orders):
    return [window for window in groups_at_gap(orders, FRONT_ORDER_GAP)
            if len({order[1] for order in window}) >= 2]


def preceding_pressure(windows, first, last):
    for window in reversed(windows):
        if window[0][0] > last or first - window[-1][0] > FRONT_LOOKBACK:
            continue
        seen = {target: label for at, target, label in window if at <= last}
        if len(seen) < 2:
            continue
        end = next(at for at, _, _ in reversed(window) if at <= last)
        return {
            'first_seconds': round(window[0][0], 2),
            'last_seconds': round(end, 2),
            'town_centers': sum(label == TOWN_CENTER for label in seen.values()),
            'castles': sum(label == 'Castle' for label in seen.values()),
        }
    return None


class RaidTracker:
    def __init__(self, match, cutoff):
        self.cutoff = cutoff
        self.workers = {}
        self.structures = {}
        self.centers = {p.number: set() for p in match.players}
        self.hits = defaultdict(list)
        self.fronts = defaultdict(list)
        for player in match.players:
            for obj in player.objects:
                if obj.name in VILLAGER_TASKS:
                    self.workers[obj.instance_id] = player.number
                if obj.object_id in (82, 109) and obj.position:
                    self.record_building(player.number, obj.object_id, (obj.position.x, obj.position.y))

    def record_building(self, side, building_id, spot):
        label = FOUNDATIONS.get(building_id)
        if label is None:
            self.structures.pop(spot, None)
            self.centers[side].discard(spot)
            return
        self.structures[spot] = (side, label)
        if label == TOWN_CENTER:
            other = next(n for n in self.centers if n != side)
            self.centers[other].discard(spot)
            self.centers[side].add(spot)
        else:
            self.centers[side].discard(spot)

    def observe(self, seconds, kind, data):
        side = data.get('player_id')
        if side not in self.centers or seconds > self.cutoff:
            return
        if kind not in {'BUILD', 'MOVE', 'ORDER', 'DELETE'}:
            return
        ids = data.get('object_ids') or ()
        if kind == 'DELETE':
            for unit in ids:
                self.workers.pop(unit, None)
            return
        if kind == 'BUILD' and data.get('building_id') in WORKER_BUILDINGS:
            for unit in ids:
                if 0 < unit < 0xffffffff:
                    self.workers[unit] = side
        if kind in {'MOVE', 'ORDER'}:
            for unit in ids:
                if unit in self.workers:
                    self.workers[unit] = side
        if kind == 'MOVE':
            return

        x, y = data.get('x'), data.get('y')
        if not all(isinstance(v, (int, float)) and isfinite(v) and v >= 0 for v in (x, y)):
            return
        if kind == 'BUILD':
            self.record_building(side, data.get('building_id'), (x, y))
            return
        target = data.get('target_id')
        if not isinstance(target, int) or not 0 < target < 0xffffffff:
            return
        building = self.structures.get((x, y))
        if building and building[0] != side:
            self.fronts[side, building[0]].append((seconds, target, building[1]))
        defender = self.workers.get(target)
        if defender is None or defender == side:
            return
        distance, cx, cy = nearby_site(self.centers[defender], x, y)
        own_distance, _, _ = nearby_site(self.centers[side], x, y)
        if (isfinite(own_distance) and distance <= SITE_RADIUS
                and distance + HOME_DISTANCE_MARGIN < own_distance):
            self.hits[side, defender, cx, cy].append((seconds, target))

    def result(self, own_number):
        fronts = {sides: structure_windows(orders) for sides, orders in self.fronts.items()}
        raids = []
        for (attacker, defender, x, y), hits in self.hits.items():
            if hits[-1][0] - hits[0][0] < MIN_SPAN:
                continue
            groups = groups_at_gap(hits, ORDER_GAP)
            distinct = {target for _, target in hits}
            if len(groups) < 2 or len(distinct) < MIN_DISTINCT_VILLAGERS:
                continue
            episodes = []
            for group in groups:
                first, last = group[0][0], group[-1][0]
                entry = {'first_seconds': round(first, 2), 'last_seconds': round(last, 2),
                         'targets': len({target for _, target in group})}
                pressure = preceding_pressure(fronts.get((defender, attacker), ()), first, last)
                if pressure:
                    entry['other_side_pressure'] = pressure
                episodes.append(entry)
            raids.append({'side': 'mine' if attacker == own_number else 'theirs',
                          'site': [x, y], 'targets': len(distinct), 'episodes': episodes})
        return sorted(raids, key=lambda row: (-row['targets'], row['episodes'][0]['first_seconds']))
