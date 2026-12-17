#!/usr/bin/env python3
"""Read-only rendered anchor destination check (formerly a pass-only stub).

Arguments are forwarded unchanged to the destination auditor. Legacy
--auto-fix is deliberately unsupported: repairs must be reviewed in a PR.
"""
from pathlib import Path
import subprocess
import sys

if __name__ == '__main__':
    sys.exit(subprocess.call([sys.executable, str(Path(__file__).with_name('check-anchor-destinations.py')), *sys.argv[1:]]))
