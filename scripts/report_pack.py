"""REPO-05: smaller report.json files.

`map_view.command_activity` (every recorded unit command with its map point) was about 3/4 of a profile's
report.json (251265: 31 of 42 MB), over the 32 MB the direct-collection server seeds from. Each row repeats
the same keys and the same few strings (side, kind, the selected-units dict), so on disk the list is stored
as `command_activity_packed`: one key list, one table of repeated values and one short array per row.
Nothing is dropped: unpack(pack(x)) == x, including null values and keys a row does not have.
The site unpacks it the same way (`SSAPOReportStore.unpack`, site/report-store.js).
"""
import json

FORMAT = 1
BASE_KEYS = ['x', 'y', 'seconds', 'side', 'kind', 'selected_count', 'group', 'units', 'units_unknown']
# values of these keys go into the shared table; a row holds the table index
TABLE_KEYS = frozenset({'side', 'kind', 'units'})


def pack_rows(rows):
    keys = list(BASE_KEYS)
    for row in rows:
        for key in row:
            if key not in keys:
                keys.append(key)
    table, index, out = [], {}, []
    for row in rows:
        mask, values = 0, []
        for bit, key in enumerate(keys):
            if key not in row:
                continue
            mask |= 1 << bit
            value = row[key]
            if key in TABLE_KEYS:
                token = json.dumps(value, sort_keys=True, ensure_ascii=False)
                if token not in index:
                    index[token] = len(table)
                    table.append(value)
                value = index[token]
            values.append(value)
        out.append([mask, *values])
    return {'format': FORMAT, 'keys': keys, 'table': table, 'rows': out}


def unpack_rows(packed):
    keys, table = packed['keys'], packed['table']
    rows = []
    for raw in packed['rows']:
        mask, values, row = raw[0], iter(raw[1:]), {}
        for bit, key in enumerate(keys):
            if mask & (1 << bit):
                value = next(values)
                row[key] = table[value] if key in TABLE_KEYS else value
        rows.append(row)
    return rows


def _map_views(report):
    for match in report.get('matches') or []:
        view = ((match or {}).get('analysis') or {}).get('map_view') if isinstance(match, dict) else None
        if isinstance(view, dict):
            yield match, view


def pack_report(report):
    """A copy of the report ready to write; the given report is left as it is."""
    if not isinstance(report, dict) or not any(isinstance(v.get('command_activity'), list) for _, v in _map_views(report)):
        return report
    out = dict(report)
    matches = []
    for match in report.get('matches') or []:
        view = ((match or {}).get('analysis') or {}).get('map_view') if isinstance(match, dict) else None
        if isinstance(view, dict) and isinstance(view.get('command_activity'), list):
            view = dict(view)
            view['command_activity_packed'] = pack_rows(view.pop('command_activity'))
            match = {**match, 'analysis': {**match['analysis'], 'map_view': view}}
        matches.append(match)
    out['matches'] = matches
    return out


def unpack_report(report):
    """Turns packed rows back into `command_activity` in place; returns the report."""
    if isinstance(report, dict):
        for _, view in _map_views(report):
            packed = view.get('command_activity_packed')
            if isinstance(packed, dict) and packed.get('format') == FORMAT:
                view['command_activity'] = unpack_rows(packed)
                del view['command_activity_packed']
    return report
