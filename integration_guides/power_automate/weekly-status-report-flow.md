# Weekly Status Report Flow

## Overview
This is an **unvalidated instructional walkthrough**, not an importable flow, a deployed automation, or evidence of successful execution. It illustrates how to collect, calculate, assemble and optionally distribute a weekly project status report. The calculation slice below uses synthetic, normalized SharePoint-list-style records; connector field mapping, tenant licensing, permissions, pagination, expression execution and distribution require separate validation. Do not enable live output actions during validation.

## Flow Description

### Trigger
**Recurrence**: Weekly on Friday at 4:00 PM

### Data Sources
The following are possible integrations, not confirmed supported or connected sources. For the calculation slice, select one authoritative list/snapshot per record type; do not combine overlapping task sources.
- Microsoft Project Online/Project for the Web
- SharePoint Lists (Tasks, Issues, Risks)
- Power BI Datasets
- Teams Activity Data
- Planner Tasks

### Output
These are illustrative destinations; first validate the calculation and report assembly without sending or writing to live systems.
- Formatted HTML email report
- SharePoint document library storage
- Teams channel notification
- Executive dashboard update

## Flow Configuration

### Prerequisites
The broader example lists candidate connections below; the calculation-only slice needs no Outlook, Teams, Power BI, Project or HTTP connection. Confirm actual license entitlements, policies, site/list read permissions and column mappings with the authorized tenant administrator before testing. Microsoft lists SharePoint as a standard Power Automate connector; this does not establish a specific tenant's entitlement or configuration.
```yaml
Candidate Connections (depending on selected scope):
  - SharePoint
  - Microsoft Project
  - Office 365 Outlook
  - Microsoft Teams
  - Power BI (Premium connector)

Candidate Permissions (depending on selected scope):
  - Project read access
  - SharePoint site collection access
  - Teams channel posting rights
  - Email send permissions
```

### Flow Variables
```json
{
  "projectSiteUrl": "https://company.sharepoint.com/sites/ProjectManagement",
  "statusReportList": "Weekly Status Reports",
  "stakeholderGroup": "Project Stakeholders",
  "teamsChannelId": "19:abc123...",
  "executiveDashboardUrl": "https://app.powerbi.com/...",
  "reportTemplate": "Weekly Status Template"
}
```

## Flow Steps

### Step 1: Initialize Variables
```json
{
  "variables": [
    {
      "name": "ReportDate",
      "type": "String",
      "value": "<UTC date derived from the single ReportAsOfUtc timestamp>"
    },
    {
      "name": "ProjectData",
      "type": "Object",
      "value": {}
    },
    {
      "name": "StatusHTML",
      "type": "String",
      "value": ""
    },
    {
      "name": "StakeholderEmails",
      "type": "Array",
      "value": []
    }
  ]
}
```

Capture `ReportAsOfUtc` once (Compose with `utcNow()` for a real run; supply a fixed UTC value for synthetic tests). Derive `PeriodStartUtc = addDays(outputs('ReportAsOfUtc'), -7)` and `DueWindowEndUtc = addDays(outputs('ReportAsOfUtc'), 7)` once. Format the header date from this same timestamp. Use a consistent approved time zone/date-only mapping before applying these UTC instants. Never call `utcNow()` separately for each calculation. The JSON snippets throughout are descriptive examples, not import schemas.

### Step 2: Get Project Information
Optional broader integration example; omit it in the calculation-only slice. Establish the project identifier and approved scope/baseline revision before counting tasks.
```json
{
  "action": "HTTP - Get Project Details",
  "method": "GET",
  "uri": "https://graph.microsoft.com/v1.0/me/drive/items/{projectFileId}",
  "headers": {
    "Authorization": "Bearer @{body('Get_Access_Token')?['access_token']}"
  }
}
```

### Step 3: Collect Status Data

**Data contract and quality gate (required before counting).** Use one project and an explicitly approved scope revision, a report cutoff, and an authoritative snapshot for each of Tasks, Risks and Issues. Record source identifier, revision/capture timestamp and freshness threshold approved for the project; the snapshot must represent the report cutoff (a current list query is not historical reconstruction). Confirm successful retrieval, correct scope, completeness (including all pages/partitions), schema and freshness. An empty array from a confirmed complete, fresh source is valid; failed, missing, truncated, wrong-scope, conflicting or stale data is unavailable. Never substitute an empty array for a failed retrieval. If completeness cannot be confirmed, do not publish a count as fact.

Normalize source rows to the fields below before filtering. Map actual SharePoint internal column names, choice/person shapes and dates explicitly; examples assume canonical case-sensitive tokens and UTC timestamps (ISO 8601). Map local date-only fields according to the approved reporting convention; reject invalid dates rather than silently treating them as missing. Reject unknown/missing required fields, IDs and status mappings in the affected population; a deliberately null due date is an unscheduled task, not a failed fetch. Duplicate identical normalized rows for the same stable project/type/ID count once; conflicting rows for an ID invalidate that population until reconciled (do not arbitrarily choose a record). Do not infer an approved baseline from current task status. Form separate validated arrays for each source, with quality/reason metadata; if only a dependent field is invalid, suppress the dependent result and retain independently established results.

For SharePoint acquisition use **Get items** on the appropriate authoritative list, with a project/scope filter only where its internal columns and values are verified. Enable pagination, confirm expected coverage (including any service limits, filters and partitions), and validate the complete result before running the downstream Data Operations actions. Do not put the due date or completion-status restriction on the full task fetch. See [Microsoft Get items guidance](https://learn.microsoft.com/en-us/sharepoint/dev/business-apps/power-automate/guidance/working-with-get-items-and-get-files) and [SharePoint connector reference](https://learn.microsoft.com/en-us/connectors/sharepointonline/).

#### 3.1 Get Task Progress

Normalized task row: `{id, projectId, scopeRevision, status, dueAt, title, assignedTo}`. Scope membership comes from the approved project scope, not the reporting week, due date or status. For this example, the approved list contains eligible work items (not roll-up/summary rows); approved exclusions and cancellations are excluded from both numerator and denominator. Example canonical statuses: `Not Started`, `In Progress`, `Blocked`, `Completed`, `Cancelled`. Count unique eligible items without weighting by effort, value or duration. Confirm cancellation and parent/child policies against the local baseline before use.

Use **Filter array** actions on the normalized, deduplicated project-scope array. Names below are logical action names; use their actual internal names in expressions.

| Action | Input | Condition |
| --- | --- | --- |
| Eligible_Tasks | Validated approved-scope tasks | status is not Cancelled (approved work-item types only) |
| Completed_Tasks | Eligible_Tasks | status equals Completed |
| Unfinished_Tasks | Eligible_Tasks | status is not Completed |
| Dated_Unfinished_Tasks | Unfinished_Tasks | dueAt is present and valid |
| Upcoming_Tasks | Dated_Unfinished_Tasks | cutoff <= dueAt < cutoff + 7 days |
| Overdue_Tasks | Dated_Unfinished_Tasks | dueAt < cutoff |
| Unscheduled_Tasks | Unfinished_Tasks | dueAt is null |

The upcoming list includes only unfinished items, using a half-open seven-day interval; completed, overdue, undated and due exactly at the upper bound are excluded. Overdue and unscheduled are separate views, not removed from the completion denominator. If the dueAt field is absent or a non-null due value is malformed on an unfinished item, do not claim a complete deadline breakdown, even if completion counts remain valid.

For example, with the normalized rows and the quality gate passed, use Filter array advanced conditions (not inline `where()` or `select()` expressions):
- Completed_Tasks: `@equals(item()?['status'], 'Completed')`
- Upcoming_Tasks: `@and(greaterOrEquals(ticks(item()?['dueAt']), ticks(outputs('ReportAsOfUtc'))), less(ticks(item()?['dueAt']), ticks(outputs('DueWindowEndUtc'))))`
- Overdue_Tasks: `@less(ticks(item()?['dueAt']), ticks(outputs('ReportAsOfUtc')))`

Run the date comparisons only on validated dated rows after the date-present/validity gate. Validate expressions and normalized types in an authorized isolated test environment. An optional sort by date/priority affects presentation only.

#### 3.2 Get Risk Information

Normalized risk row: `{id, projectId, status, impact, probability, title, owner, mitigation}`. Retrieve the full project risk population, with no impact restriction for the all-open count. Map statuses to canonical Open or Closed according to the locally approved definition of open (including any accepted/monitoring statuses only if approved). For mixed-impact reporting:

- **Open_Risks**: Filter array of validated unique project risks where status equals Open.
- **Open_High_Impact_Risks**: Filter array of Open_Risks where impact equals High, based on the locally approved impact mapping.
- A missing/unmapped impact on an open risk makes the high-impact result unavailable; it does not change a valid all-open count. Closed high-impact risks contribute to neither count.
- Example advanced conditions: Open_Risks uses `@equals(item()?['status'], 'Open')`; Open_High_Impact_Risks uses `@equals(item()?['impact'], 'High')` after validating the impact on every open row.
- Do not call impact a risk score or priority; probability and exposure need separate approved rules.

#### 3.3 Get Issue Summary

Normalized issue row: `{id, projectId, status, createdAt, title, priority, assignedTo}`. Retrieve the full project issue population, including closed issues, with no creation-date restriction for the all-open count. Map statuses to Open or Closed according to the locally approved lifecycle rules.

- **Open_Issues**: Filter array where status equals Open, regardless of creation date.
- **New_Issues**: Filter array of all project issues, including issues subsequently closed, whose creation timestamp is in [PeriodStartUtc, ReportAsOfUtc). This is a creation count, not the remaining open backlog. Exclude the upper boundary; flag future timestamps as data-quality exceptions and mark the creation count unavailable until reconciled. A missing/malformed createdAt prevents claiming a complete new-issue count; it does not change an independently valid open count.
- Example advanced conditions: Open_Issues uses `@equals(item()?['status'], 'Open')`; New_Issues uses `@and(greaterOrEquals(ticks(item()?['createdAt']), ticks(outputs('PeriodStartUtc'))), less(ticks(item()?['createdAt']), ticks(outputs('ReportAsOfUtc'))))` only after confirming all creation dates are valid and not later than the cutoff.
- If a subset of new issues that remains open is useful, label it explicitly as such; do not substitute it for either metric.

#### 3.4 Data quality and action sequencing

Use Condition/Scope actions so that failed or skipped acquisition branches take an explicit unavailable path (configure run-after for failure, timeout and skip). Only call Filter array, length or date conversions on the corresponding validated collections. Maintain one result object per metric with a numeric value or null, quality (`valid`, `not_assessed`, or `unavailable`) and reason; include provenance, cutoff and scope revision. Initialize nullable results as unavailable, then populate only after validation; do not interpret null as 0. Lists likewise carry a quality flag and either a usable array or null. No downstream output should format, compare, or iterate an unavailable value.

### Step 4: Calculate Metrics

Use Data Operations **Compose** actions with the following expressions after the corresponding data-quality gates. The expressions are illustrative action inputs for normalized arrays, not a tested flow definition.

| Metric key | Expression or rule | Meaning |
| --- | --- | --- |
| totalTasks | `length(body('Eligible_Tasks'))` | Unique eligible tasks |
| completedTasks | `length(body('Completed_Tasks'))` | Completed eligible tasks |
| taskCompletionPct | `mul(div(float(outputs('Completed_Count')), float(outputs('Eligible_Count'))), 100)` | Percentage on 0–100 scale; unweighted task count completion |
| upcomingTasks | `length(body('Upcoming_Tasks'))` | Unfinished due within seven-day window |
| overdueTasks | `length(body('Overdue_Tasks'))` | Unfinished past due |
| unscheduledTasks | `length(body('Unscheduled_Tasks'))` | Unfinished with null due date |
| openRisks | `length(body('Open_Risks'))` | All open risks, any impact |
| openHighImpactRisks | `length(body('Open_High_Impact_Risks'))` | Open risks with high impact |
| openIssues | `length(body('Open_Issues'))` | All currently open issues |
| newIssues | `length(body('New_Issues'))` | All issues created during reporting period |

Create `Eligible_Count` and `Completed_Count` Compose actions in the valid task branch. Use a **Condition** `greater(outputs('Eligible_Count'), 0)` to run the percentage expression only in its true branch; float operands avoid integer division. If the valid total is zero, keep counts at 0 and set taskCompletionPct to null with quality `not_assessed` and reason "No eligible tasks". If total is positive and completed is zero, the percentage is a valid 0. If the task population is unavailable, both counts and percentage are null/unavailable. Do not evaluate division on a zero/missing denominator. Retain numeric precision until rendering, display one decimal place (for example 60.0%, or 33.3% for 1 of 3), and never multiply a percentage by 100 again.

Report **Task count completion**, not schedule health or weighted scope progress. No approved health baseline/rules are supplied by this guide; display "Not assessed — approved health rules not configured" independently of observed counts. If locally approved rules are later configured, identify their revision, effective date, thresholds, required evidence and exception/override policy, and evaluate only when all required inputs are valid. A missing required input prevents automatic health determination. No universal RAG thresholds are defined here.

### Step 5: Build Report HTML

Prepare a single report model from the result objects in Step 4. Project the same model into HTML, storage and Teams; do not recalculate or relabel subsets downstream.

Use Condition actions to construct human-readable text:
- For valid numeric counts, use their decimal text (including 0). For a valid percentage, use `formatNumber(<numeric taskCompletionPct>, '0.0', 'en-US')` followed by %. A valid task summary includes completed and total counts (e.g. "6 of 10 eligible tasks (60.0%)"). A zero denominator renders "0 of 0 eligible tasks; not assessed (no eligible tasks)". Unavailable values render "Unavailable — <reason>" without a percent sign or zero.
- For a valid empty list, render the specific empty-state message (e.g. "No unfinished tasks due in this window", "No open high-impact risks", or "No issues created in this reporting period"). For an unavailable list, render its reason; never claim that no records exist.
- Use Apply to each or Data Operations Create HTML table on validated arrays: Upcoming_Tasks (title, due UTC date/time, assignee); Overdue_Tasks (title, due, assignee); Unscheduled_Tasks (title, assignee); Open_High_Impact_Risks (title, impact, probability, owner, mitigation); New_Issues (title, status, priority, created UTC, assignee); optionally Open_Issues (all ages). HTML-escape source values and missing optional display fields; use an explicit "Not supplied" placeholder. Do not use inline unsupported/pseudo array functions.
- Capture source/revision, cutoff, actual reporting/due window bounds and unavailable reasons. Report partial data prominently. Do not style counts as red/amber/green or infer "on track"; use neutral styling.

Illustrative HTML layout; bracketed placeholders are bound to the preformatted, escaped text/table outputs (not literal workflow expressions):

```html
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 800px; margin: 0 auto;">
  <div style="background: #0078d4; color: white; padding: 20px;">
    <h1>Weekly Project Status Report</h1>
    <p>As of [ReportAsOfUtc]; reporting period [PeriodStartUtc, ReportAsOfUtc)</p>
  </div>
  <div style="padding: 20px; background: #f8f9fa;">
    <h2>Executive Summary</h2>
    <p>Task count completion: [TaskSummary]</p>
    <p>Project health: [HealthText]</p>
    <p>Open risks (all impacts): [OpenRisksText]</p>
    <p>Open high-impact risks: [OpenHighImpactRisksText]</p>
    <p>Open issues (all ages): [OpenIssuesText]</p>
    <p>Issues created in reporting period (all statuses): [NewIssuesText]</p>
    <p>Data quality: [QualityText]; sources/scope: [ProvenanceText]</p>
  </div>
  <div style="padding: 20px;">
    <h2>Task Progress</h2>
    <h3>Upcoming Deadlines (Next 7 Days)</h3>
    <p>[DueWindowBounds] — [UpcomingText]</p>
    [UpcomingTableOrMessage]
    <h3>Overdue unfinished tasks — [OverdueText]</h3>
    [OverdueTableOrMessage]
    <h3>Unscheduled unfinished tasks — [UnscheduledText]</h3>
    [UnscheduledTableOrMessage]
    <h2>Risks &amp; Issues</h2>
    <h3>Open high-impact risks</h3>
    [HighImpactRiskTableOrMessage]
    <h3>Issues created in reporting period (all statuses)</h3>
    [NewIssueTableOrMessage]
    <h2>Next Week Focus</h2>
    [OwnerReviewedActionsOrNotAssessed]
  </div>
</div>
```

Assign the assembled HTML to StatusHTML. Keep action/focus recommendations based on owner-reviewed evidence, not assumed priorities. Reuse the links to dashboard, Teams and task list only if those destinations are actually configured. Test the rendered results for valid zero, no eligible tasks and unavailable inputs before connecting output actions.

### Step 6: Get Stakeholder Email Addresses
Optional unvalidated distribution example; omit during calculation-only testing.
```json
{
  "action": "SharePoint - Get Group Members",
  "site": "@variables('projectSiteUrl')",
  "group": "@variables('stakeholderGroup')",
  "select": "Email,DisplayName"
}
```

### Step 7: Send Email Report
Optional unvalidated distribution example; disable during calculation-only testing. The recipient expression below is descriptive, not a verified connector expression; use a separately validated Data Operations Select/Join mapping if distribution is selected. Derive the subject date from the captured report cutoff.
```json
{
  "action": "Office 365 Outlook - Send Email",
  "to": "@{join(select(body('Get_Stakeholder_Emails')?['value'], item()?['Email']), ';')}",
  "subject": "Weekly Project Status Report - @{formatDateTime(outputs('ReportAsOfUtc'), 'MMM dd, yyyy')}",
  "body": "@variables('StatusHTML')",
  "importance": "Normal",
  "isHtml": true
}
```

### Step 8: Save Report to SharePoint

Optional illustrative destination; disabled during calculation-only testing. Map the Step 4 report model to an explicitly reviewed list schema. Store nullable numeric fields without coercing null to zero, plus quality/reason, provenance, scope and cutoff. Suggested field mapping (names are proposed, not verified existing columns):

| Destination field | Report model value |
| --- | --- |
| TaskCompletionPct | taskCompletionPct (0–100 or null) |
| EligibleTasks, CompletedTasks | totalTasks, completedTasks |
| UpcomingTasks, OverdueTasks, UnscheduledTasks | corresponding unique unfinished counts |
| OpenRisks, OpenHighImpactRisks | corresponding open risk counts |
| OpenIssues, IssuesCreatedInPeriod | openIssues, newIssues |
| ReportAsOfUtc, PeriodStartUtc, DueWindowEndUtc | fixed report boundaries |
| MetricQuality, Provenance, ScopeRevision, HealthText | corresponding report metadata |
| ReportContent | StatusHTML |

Confirm nullable field support and use separate text/availability fields if numeric null is not supported. Do not reuse the existing OverallProgress or NewIssues columns with changed meanings without an approved schema migration and compatibility plan; do not reinterpret historical records.

### Step 9: Post to Teams Channel

Optional illustrative destination; disabled during calculation-only testing. Use the same display strings from Step 5, with explicit labels: "Task count completion", "Open risks (all impacts)", "Open high-impact risks", "Open issues (all ages)", "Issues created in reporting period (all statuses)", project health and data-quality summary. Include the report cutoff and link to the saved report only if it exists. Do not claim the report was distributed unless that action actually succeeded. Do not recalculate the percentage or imply health from thresholds.

### Synthetic calculation regression checks

The [fixture oracle](../../tests/fixtures/weekly-status-report-issue-59.json) enumerates expected counts, percentage values, list memberships, quality states and selected display text independently of the local reference calculation. From the repository root run:

```sh
python3 -m unittest tests.test_weekly_status_report_guide -v
```

This standard-library check compares normalized synthetic inputs to the expected results and guards the guide's documented population and metric mappings. It does not execute Power Automate, SharePoint retrieval, expressions, tenant permissions, rendered email or distribution. A separately authorized isolated-runtime test with all external output actions disabled is still required. See [issue #59](https://github.com/mirichard/pm-tools-templates/issues/59).

## Customization Options

### Report Frequency
Change the recurrence trigger to run:
- **Daily**: Monday-Friday at 5:00 PM
- **Bi-weekly**: Every other Friday
- **Monthly**: Last Friday of each month

### Additional Data Sources
Extend the flow to include:
- Budget/financial data from ERP systems
- Customer feedback from support tickets
- Quality metrics from testing tools
- Resource utilization from time tracking

### Conditional Logic Examples

Use project-approved health rules and contemporaneous baseline evidence only. In this instructional slice no such policy is supplied: project health is always "Not assessed — approved health rules not configured". Keep numerical completion separate. If approved rules are added later, test boundaries, missing/stale inputs and documented overrides before enabling health-dependent routing; do not send automated health alerts from this example.

### Multi-Language Support
```json
{
  "variables": {
    "reportLanguage": "en-US",
    "translations": {
      "en-US": {
        "title": "Weekly Project Status Report",
        "progress": "Task count completion",
        "risks": "Open risks (all impacts)"
      },
      "es-ES": {
        "title": "Informe Semanal del Estado del Proyecto",
        "progress": "Tareas completadas (por cantidad)",
        "risks": "Riesgos abiertos (todos los impactos)"
      }
    }
  }
}
```

## Error Handling

### Common Error Scenarios
```json
{
  "errorHandling": {
    "dataSourceUnavailable": {
      "action": "Mark dependent metrics and lists unavailable; retain valid independent metrics",
      "message": "Partial report: [source] unavailable — [reason]. No zero inferred."
    },
    "emailDeliveryFailure": {
      "action": "Retry with backup method",
      "backup": "Save to SharePoint and send Teams notification"
    },
    "permissionDenied": {
      "action": "Alert administrator",
      "notification": "Flow requires additional permissions to access [resource]"
    }
  }
}
```

### Retry Configuration
```json
{
  "retryPolicy": {
    "type": "exponential",
    "count": 3,
    "interval": "PT20S",
    "maximumInterval": "PT1H"
  }
}
```

## Performance Optimization

### Parallel Processing
```json
{
  "parallel": {
    "branches": {
      "tasks": "Get task data",
      "risks": "Get risk data", 
      "issues": "Get issue data",
      "stakeholders": "Get stakeholder emails"
    }
  }
}
```

### Data Caching
```json
{
  "caching": {
    "stakeholderEmails": {
      "duration": "PT24H",
      "key": "stakeholder-emails-cache"
    },
    "projectMetadata": {
      "duration": "PT12H", 
      "key": "project-metadata-cache"
    }
  }
}
```

## Monitoring & Analytics

### Flow Analytics
Track these metrics in Power BI:
- Report generation success rate
- Email delivery rates
- Stakeholder engagement (open rates)
- Data source availability
- Flow execution time

### Success Metrics
The following are illustrative targets, not measured results or support guarantees; approve and measure locally before making claims.
```yaml
KPIs:
  - Flow Success Rate: >95%
  - Report Generation Time: <2 minutes
  - Email Delivery Rate: >98%
  - Stakeholder Satisfaction: >4.0/5.0
```

## Deployment Checklist

### Pre-Deployment
- [ ] Verify all connections are configured
- [ ] Review the approved scope/status and date mappings; verify retrieval completeness and metric quality gates
- [ ] Compare synthetic calculation and rendered outputs against independently calculated fixture expectations, including valid zero, empty, stale, missing, conflicting and truncated sources
- [ ] Test in an authorized isolated environment with output actions disabled; record actual expressions, connector/license/permission evidence and run results (otherwise retain the unvalidated label)
- [ ] Validate email templates render correctly
- [ ] Confirm stakeholder email lists are accurate
- [ ] Set up monitoring dashboards

### Post-Deployment
- [ ] Monitor first week of automated reports
- [ ] Collect stakeholder feedback
- [ ] Review approved scope/date mappings and any approved health rules; do not introduce universal thresholds
- [ ] Document any customizations made
- [ ] Train team on monitoring and maintenance

---

*This walkthrough remains unvalidated instructional material until actual authorized runtime evidence is recorded.*
*Customize the data sources, report format, and distribution lists to match your project needs*
*Regular monitoring and maintenance ensure continued reliability and stakeholder satisfaction*
