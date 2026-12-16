"""Validate the explicitly defined step bookmarks in the first-time PM kit."""

from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parent.parent
DOCUMENT = Path("quick-start-kits/first-time-pm-starter/README.md")
BOOKMARKS = {
    "step-1-project-charter-5-minutes": "### Step 1: Project Charter (5 minutes)",
    "step-2-stakeholder-register-3-minutes": "### Step 2: Stakeholder Register (3 minutes)",
    "step-3-communication-plan-2-minutes": "### Step 3: Communication Plan (2 minutes)",
}


def validate(root):
    path = root / DOCUMENT
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        print(f"FAIL {DOCUMENT}: cannot read applicable document: {error}")
        return 1

    failed = False
    for bookmark, heading in BOOKMARKS.items():
        escaped_id = re.escape(bookmark)
        value = rf"""(?:"{escaped_id}"|'{escaped_id}'|{escaped_id}(?=[\t\n\f\r >]))"""
        pattern = rf"<[a-zA-Z][^>]*\s+(?i:id)\s*=\s*{value}[^>]*>"
        matches = list(re.finditer(pattern, text))
        prefix = f"FAIL {DOCUMENT}: bookmark {bookmark!r}; expected {heading!r}"
        if len(matches) != 1:
            print(f"{prefix}; observed {'missing' if not matches else f'{len(matches)} occurrences (duplicate)'}")
            failed = True
            continue
        remainder = text[matches[0].end():]
        if not re.match(r"\s*</a>", remainder, flags=re.IGNORECASE):
            print(f"{prefix}; observed bookmark is not an empty anchor element")
            failed = True
            continue
        remainder = re.sub(r"^\s*</a>", "", remainder, count=1, flags=re.IGNORECASE)
        next_line = next((line.strip() for line in remainder.splitlines() if line.strip()), None)
        if next_line != heading:
            print(f"{prefix}; observed next content {next_line!r}")
            failed = True
    if not failed:
        print(f"PASS {DOCUMENT}: validated {len(BOOKMARKS)} bookmark destinations")
    return int(failed)


if __name__ == "__main__":
    sys.exit(validate(ROOT))
