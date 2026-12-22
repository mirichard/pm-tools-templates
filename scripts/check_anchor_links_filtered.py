#!/usr/bin/env python3
"""Read-only rendered anchor destination check (formerly a pass-only stub).

Arguments are forwarded unchanged to the destination auditor. Legacy
--auto-fix is deliberately unsupported: repairs must be reviewed in a PR.
"""
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
import sys

if __name__ == '__main__':
    # Load exactly this fixed adjacent auditor, independent of the working
    # directory or module search path. Keep arguments and exit status intact
    # without launching a second Python interpreter.
    auditor_path = Path(__file__).resolve().with_name('check-anchor-destinations.py')
    spec = spec_from_file_location('anchor_destinations', auditor_path)
    module = module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    sys.exit(module.main())
