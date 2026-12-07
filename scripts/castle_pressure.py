"""Repeated orders on the same enemy Castle, located by its recorded build target."""
from collections import defaultdict
from math import hypot


def castle_pressure(view, mine, theirs):
    if not view:
        return []
    castles = {'mine': {}, 'theirs': {}}
    for side, metrics in (('mine', mine), ('theirs', theirs)):
        for row in metrics.get('full_timeline', []):
            if row['kind'] == 'BUILD' and row['label'] == 'Castle' and 'x' in row and 'y' in row:
                castles[side].setdefault((row['x'], row['y']), row['seconds'])
    for row in view.get('initial_buildings', []):
        if row['label'] == 'Castle' and row['side'] in castles:
            castles[row['side']][row['x'], row['y']] = 0

    groups = defaultdict(list)
    for row in view.get('command_activity', []):
        if row['kind'] != 'ORDER' or 'target_id' not in row:
            continue
        side, point = row['side'], (row['x'], row['y'])
        other = 'theirs' if side == 'mine' else 'mine'
        built = castles[other].get(point)
        if built is not None and row['seconds'] > built:
            groups[side, row['target_id'], point].append(row['seconds'])

    windows = []
    center = view['size'] / 2
    for (side, _, (x, y)), times in groups.items():
        # Split revisits after a long lull. Exact repeats in the same game second
        # count as one order when deciding whether a window has enough evidence.
        times.sort()
        first = 0
        for end in range(1, len(times) + 1):
            if end < len(times) and times[end] - times[end - 1] <= 180:
                continue
            if times[end - 1] - times[first] >= 240 and len({int(t) for t in times[first:end]}) >= 4:
                windows.append({
                    'side': side, 'first_seconds': times[first], 'last_seconds': times[end - 1],
                    'central': hypot(x - center, y - center) <= view['size'] / 5,
                })
            first = end
    return sorted(windows, key=lambda window: window['first_seconds'])
