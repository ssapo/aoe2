"""Write site/data/version.json: which site code, analysis revision and engine made the published data.

Run by the collection workflow before the report is kept. GITHUB_SHA is the site commit; the engine values
come from the workflow's engine step (ENGINE_RELEASE, ENGINE_NAME, ENGINE_RESEARCH_COMMIT, ENGINE_PATCH_SHA:
scripts/engine_release.py) and are absent when the run had no engine.
"""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from collect import ANALYSIS_REVISION, ROOT
from engine_income import engine_version


def version(env=None):
    env = os.environ if env is None else env
    out = {'schema_version': 1, 'analysis_revision': ANALYSIS_REVISION,
           'built_at': datetime.now(timezone.utc).isoformat(timespec='seconds')}
    # SITE_COMMIT: the commit really published, set after the workflow takes the newest main
    site = (env.get('SITE_COMMIT') or env.get('GITHUB_SHA', '')).strip()[:7]
    if site:
        out['site_commit'] = site
    engine = engine_version(env)
    if engine:
        out['engine'] = engine
    return out


def main(path=None, site_only=False):
    """site_only (deploy.yml, the fast screen-only deploy): replace just the site commit and keep the rest,
    which still describes the stored data."""
    path = Path(path or ROOT / 'site/data/version.json')
    out = version()
    if site_only:
        try:
            kept = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            kept = None
        if isinstance(kept, dict):
            out = kept | ({'site_commit': out['site_commit']} if 'site_commit' in out else {})
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    import sys
    main(site_only='--site-only' in sys.argv[1:])
