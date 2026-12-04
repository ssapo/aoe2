"""Check a downloaded engine Release and print the workflow environment for it.

The engine (genie + the research patch) is built and published by the private repo ssapo/aoe2-data as a
Release: `census` (the program), `switches.env` (its environment) and `manifest.json`. This repo only names
one Release in engine/engine.lock, downloads it and runs it. Usage, in a workflow step:

    python scripts/engine_release.py <release folder> <tag from engine.lock> <game data file> >> "$GITHUB_ENV"

Exit 1 with one `::warning::` line when the Release cannot be used; the run then goes on without the engine.
"""
import hashlib
import json
from pathlib import Path
import sys

from engine_income import ENGINE_BUILD, ENGINE_OUTPUT_FORMAT


def check(folder, tag, data):
    """(environment lines, None) for a usable Release, or (None, the reason it cannot be used)."""
    folder = Path(folder)
    census, switches, manifest_path = folder / 'census', folder / 'switches.env', folder / 'manifest.json'
    for path in (census, switches, manifest_path, Path(data)):
        if not path.is_file():
            return None, f'{path.name} is missing'
    try:
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    except ValueError:
        return None, 'manifest.json is not JSON'
    if manifest.get('tag') != tag:
        return None, f'the Release is {manifest.get("tag")}, engine.lock names {tag}'
    if manifest.get('output_format') != ENGINE_OUTPUT_FORMAT:
        return None, (f'engine output format {manifest.get("output_format")}, this site reads {ENGINE_OUTPUT_FORMAT} '
                      '(scripts/engine_income.py ENGINE_OUTPUT_FORMAT)')
    if manifest.get('game_build') != ENGINE_BUILD:
        return None, f'the Release is for game build {manifest.get("game_build")}, not {ENGINE_BUILD}'
    for path, key in ((census, 'census_sha256'), (switches, 'switches_sha256')):
        if hashlib.sha256(path.read_bytes()).hexdigest() != manifest.get(key):
            return None, f'{path.name} does not match the manifest'
    return [
        f'AOE2_ENGINE_BIN={census}', f'AOE2_ENGINE_SWITCHES={switches}', f'AOE2_ENGINE_DATA={data}',
        # stamped on each engine result and in site/data/version.json (engine_income.engine_version)
        f'ENGINE_RELEASE={tag}', f'ENGINE_NAME={manifest.get("name", "")}',
        f'ENGINE_RESEARCH_COMMIT={manifest.get("research_commit", "")}', f'ENGINE_PATCH_SHA={manifest.get("patch_sha256", "")}',
    ], None


if __name__ == '__main__':
    lines, reason = check(*sys.argv[1:4])
    if reason:
        print(f'::warning::Engine Release not used: {reason}. Engine results are skipped in this run.', file=sys.stderr)
        sys.exit(1)
    print('\n'.join(lines))
