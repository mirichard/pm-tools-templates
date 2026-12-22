"""Convert the starter Charter and Status Report to new editable documents."""
import argparse
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin
from io import BytesIO
from zipfile import ZipFile

try:
    from defusedxml.minidom import parseString
except ImportError as exc:
    raise SystemExit('Install defusedxml with python -m pip install defusedxml') from exc


KIT = Path(__file__).resolve().parents[1] / 'quick-start-kits' / 'first-time-pm-starter'
SOURCES = {'charter': 'project-charter-simple.md', 'status': 'status-report-simple.md'}


def page_layout(document, landscape):
    # Pandoc defaults to equal columns in a narrow block. Keep report rows
    # together and give the seven-column financial tables a wider page.
    result = BytesIO()
    with ZipFile(BytesIO(document)) as source, ZipFile(result, 'w') as target:
        for member in source.infolist():
            data = source.read(member)
            if member.filename == 'word/document.xml':
                xml = parseString(data, forbid_dtd=True)
                section = xml.getElementsByTagName('w:sectPr')[0]
                for tag in ['w:pgSz', 'w:pgMar']:
                    for node in list(section.getElementsByTagName(tag)):
                        section.removeChild(node)
                size = section.appendChild(xml.createElement('w:pgSz'))
                size.setAttribute('w:w', '15840' if landscape else '12240')
                size.setAttribute('w:h', '12240' if landscape else '15840')
                size.setAttribute('w:orient', 'landscape' if landscape else 'portrait')
                margins = section.appendChild(xml.createElement('w:pgMar'))
                for side in ['top', 'bottom', 'left', 'right']:
                    margins.setAttribute('w:' + side, '720')
                for style in xml.getElementsByTagName('w:pStyle'):
                    if style.getAttribute('w:val').startswith('Heading'):
                        spacing = style.parentNode.appendChild(xml.createElement('w:spacing'))
                        spacing.setAttribute('w:before', '140')
                        spacing.setAttribute('w:after', '60')
                for row in xml.getElementsByTagName('w:tr'):
                    props = row.getElementsByTagName('w:trPr')
                    props = props[0] if props else row.insertBefore(xml.createElement('w:trPr'), row.firstChild)
                    props.insertBefore(xml.createElement('w:cantSplit'), props.firstChild)
                for table in xml.getElementsByTagName('w:tbl'):
                    columns = table.getElementsByTagName('w:gridCol')
                    for column in columns:
                        column.setAttribute('w:w', str((14400 if landscape else 10800) // len(columns)))
                data = xml.toxml(encoding='utf-8')
            target.writestr(member, data)
    return result.getvalue()


def convert(name):
    source = (KIT / SOURCES[name]).read_text(encoding='utf-8')
    # Keep companion documents reachable after moving the exported file.
    base = 'https://github.com/mirichard/pm-tools-templates/blob/main/quick-start-kits/first-time-pm-starter/'
    source = re.sub(r'\]\(([.\w/-]+\.md)\)', lambda m: '](' + urljoin(base, m[1]) + ')', source)
    # GFM treats consecutive unbulleted lines as one paragraph.
    source = re.sub(r'^(?:✅|📋) +', '- ', source, flags=re.MULTILINE)
    try:
        document = subprocess.run(
            ['pandoc', '-f', 'gfm', '-t', 'docx'],
            input=source.encode('utf-8'), stdout=subprocess.PIPE, check=True
        ).stdout
        return page_layout(document, name == 'status')
    except FileNotFoundError as exc:
        raise SystemExit('Install Pandoc 3 and confirm pandoc --version before retrying.') from exc
    except subprocess.CalledProcessError as exc:
        raise SystemExit('Word conversion failed. Check the source and Pandoc 3 installation.') from exc


def export(folder, names):
    folder.mkdir(parents=True, exist_ok=True)
    targets = {folder / (name + '.docx'): name for name in names}
    for target in targets:
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
    documents = {path: convert(name) for path, name in targets.items()}
    for path, contents in documents.items():
        with path.open('xb') as output:
            output.write(contents)
        print('Created', path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('document', nargs='?', choices=['charter', 'status', 'both'], default='both')
    args = parser.parse_args()
    try:
        export(args.folder, SOURCES if args.document == 'both' else [args.document])
    except FileExistsError as exc:
        raise SystemExit(f'Already exists: {exc}. Choose a new folder to preserve edits.') from exc
    except OSError as exc:
        raise SystemExit(f'Check the source and choose a writable output folder: {exc}') from exc
