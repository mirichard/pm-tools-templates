"""Export the simple risk register's plain pipe table as literal editable cells."""
import argparse
from io import BytesIO
from pathlib import Path
try:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font
except ImportError as exc:
    raise SystemExit('Install openpyxl 3 with python -m pip install openpyxl') from exc


def export(source, destination):
    lines = iter(Path(source).read_text(encoding='utf-8').splitlines())
    if not any(line.strip() == '## Risk Register Table' for line in lines):
        raise ValueError('Expected the simple risk register heading')
    table = []
    for line in lines:
        if not table and not line.startswith(('|', '#')):
            continue
        if not line.startswith('|'):
            break
        if not line.endswith('|') or r'\|' in line:
            raise ValueError('Only plain, single-line table cells are supported')
        cells = [v.strip() for v in line[1:-1].split('|')]
        if table and len(cells) != len(table[0]):
            raise ValueError('Inconsistent column count')
        table.append(cells)
    if (len(table) < 3 or table[0][:2] != ['ID', 'Risk Description']
            or not all(v and set(v) == {'-'} for v in table[1])):
        raise ValueError('Expected the simple risk table and data rows')
    book = Workbook()
    sheet = book.active
    sheet.title = 'Risks'
    sheet.freeze_panes = 'B2'
    for row, values in enumerate([table[0], *table[2:]], 1):
        for col, value in enumerate(values, 1):
            if len(value) > 32767:
                raise ValueError('Cell too long')
            cell = sheet.cell(row, col, value)
            cell.data_type = 's'
            cell.alignment = Alignment(wrap_text=True, vertical='top')
            if row == 1:
                cell.font = Font(bold=True)
                sheet.column_dimensions[cell.column_letter].width = 40 if col in (2, 8) else 20
    sheet.auto_filter.ref = sheet.dimensions
    contents = BytesIO()
    book.save(contents)
    target = Path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open('xb') as output:
        output.write(contents.getvalue())
    print('Created', target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    try:
        export(args.source, args.destination)
    except FileExistsError as exc:
        raise SystemExit(f'Already exists: {exc}. Choose a new destination to preserve edits.') from exc
    except (OSError, ValueError) as exc:
        raise SystemExit(f'Check the source table and choose a writable destination: {exc}') from exc
