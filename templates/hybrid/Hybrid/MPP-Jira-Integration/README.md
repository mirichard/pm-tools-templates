# MPP-Jira Integration Framework

## Overview
This framework provides a hybrid approach to project management by integrating Microsoft Project (MPP) plans with Jira projects. It enables project managers to maintain detailed project schedules in MPP while leveraging Jira's agile capabilities for execution and tracking.

<a id="use-case-operations-quarterly-planning"></a>
## Use Case: Operations Quarterly Planning
This integration is particularly valuable for operations teams that work in quarterly cycles:
- PM maintains a detailed MPP with tasks, resources, and dependencies
- Every quarter, dates are updated and resource assignments are verified
- The updated plan is exported and synchronized with Jira
- Teams execute work in Jira while maintaining alignment with the overall schedule

## Components
<a id="1-mpp-template-mpp-template"></a>

### 1. MPP Template (`mpp-template/`)
- [Manual Microsoft Project setup](docs/setup.md) with custom fields. No project file is bundled.
- Includes Epic and Story fields for Jira mapping
- Standard project management fields (dates, duration, status, resources)

<a id="2-export-scripts-export-scripts"></a>
### 2. Export Scripts (`export-scripts/`)
- Python scripts to export MPP data to standardized formats
- Maps selected fields for manual review
- Creates a new CSV or JSON file from explicitly marked tasks

<a id="3-jira-automation-jira-automation"></a>
### 3. Jira Automation (`jira-automation/`)
- Jira automation rules for importing MPP data
- Creates and updates Epics and Stories based on MPP structure
- Requires separately configured synchronization and independent testing

<a id="4-documentation-docs"></a>
### 4. Documentation (`docs/`)
- Setup instructions
- Field mapping specifications
- Troubleshooting guide
- Best practices

## Workflow

1. **Planning Phase (MPP)**
   - Update quarterly schedule in MPP
   - Assign resources and verify dependencies
   - Set Epic and Story information for Jira items

2. **Export Phase**
   - Run export script to generate Jira-compatible data
   - Validate field mappings and data integrity

3. **Import Phase (Jira)**
   - Automation rules process the exported data
   - Creates new Epics/Stories or updates existing ones
   - Maintains parent-child relationships

4. **Execution Phase**
   - Teams work in Jira using agile practices
   - Status updates flow back to reporting systems

5. **Sync Phase**
   - Regular synchronization of status and progress
   - Preparation for next quarterly update

## Getting Started

1. Review the [local setup and mapping guide](docs/setup.md)
2. Create a blank project and configure the documented fields
3. Set up Jira automation rules
4. Test the integration with a pilot project
5. Roll out to operational teams

## Benefits

- **Hybrid Approach**: Combines detailed planning (MPP) with agile execution (Jira)
- **Resource Management**: Maintains resource allocation visibility
- **Quarterly Cycles**: Supports operational planning rhythms
- **Scalability**: Can handle multiple projects and teams
- **Traceability**: Maintains links between plan and execution

