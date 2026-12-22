"""Generate supported release notices from the validated repository manifest."""
import sys
from pathlib import Path
from release_management import approved_manifest, check_support_claims

root = Path(__file__).resolve().parents[1]
config = approved_manifest(root)
release = config['current']
tag = release['tag']
repo = 'https://github.com/mirichard/pm-tools-templates'
notice = (f"Published and supported for the accepted scope: [{tag} — {release['title']}]"
          f"({repo}/releases/tag/{tag}) at `{release['commit']}`. "
          f"Scope: {config['acceptedScope']}. "
          f"[Acceptance]({repo}/issues/{config['acceptanceIssue']}) · "
          f"[Subsequent main-branch security corrections]({repo}/issues/{config['securityIssue']}). "
          "Use current main for those fixes. The tagged archive predates them. "
          "The website identifies its own build separately. "
          f"Next draft target: v{config['nextVersion']}.")
for name in ['README.md', 'ROADMAP.md', 'CHANGELOG.md', 'docs/release-versioning.md']:
    path = root / name
    content = path.read_text(encoding='utf-8')
    start, end = '<!-- supported-release -->', '<!-- /supported-release -->'
    if content.count(start) != 1 or content.count(end) != 1:
        raise ValueError(f'{name}: missing or duplicate release notice')
    before, rest = content.split(start)
    _, after = rest.split(end)
    check_support_claims(before + after)
    updated = before + start + '\n' + notice + '\n' + end + after
    if sys.argv[1:] == ['--write']:
        path.write_text(updated, encoding='utf-8')
    elif content != updated:
        raise ValueError(f'{name}: stale release notice')
