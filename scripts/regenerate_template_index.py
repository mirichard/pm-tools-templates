#!/usr/bin/env python3
"""Compatibility entry point for the maintained Node catalog generator."""
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    if sys.argv[1:] not in ([], ['--check']):
        raise SystemExit('Expected --check or no arguments')
    binary = shutil.which('node')
    if not binary or not Path(binary).is_absolute():
        raise SystemExit('Install Node.js and put its absolute directory on PATH')
    root = Path(__file__).resolve().parents[1]
    command = [binary, 'scripts/generate-template-index.js']
    if sys.argv[1:]:
        command.append('--check')
    return subprocess.run(command, cwd=root, check=False).returncode


if __name__ == '__main__':
    raise SystemExit(main())
