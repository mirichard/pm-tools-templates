#!/usr/bin/env python3
"""Migration notice for the retired Python index generator."""

if __name__ == '__main__':
    raise SystemExit(
        'The Python template index generator is retired. No files were changed.\n'
        'From the repository root, use Node.js to run one of these commands:\n'
        '  node scripts/generate-template-index.js          # regenerate the catalog, index and README counts\n'
        '  node scripts/generate-template-index.js --check  # check for drift without writing'
    )
