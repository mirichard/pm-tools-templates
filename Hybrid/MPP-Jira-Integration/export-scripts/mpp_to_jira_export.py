#!/usr/bin/env python3
"""
MPP to Jira Export Script

This script exports Microsoft Project data to a format compatible with Jira import.
It processes custom fields and maintains hierarchy relationships.

Requirements:
- defusedxml 0.7.1 or newer

Usage:
    python mpp_to_jira_export.py --input project.xml --output jira_import.csv
"""

import argparse
import csv
import json
import re
from decimal import Decimal
try:
    import defusedxml.ElementTree as ET
except ImportError:
    # Require defusedxml for security - don't allow fallback to unsafe xml library
    raise ImportError(
        "defusedxml is required for secure XML parsing. "
        "Install it with: pip install defusedxml"
    )
from datetime import datetime
from pathlib import Path
import logging

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

class MPPToJiraExporter:
    def __init__(self):
        self.tasks = []
        self.epics = []
        self.stories = []
        self.field_mapping = {
            'Name': 'Summary',
            'Notes': 'Description',
            'Start': 'Start Date',
            'Finish': 'Due Date',
            'PercentComplete': 'Progress',
            'Status': 'Status',
            'Text1': 'Jira_Epic_Key',
            'Text2': 'Jira_Story_Key',
            'Text3': 'Jira_Issue_Type',
            'Text4': 'Jira_Priority',
            'Text5': 'Jira_Labels',
            'Text6': 'Jira_Sprint',
            'Number1': 'Jira_Story_Points',
            'Text7': 'Jira_Assignee',
            'Text8': 'Jira_Component',
            'Flag1': 'Export_Flag'
        }
    
    def parse_mpp_xml(self, xml_file):
        """
        Parse Microsoft Project XML export file
        """
        try:
            # Use defusedxml for secure XML parsing
            tree = ET.parse(xml_file)
            root = tree.getroot()
            
            # Find namespace
            namespace = {'ms': 'http://schemas.microsoft.com/project'}
            
            # Project XML stores task custom values under a numeric FieldID.
            # Resolve names from this file's definitions, never by column order.
            custom = {k for k in self.field_mapping if k.startswith(('Text', 'Flag', 'Number'))}
            aliases = {self.field_mapping[k]: k for k in custom}
            fields = {}
            for spec in root.findall('ms:ExtendedAttributes/ms:ExtendedAttribute', namespace):
                key = self.get_element_text(spec, 'ms:FieldID', namespace)
                name = self.get_element_text(spec, 'ms:FieldName', namespace)
                alias = self.get_element_text(spec, 'ms:Alias', namespace)
                if name not in custom and alias not in aliases:
                    continue
                if not key or key in fields or (alias and name in custom and aliases.get(alias) != name):
                    raise ValueError('Check custom field definitions against the setup guide')
                fields[key] = aliases.get(alias, name)
            self.tasks = []
            self.epics = []
            self.stories = []
            tasks = root.findall('.//ms:Task', namespace)
            logger.info(f"Found {len(tasks)} tasks in MPP file")
            
            ancestors = {}
            for task in tasks:
                task_data = self.extract_task_data(task, namespace, fields)
                level = int(task_data.get('OutlineLevel') or '0')
                ancestors = {depth: value for depth, value in ancestors.items() if depth < level}
                task_data['_parent_key'] = ancestors.get(level - 1, '')
                if task_data['Flag1'] == 'Yes':
                    ancestors[level] = task_data.get('Text2', '')
                    self.tasks.append(task_data)
                    
            logger.info(f"Exported {len(self.tasks)} tasks marked for export")
            return True
            
        except Exception as e:
            logger.error(f"Error parsing MPP XML: {str(e)}")
            return False
    
    def extract_task_data(self, task, namespace, fields=None):
        """
        Extract task data from XML element
        """
        task_data = {}
        
        # Basic fields
        task_data['ID'] = self.get_element_text(task, 'ms:ID', namespace)
        task_data['Name'] = self.get_element_text(task, 'ms:Name', namespace)
        task_data['Notes'] = self.get_element_text(task, 'ms:Notes', namespace)
        task_data['Start'] = self.get_element_text(task, 'ms:Start', namespace)
        task_data['Finish'] = self.get_element_text(task, 'ms:Finish', namespace)
        task_data['Duration'] = self.get_element_text(task, 'ms:Duration', namespace)
        task_data['PercentComplete'] = self.get_element_text(task, 'ms:PercentComplete', namespace)
        task_data['Status'] = self.get_element_text(task, 'ms:Status', namespace)
        task_data['OutlineLevel'] = self.get_element_text(task, 'ms:OutlineLevel', namespace)
        
        # Custom fields (Text1-Text10, Number1-Number5, Flag1-Flag20)
        for i in range(1, 11):
            task_data[f'Text{i}'] = self.get_element_text(task, f'ms:Text{i}', namespace)
        
        for i in range(1, 6):
            task_data[f'Number{i}'] = self.get_element_text(task, f'ms:Number{i}', namespace)
            
        for i in range(1, 21):
            flag_value = self.get_element_text(task, f'ms:Flag{i}', namespace)
            task_data[f'Flag{i}'] = flag_value

        for item in task.findall('ms:ExtendedAttribute', namespace):
            key = self.get_element_text(item, 'ms:FieldID', namespace)
            field = (fields or {}).get(key)
            if field:
                if task_data.get(field):
                    raise ValueError('Ambiguous custom field value')
                task_data[field] = self.get_element_text(item, 'ms:Value', namespace)
        for i in range(1, 21):
            enabled = task_data[f'Flag{i}'].strip().lower() in ('1', 'yes', 'true')
            task_data[f'Flag{i}'] = 'Yes' if enabled else 'No'
        
        return task_data
    
    def get_element_text(self, parent, tag, namespace):
        """
        Safely get text from XML element
        """
        element = parent.find(tag, namespace)
        return element.text if element is not None and element.text else ''
    
    def categorize_tasks(self):
        """
        Categorize tasks into Epics, Stories, and Tasks based on issue type
        """
        for task in self.tasks:
            issue_type = task.get('Text3', '').lower()  # Jira_Issue_Type
            
            if issue_type == 'epic':
                self.epics.append(task)
            elif issue_type == 'story':
                self.stories.append(task)
            # Tasks are handled as regular items
    
    def format_for_jira(self, task):
        """
        Format task data for Jira import
        """
        jira_task = {
            'Summary': task.get('Name', ''),
            'Description': task.get('Notes', ''),
            'Issue Type': task.get('Text3', 'Task'),  # Jira_Issue_Type
            'Priority': task.get('Text4', 'Medium'),  # Jira_Priority
            'Labels': task.get('Text5', ''),  # Jira_Labels
            'Sprint': task.get('Text6', ''),  # Jira_Sprint
            'Story Points': task.get('Number1', ''),  # Jira_Story_Points
            'Assignee': task.get('Text7', ''),  # Jira_Assignee
            'Component': task.get('Text8', ''),  # Jira_Component
            'Start Date': self.format_date(task.get('Start', '')),
            'Due Date': self.format_date(task.get('Finish', '')),
            'Story Key': task.get('Text2', ''),
            'Progress': task.get('PercentComplete', ''),
            'Status': task.get('Status', ''),
            'Original Estimate': self.format_duration(task.get('Duration', '')),
            'Epic Link': task.get('Text1', ''),  # Jira_Epic_Key
            'Parent': self.determine_parent(task),
            'External ID': f"MPP-{task.get('ID', '')}"
        }
        
        return jira_task
    
    def format_date(self, date_str):
        """
        Format date for Jira import
        """
        if not date_str:
            return ''
        
        try:
            # Parse MPP date format and convert to Jira format
            dt = datetime.fromisoformat(date_str.replace('Z', '+00:00'))
            return dt.strftime('%Y-%m-%d')
        except (ValueError, TypeError):
            return date_str
    
    def format_duration(self, duration_str):
        """
        Convert MPP duration to Jira time format
        """
        if not duration_str:
            return ''
        
        # Preserve the source when a duration cannot be expressed exactly
        # as whole minutes. Never round a partial hour down to zero.
        match = re.fullmatch(r'PT(?:(\d{1,9}(?:\.\d{1,9})?)H)?(?:(\d{1,9})M)?(?:0S)?', duration_str)
        if not match or not any(match.groups()):
            return duration_str
        minutes = Decimal(match[1] or '0') * 60 + Decimal(match[2] or '0')
        if minutes != int(minutes):
            return duration_str
        hours, remainder = divmod(int(minutes), 60)
        if not remainder:
            return f'{hours}h'
        return f'{hours}h {remainder}m' if hours else f'{remainder}m'

    def determine_parent(self, task):
        """
        Determine parent relationship based on hierarchy
        """
        outline_level = int(task.get('OutlineLevel') or '0')
        
        if outline_level <= 1:
            return ''  # Top level items
        
        # An excluded parent must never be replaced by an earlier sibling.
        return task.get('_parent_key', '')
    
    def export_to_csv(self, output_file):
        """
        Export formatted data to CSV for Jira import
        """
        if not self.tasks:
            logger.error("No tasks to export")
            return False
        
        try:
            rows = [self.format_for_jira(task) for task in self.tasks]
            if any(str(v).lstrip().startswith(('=', '+', '-', '@')) for row in rows for v in row.values()):
                raise ValueError('Review spreadsheet formula prefixes or export as JSON')
            with open(output_file, 'x', newline='', encoding='utf-8') as csvfile:
                # Define CSV headers
                fieldnames = [
                    'Summary', 'Description', 'Issue Type', 'Priority', 'Labels',
                    'Sprint', 'Story Points', 'Assignee', 'Component',
                    'Start Date', 'Due Date', 'Original Estimate',
                    'Epic Link', 'Parent', 'External ID', 'Story Key', 'Progress', 'Status'
                ]
                
                writer = csv.DictWriter(csvfile, fieldnames=fieldnames)
                writer.writeheader()
                
                writer.writerows(rows)
                
                logger.info(f"Successfully exported {len(self.tasks)} tasks to {output_file}")
                return True
                
        except Exception as e:
            logger.error(f"Error writing CSV file: {str(e)}")
            return False
    
    def export_to_json(self, output_file):
        """
        Export formatted data to JSON for API import
        """
        if not self.tasks:
            logger.error("No tasks to export")
            return False
        
        try:
            export_data = {
                'metadata': {
                    'export_date': datetime.now().isoformat(),
                    'total_tasks': len(self.tasks),
                    'epics_count': len(self.epics),
                    'stories_count': len(self.stories)
                },
                'tasks': []
            }
            
            for task in self.tasks:
                export_data['tasks'].append(self.format_for_jira(task))
            
            with open(output_file, 'x', encoding='utf-8') as jsonfile:
                json.dump(export_data, jsonfile, indent=2, ensure_ascii=False)
            
            logger.info(f"Successfully exported {len(self.tasks)} tasks to {output_file}")
            return True
            
        except Exception as e:
            logger.error(f"Error writing JSON file: {str(e)}")
            return False

def main():
    parser = argparse.ArgumentParser(description='Export MPP data to Jira format')
    parser.add_argument('--input', '-i', required=True, help='Input MPP XML file')
    parser.add_argument('--output', '-o', required=True, help='Output file (CSV or JSON)')
    parser.add_argument('--format', '-f', choices=['csv', 'json'], default='csv', help='Output format')
    parser.add_argument('--verbose', '-v', action='store_true', help='Verbose logging')
    
    args = parser.parse_args()
    
    if args.verbose:
        logging.getLogger().setLevel(logging.DEBUG)
    
    # Check input file exists
    if not Path(args.input).exists():
        logger.error(f"Input file not found: {args.input}")
        return 1
    
    # Initialize exporter
    exporter = MPPToJiraExporter()
    
    # Parse MPP file
    if not exporter.parse_mpp_xml(args.input):
        logger.error("Failed to parse MPP file")
        return 1
    
    # Categorize tasks
    exporter.categorize_tasks()
    
    # Export data
    if args.format == 'json':
        success = exporter.export_to_json(args.output)
    else:
        success = exporter.export_to_csv(args.output)
    
    if success:
        logger.info("Export completed successfully")
        return 0
    else:
        logger.error("Export failed")
        return 1

if __name__ == '__main__':
    exit(main())

