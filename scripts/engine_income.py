"""Cumulative income per resource from the re-simulation engine.

The engine (librematch/genie plus the research patch of branch research/genie-188329 in the private repo ssapo/aoe2-data,
built there and published as the Release named in engine/engine.lock)
replays the recording with the game's data and prints every player's stockpile after
each update and, at each of the recording's checkpoints, the checkpoint words it
computes beside the recorded ones. Income here is the sum of the stockpile's
increases per resource between updates (about 13-28 ms apart): what was dropped
off, plus refunds and market or tribute gains; a gain and a spending inside one
update net out.

The curves are kept only up to the last checkpoint at which the engine's stockpile
word still equals the recording's for both players ("verified"); past it the
simulation has left the real game. Without the engine or its data (environment
AOE2_ENGINE_BIN, AOE2_ENGINE_SWITCHES, AOE2_ENGINE_DATA) nothing is produced.

By source: an engine built from a patch that has GENIE_TRACE_GAIN also prints, about
every 10 seconds, each player's cumulative gathered amounts by what they were gathered
from (food: sheep and other herdables, boar, deer, berries, farm, fish, other; gold:
mine, other). Those are what gatherers dropped off (plus generated trickles as "other");
refunds, market and tribute are not in them, so their food sum can be below the income
curve's. They are cut at the same verified time. An older engine prints no such lines
and the by-source part is then absent.

By animal: with GENIE_TRACE_GAIN_ANIMALS the engine adds, after those lines, one GAINA
line with every sheep, boar or deer food was taken from: its id, class and how much of
it each player's gatherers have dropped off so far. The last such line at or before the
verified time gives the animals each player has eaten; the marks at which an animal's
amount first rose and last rose give when (10 second steps). A newer engine also prints
each animal's full food (`full`: its master's first storage amount, what it had when it
became a resource); it is stored as `full` when the animal is no longer being eaten at
that line (nobody took food from it since the line before) and the other player took
nothing from it, so `full - eaten` is what was left to rot. An engine without GAINA lines
leaves the animals part absent; one without `full` leaves the field out.
"""
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

STEP = 10                 # seconds between stored points
MIN_VERIFIED = 300        # a shorter verified span is not shown
TIMEOUT = 600
UPDATES = '200000'        # about 44 game minutes: a whole 41:51 game took about 5 minutes on the development PC
ORDER = (0, 1, 3, 2)      # engine: food, wood, stone, gold -> stored: food, wood, gold, stone
FOOD_SOURCES = ('sheep', 'boar', 'deer', 'berries', 'farm', 'fish', 'other')
GOLD_SOURCES = ('mine', 'other')
ANIMAL_KINDS = {58: 'sheep', 10: 'boar', 9: 'deer'}   # the engine's class of the animal; anything else is 'other'
SOURCE_NAMES = ['sheep', 'boar', 'deer', 'berries', 'farm', 'fish', 'food_other', 'gold_mine', 'gold_other']
_CP = re.compile(r'CPWORDS syncs=\d+ world_ms=(\d+) player=(\d+) rec=\[(.*?)\] eng=\[(.*?)\]')


def parse_output(lines):
    """({player: [(ms, [food, wood, stone, gold])]}, {player: verified_ms}) from the engine's stderr."""
    stock, checks = {}, {}
    for line in lines:
        if line.startswith('RES '):
            try:
                row = json.loads(line[4:])
                stock.setdefault(int(row['player']), []).append((int(row['ms']), [float(v) for v in row['res'][:4]]))
            except (ValueError, KeyError, TypeError):
                continue
        elif line.startswith('CPWORDS'):
            m = _CP.match(line)
            if m:
                rec, eng = m.group(3).split(','), m.group(4).split(',')
                same = len(rec) > 1 and len(eng) > 1 and rec[1].strip() == eng[1].strip()
                checks.setdefault(int(m.group(2)), []).append((int(m.group(1)), same))
    verified = {}
    for player, rows in checks.items():
        last = 0
        for ms, same in rows:
            if not same:
                break
            last = ms
        verified[player] = last
    return stock, verified


def parse_gains(lines):
    """{player: [(ms, [sheep, boar, deer, berries, farm, fish, food other, gold mine, gold other])]} from GAIN lines."""
    gains = {}
    for line in lines:
        if not line.startswith('GAIN '):
            continue
        try:
            row = json.loads(line[5:])
            food, gold = row['food'], row['gold']
            values = [float(food[k]) for k in FOOD_SOURCES] + [float(gold[k]) for k in GOLD_SOURCES]
            gains.setdefault(int(row['p']), []).append((int(row['ms']), values))
        except (ValueError, KeyError, TypeError):
            continue
    return gains


def _marks(rows, until_ms):
    """{seconds: rounded values} at the STEP marks up to until_ms (a line is printed just after its mark)."""
    out = {}
    for ms, values in rows:
        if ms > until_ms:
            break
        out[ms // (STEP * 1000) * STEP] = [round(v) for v in values]
    return out


def by_source(lines, own_number, opponent_number, until_ms, offset=0.0):
    """The stored by-source part, or None when the engine printed no usable GAIN lines."""
    gains = parse_gains(lines)
    mine = _marks(gains.get(own_number, []), until_ms)
    theirs = _marks(gains.get(opponent_number, []), until_ms)
    points = [[round(t + offset, 1)] + mine[t] + theirs[t] for t in sorted(mine) if t in theirs]
    if not points:
        return None
    return {
        'columns': ['seconds'] + ['own_' + n for n in SOURCE_NAMES] + ['opponent_' + n for n in SOURCE_NAMES],
        'points': points,
    }


def parse_animals(lines):
    """[(ms, {id: (class, [dropped off per player number], gathered, full or None)})] from GAINA lines, in order."""
    out = []
    for line in lines:
        if not line.startswith('GAINA '):
            continue
        try:
            row = json.loads(line[6:])
            found = {}
            for animal in row['animals']:
                full = animal.get('full')
                found[int(animal['id'])] = (int(animal['class']), [float(v) for v in animal.get('given') or []],
                                            float(animal.get('gathered') or 0.0),
                                            float(full) if isinstance(full, (int, float)) and full > 0 else None)
            out.append((int(row['ms']), found))
        except (ValueError, KeyError, TypeError):
            continue
    return out


def animals(lines, own_number, opponent_number, until_ms, offset=0.0):
    """The stored per-animal part, or None when the engine printed no usable GAINA line by until_ms."""
    rows = [(ms, found) for ms, found in parse_animals(lines) if ms <= until_ms]
    if not rows:
        return None

    def amount(found, key, number):
        given = found[key][1] if key in found else []
        return given[number] if 0 <= number < len(given) else 0.0

    last = rows[-1][1]
    before_last = rows[-2][1] if len(rows) > 1 else {}

    def full_of(key, other):
        """The animal's full food when it is finished at the last line (taken from no more since the line
        before, all of it dropped off) and the other player took nothing from it; else None."""
        _, _, gathered, full = last[key]
        if full is None or key not in before_last or abs(before_last[key][2] - gathered) > 0.005:
            return None
        if amount(last, key, other) >= 0.05 or full + 0.05 < gathered or sum(last[key][1]) + 0.05 < gathered:
            return None                            # shared, odd, or some of it still carried
        return round(full, 1)

    def side(number, other):
        out = []
        for key, (kind, *_rest) in last.items():
            eaten = round(amount(rows[-1][1], key, number), 1)
            if eaten < 0.5:
                continue
            first = last_mark = None
            before = 0.0
            for ms, found in rows:
                now = amount(found, key, number)
                if now > before + 0.005:
                    mark = round(ms // (STEP * 1000) * STEP + offset, 1)
                    first = mark if first is None else first
                    last_mark = mark
                    before = now
            row = {'id': key, 'kind': ANIMAL_KINDS.get(kind, 'other'), 'eaten': eaten,
                   'first_seconds': first, 'last_seconds': last_mark}
            full = full_of(key, other)
            if full is not None:
                row['full'] = full
            out.append(row)
        return sorted(out, key=lambda a: (a['first_seconds'], a['id']))

    own, opponent = side(own_number, opponent_number), side(opponent_number, own_number)
    if not own and not opponent:
        return None
    return {'until_seconds': round(rows[-1][0] // (STEP * 1000) * STEP + offset, 1), 'own': own, 'opponent': opponent}


def _cumulative(rows, until_ms):
    """[(seconds, [food, wood, gold, stone])] every STEP seconds up to until_ms."""
    out, total, prev, mark = [], [0.0] * 4, None, 0
    for ms, res in rows:
        if ms > until_ms:
            break
        if prev is not None:
            for i in range(4):
                if res[i] > prev[i]:
                    total[i] += res[i] - prev[i]
        prev = res
        while ms >= mark * 1000:
            out.append((mark, [round(total[i]) for i in ORDER]))
            mark += STEP
    return out, [round(total[i]) for i in ORDER]


def income(lines, own_number, opponent_number, offset=0.0):
    """The stored income curve of a 1v1, or None when too little is verified."""
    stock, verified = parse_output(lines)
    if own_number not in stock or opponent_number not in stock:
        return None
    until = min(verified.get(own_number, 0), verified.get(opponent_number, 0))
    if until < MIN_VERIFIED * 1000:
        return None
    mine, mine_total = _cumulative(stock[own_number], until)
    theirs, theirs_total = _cumulative(stock[opponent_number], until)
    points = [[round(t + offset, 1)] + a + b for (t, a), (_, b) in zip(mine, theirs)]
    if len(points) < 2:
        return None
    result = {
        'source': 'engine_resimulation',
        'columns': ['seconds', 'own_food', 'own_wood', 'own_gold', 'own_stone',
                    'opponent_food', 'opponent_wood', 'opponent_gold', 'opponent_stone'],
        'points': points,
        'verified_until_seconds': round(until / 1000 + offset, 1),
        'own_total': mine_total, 'opponent_total': theirs_total,
    }
    sources = by_source(lines, own_number, opponent_number, until, offset)
    if sources:
        result['by_source'] = sources
    eaten = animals(lines, own_number, opponent_number, until, offset)
    if eaten:
        result['animals'] = eaten
    version = engine_version()
    if version:
        result['engine_version'] = version
    return result


def engine_version(env=None):
    """Which engine made the result: the Release (tag and name), the research branch commit and the patch's
    sha256 (short), from the collection workflow's environment (scripts/engine_release.py); None outside it."""
    env = os.environ if env is None else env
    commit = env.get('ENGINE_RESEARCH_COMMIT', '').strip()[:7]
    patch = env.get('ENGINE_PATCH_SHA', '').strip()[:12]
    release, name = env.get('ENGINE_RELEASE', '').strip(), env.get('ENGINE_NAME', '').strip()
    version = {k: v for k, v in (('release', release), ('name', name), ('research_commit', commit), ('patch_sha256', patch)) if v}
    return version or None


def _switches(path):
    env = {}
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            env[key] = value
    return env


def engine_ready():
    """Whether this run has the engine, its switches and its game data (the workflow's engine step succeeded)."""
    paths = [os.environ.get(k) for k in ('AOE2_ENGINE_BIN', 'AOE2_ENGINE_SWITCHES', 'AOE2_ENGINE_DATA')]
    return all(p and Path(p).is_file() for p in paths)


def run_engine(recording):
    """The engine's stderr lines for the recording's bytes (.aoe2record), or None."""
    if not engine_ready():
        return None
    binary, data = os.environ['AOE2_ENGINE_BIN'], os.environ['AOE2_ENGINE_DATA']
    switches = os.environ['AOE2_ENGINE_SWITCHES']  # shipped in the engine Release next to the program
    from unit_kinds import dump_env
    env = dict(os.environ, **_switches(switches), GENIE_TRACE_RES='1', GENIE_TRACE_GAIN='1', GENIE_TRACE_GAIN_ANIMALS='1',
               GENIE_PRINT_CHECKPOINTS='1', **dump_env())
    with tempfile.TemporaryDirectory() as folder:
        rec, err = Path(folder) / 'replay.aoe2record', Path(folder) / 'engine.err'
        rec.write_bytes(recording)
        try:
            with err.open('wb') as sink:
                subprocess.run([binary, str(rec), data, UPDATES], env=env, stdout=subprocess.DEVNULL,
                               stderr=sink, timeout=TIMEOUT, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return None
        return err.read_text(encoding='utf-8', errors='replace').splitlines()


ENGINE_BUILD = 188329
# The shape of the engine's trace lines this module reads. An engine Release carries its own number
# (manifest.json output_format); when they differ the run goes on without the engine (scripts/engine_release.py).
ENGINE_OUTPUT_FORMAT = 1


def engine_eligible(match, own):
    """Whether the engine runs on this match: a 1v1, not restored, of the engine's game build."""
    opponents = [p for p in match.players if p.number != own.number]
    if len(opponents) != 1 or match.restored_at.total_seconds() > 0:
        return False
    return getattr(match, 'build_version', None) in (None, ENGINE_BUILD)  # the engine and its data mirror one build


def engine_lines(recording, match, own):
    """The engine's output for a 1v1 recording of the engine's build, or None."""
    if not engine_eligible(match, own):
        return None
    return run_engine(recording) or None


def engine_income(recording, match, own, lines=None):
    """`analysis.engine_income` of `own` and its 1v1 opponent, or None. `lines`: the output of
    engine_lines when the caller already has it."""
    lines = lines if lines is not None else engine_lines(recording, match, own)
    if not lines:
        return None
    opponent = next(p for p in match.players if p.number != own.number)
    return income(lines, own.number, opponent.number)
