"""Find corroborated battle events in the original recording's commands."""

from math import hypot
import re

SWITCH_SECONDS = 60
SIEGE_SECONDS = 60
LATE_BATTLE_SECONDS = 300
GG = re.compile(r'(?:gg(?:\s*wp)?|good game)[.!?]*', re.IGNORECASE)


def replay_end(match, own):
    last = next((action for action in reversed(match.actions)
                 if action.type.name == 'RESIGN' and action.player), None)
    if last is None:
        return None
    end = (last.timestamp + match.restored_at).total_seconds()
    result = {'side': 'mine' if last.player.number == own.number else 'theirs',
              'resign_seconds': round(end, 2)}
    gg = next((chat.timestamp.total_seconds() for chat in getattr(match, 'chat', ())
               if chat.player and chat.player.number == last.player.number and GG.fullmatch(chat.message.strip())
               and end - 120 <= chat.timestamp.total_seconds() <= end), None)
    if gg is not None:
        result['gg_seconds'] = round(gg, 2)
    return result


def home_pressure(view, mine, theirs, end):
    """Track direct orders on units recently selected by the other player near a starting base."""
    homes = {row['side']: (row['x'], row['y']) for row in view['initial_buildings'] if row['label'] == 'Town Center'}
    for side, metrics in (('mine', mine), ('theirs', theirs)):
        if side not in homes:
            first = next((row for row in metrics.get('full_timeline', []) if row.get('kind') == 'BUILD'
                          and row.get('label') == 'Town Center' and 'x' in row and 'y' in row), None)
            if first:
                homes[side] = first['x'], first['y']
    if len(homes) != 2:
        return None
    seen = {}
    windows = {'mine': [], 'theirs': []}
    for row in view['command_activity']:
        t, side = row['seconds'], row['side']
        if not end - 210 <= t <= end or row['kind'] not in {'MOVE', 'ORDER'}:
            continue
        target = row.get('target_id')
        owner = seen.get(target)
        if owner and owner[0] != side and t - owner[1] <= 65 and row.get('ids'):
            x, y = row['x'], row['y']
            their_x, their_y = homes[owner[0]]
            home_x, home_y = homes[side]
            there = hypot(x - their_x, y - their_y)
            here = hypot(x - home_x, y - home_y)
            if there <= 20 and there + 12 < here:
                side_windows = windows[side]
                if not side_windows or t - side_windows[-1]['last'] > 25:
                    side_windows.append({'side': side, 'first': t, 'last': t, 'units': set()})
                side_windows[-1]['last'] = t
                side_windows[-1]['units'].add(target)
        if row['kind'] == 'MOVE' and row.get('selected_count'):
            for unit in row.get('ids', ()):
                seen[unit] = side, t
    options = [row for side in windows.values() for row in side
               if len(row['units']) >= 3 and end - row['last'] <= 60]
    best = max(options, key=lambda row: (len(row['units']), row['last']), default=None)
    return dict(side=best['side'], first_seconds=best['first'], last_seconds=best['last'],
                count=len(best['units'])) if best else None


def conversion_groups(orders):
    seen = {}
    aimed = {}
    groups = {'mine': [], 'theirs': []}
    for row in orders:
        if row['kind'] not in {'MOVE', 'ORDER'} or not row.get('selected_count'):
            continue  # Only explicit, player-owned selections can establish control.
        side, time = row['side'], row['seconds']
        target = row.get('target_id')
        target_owner = seen.get(target)
        for unit in row.get('ids', ()):
            if unit == 0xffffffff:
                continue
            previous = seen.get(unit)
            prior_aim = aimed.get((side, unit))
            if (previous and target_owner and previous[0] == target_owner[0] != side
                    and time - previous[1] <= SWITCH_SECONDS
                    and time - target_owner[1] <= SWITCH_SECONDS
                    and prior_aim is not None and time - prior_aim <= SWITCH_SECONDS):
                found = groups[side]
                if not found or time - found[-1]['first'] > SWITCH_SECONDS:
                    found.append({'first': time, 'last': time, 'ids': set(), 'first_count': 0,
                                  'x': row['x'], 'y': row['y']})
                group = found[-1]
                if unit not in group['ids']:
                    group['ids'].add(unit)
                    group['last'] = time
                    if time == group['first']:
                        group['first_count'] += 1
            seen[unit] = (side, time)
        if target is not None:
            aimed[side, target] = time
    return [dict(side=side, first_seconds=group['first'], last_seconds=group['last'],
                 count=len(group['ids']), first_count=group['first_count'], x=group['x'], y=group['y'])
            for side, found in groups.items() for group in found if len(group['ids']) >= 2]


def siege_withdrawal(orders, match, own, ending):
    if ending is None:
        return None
    players = {'mine' if player.number == own.number else 'theirs': player for player in match.players}
    side = ending['side']
    defender = players['theirs' if side == 'mine' else 'mine']
    castles = {obj.instance_id for obj in defender.objects if obj.object_id == 82}
    if not castles:
        return None

    end = ending['resign_seconds']
    cutoff = ending.get('gg_seconds', end)
    castle_orders = {}
    for row in orders:
        time = row['seconds']
        if (row['side'] == side and row.get('target_id') in castles and row.get('selected_count')
                and cutoff - SIEGE_SECONDS <= time < cutoff):
            for unit in row.get('ids', ()):
                castle_orders[unit] = time

    deleted = {}
    for action in match.actions:
        if action.type.name != 'DELETE' or not action.player or action.player.number != players[side].number:
            continue
        time = (action.timestamp + match.restored_at).total_seconds()
        for unit in action.payload.get('object_ids', []):
            if unit in castle_orders and castle_orders[unit] <= time < cutoff:
                deleted[unit] = time
    if len(deleted) < 2:
        return None
    return dict(side=side, count=len(deleted), delete_seconds=round(max(deleted.values()), 2),
                resign_seconds=round(end, 2))


def forward_workshop(view, attacker, defender_side, conversion):
    homes = {row['side']: (row['x'], row['y']) for row in view['initial_buildings']
             if row['label'] == 'Town Center'}
    attack_side = 'theirs' if defender_side == 'mine' else 'mine'
    if defender_side not in homes or attack_side not in homes:
        return None
    at = conversion['first_seconds']
    candidates = []
    for row in attacker.get('full_timeline', []):
        if (row['kind'] != 'BUILD' or row['label'] != 'Siege Workshop' or 'x' not in row or 'y' not in row
                or not 0 < at - row['seconds'] <= 360):
            continue
        x, y = row['x'], row['y']
        defense_x, defense_y = homes[defender_side]
        attack_x, attack_y = homes[attack_side]
        distance = hypot(x - conversion['x'], y - conversion['y'])
        if (distance <= view['size'] / 4 and hypot(x - defense_x, y - defense_y)
                < hypot(x - attack_x, y - attack_y)):
            candidates.append((distance, row['seconds']))
    return min(candidates)[1] if candidates else None


def battle_evidence(view, match, own, mine, theirs, ending):
    if view is None or len(match.players) != 2:
        return None
    orders = view['command_activity']
    withdrawal = siege_withdrawal(orders, match, own, ending)
    end = (match.duration + match.restored_at).total_seconds()
    pressure_end = ending.get('gg_seconds', ending['resign_seconds']) if ending else end
    pressure = home_pressure(view, mine, theirs, pressure_end)
    groups = [group for group in conversion_groups(orders)
              if pressure_end - LATE_BATTLE_SECONDS <= group['last_seconds'] <= pressure_end]
    # Prefer numbers of distinct IDs, then the latest observed change.
    conversion = max(groups, key=lambda group: (group['count'], group['last_seconds']), default=None)
    if conversion:
        other = theirs if conversion['side'] == 'mine' else mine
        workshop = forward_workshop(view, other, conversion['side'], conversion)
        conversion = {key: value for key, value in conversion.items() if key not in {'x', 'y'}}
        if workshop is not None:
            conversion['workshop_seconds'] = workshop
    result = {'conversion': conversion, 'withdrawal': withdrawal}
    if pressure:
        result['home_pressure'] = pressure
    return result if conversion or withdrawal or pressure else None
