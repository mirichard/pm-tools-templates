#!/usr/bin/env bash
# Refresh the README and keep the other public release notices synchronized.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/public-release.py --write
python3 scripts/public-release.py
