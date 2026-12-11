"""Recorded command destinations, not reconstructed unit positions."""
import io
from types import SimpleNamespace

from mapview import point


def recorded_actions(raw, match):
    """Yield game seconds and original action fields in recording order."""
    from mgz import fast
    from mgz.fast.header import parse

    handle = io.BytesIO(raw)
    parse(handle)
    fast.meta(handle)
    clock = 0
    offset = match.restored_at.total_seconds()
    while True:
        try:
            operation, value = fast.operation(handle)
        except EOFError:
            return
        if operation is fast.Operation.SYNC:
            clock += value[0]
        elif operation is fast.Operation.ACTION:
            action, payload = value
            yield clock / 1000 + offset, action.name, payload


def command_activity(raw, match, own, keep_ids=False, observe=None):
    """Command destinations, with optional original IDs and a consumer of raw actions."""
    # Read raw actions: mgz.model.Inputs can reuse another player's selection.
    sides = {p.number: 'mine' if p.number == own.number else 'theirs'
             for p in match.players if p.number == own.number or p not in (own.team or [])}
    kinds = {'MOVE', 'ORDER', 'PATROL', 'DE_ATTACK_MOVE', 'ATTACK_GROUND', 'AI_ORDER'}
    # The game's "last commanded units" (count 0xffff): set by these orders only (engine
    # genie-core commands/order.rs, World::last_commanded).
    sets_last = {'ORDER', 'WORK', 'MOVE', 'DE_RETREAT'}
    groups, events, last = {}, [], {}
    for seconds, kind, payload in recorded_actions(raw, match):
        if observe is not None:
            observe(seconds, kind, payload)
        pid = payload.get('player_id')
        if pid not in sides:
            continue
        ids = tuple(sorted({i for i in (payload.get('object_ids') or [])
                            if isinstance(i, int) and not isinstance(i, bool) and i > 0}))
        repeated = None
        if kind in sets_last:
            repeated = last.get(pid) if not ids else None
            if ids:
                last[pid] = ids
            elif 'object_ids' not in payload:
                last.pop(pid, None)     # a list mgz does not read (WORK, RETREAT): not known
        if kind not in kinds:
            continue
        pos = point(SimpleNamespace(x=payload.get('x'), y=payload.get('y')), match.map.dimension)
        if not pos:
            continue
        row = dict(pos, seconds=round(seconds, 2),
                   side=sides[pid], kind=kind, selected_count=len(ids) if ids else None)
        if ids:
            key = (pid, ids)
            row['group'] = groups.setdefault(key, len(groups) + 1)
        if keep_ids and (ids or repeated):
            row['ids'] = ids or repeated
        if keep_ids and kind == 'ORDER':
            target = payload.get('target_id')
            if isinstance(target, int) and 0 < target < 0xffffffff:
                row['target_id'] = target
        events.append(row)
    return events
