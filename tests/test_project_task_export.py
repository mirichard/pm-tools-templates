"""Check the documented local XML mapping without a remote system."""
import csv
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = Path('Hybrid/MPP-Jira-Integration/export-scripts/mpp_to_jira_export.py')
PROJECT = '<Project xmlns="http://schemas.microsoft.com/project">{}</Project>'
DIRECT = """<Tasks>
<Task><ID>1</ID><Name>Review pilot</Name><Text3>Story</Text3><Number1>3</Number1>
<Text2>ST-8</Text2><Text7>Lee</Text7><Duration>PT1.5H</Duration>
<PercentComplete>20</PercentComplete><Status>Active</Status><Flag1>1</Flag1></Task>
<Task><ID>2</ID><Name>Internal</Name><Flag1>0</Flag1></Task>
<Task><ID>3</ID><Name>No selection</Name></Task>
</Tasks>"""
EXTENDED = """<ExtendedAttributes>
<ExtendedAttribute><FieldID>101</FieldID><FieldName>Flag1</FieldName><Alias>Export_Flag</Alias></ExtendedAttribute>
<ExtendedAttribute><FieldID>102</FieldID><FieldName>Text3</FieldName><Alias>Jira_Issue_Type</Alias></ExtendedAttribute>
</ExtendedAttributes><Tasks>
<Task><ID>1</ID><Name>Prepare</Name><OutlineLevel>2</OutlineLevel><Text2>ST-1</Text2>
<ExtendedAttribute><FieldID>101</FieldID><Value>1</Value></ExtendedAttribute>
<ExtendedAttribute><FieldID>102</FieldID><Value>Story</Value></ExtendedAttribute></Task>
<Task><ID>2</ID><Name>Review</Name><OutlineLevel>3</OutlineLevel><Flag1>1</Flag1></Task>
<Task><ID>3</ID><Name>Internal</Name><OutlineLevel>2</OutlineLevel><Flag1>0</Flag1></Task>
<Task><ID>4</ID><Name>Detached</Name><OutlineLevel>3</OutlineLevel><Flag1>1</Flag1></Task>
</Tasks>"""


class LocalExport(unittest.TestCase):
    def test_manual_mapping(self):
        for base in [ROOT, ROOT / 'templates/hybrid']:
            with self.subTest(source=base), tempfile.TemporaryDirectory() as folder:
                source = Path(folder) / 'project.xml'
                output = Path(folder) / 'tasks.csv'

                def convert(data, destination, ok=True):
                    source.write_text(PROJECT.format(data), encoding='utf-8')
                    result = subprocess.run(
                        [sys.executable, base / SCRIPT, '--input', source, '--output', destination,
                         '--format', destination.suffix[1:]], capture_output=True, text=True, check=False
                    )
                    self.assertEqual(result.returncode == 0, ok, result.stderr)

                convert(DIRECT, output)
                with output.open(encoding='utf-8', newline='') as stream:
                    rows = list(csv.DictReader(stream))
                self.assertEqual([row['Summary'] for row in rows], ['Review pilot'])
                self.assertEqual((rows[0]['Issue Type'], rows[0]['Story Points']), ('Story', '3'))
                self.assertEqual([rows[0][k] for k in ['Story Key', 'Assignee', 'Original Estimate', 'Progress', 'Status']],
                                 ['ST-8', 'Lee', '1h 30m', '20', 'Active'])
                output.write_bytes(b'edited')
                convert(DIRECT, output, False)
                self.assertEqual(output.read_bytes(), b'edited')
                other = Path(folder) / 'other.csv'
                convert(DIRECT.replace('Review pilot', '=1+1'), other, False)
                convert(EXTENDED.replace('Export_Flag', 'Different_Flag'), other, False)
                self.assertFalse(other.exists())
                report = Path(folder) / 'tasks.json'
                convert(EXTENDED, report)
                tasks = json.loads(report.read_text(encoding='utf-8'))['tasks']
                self.assertEqual([t['Summary'] for t in tasks], ['Prepare', 'Review', 'Detached'])
                self.assertEqual(tasks[0]['Issue Type'], 'Story')
                self.assertEqual([t['Parent'] for t in tasks], ['', 'ST-1', ''])
                before = report.read_bytes()
                convert(EXTENDED, report, False)
                self.assertEqual(report.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
