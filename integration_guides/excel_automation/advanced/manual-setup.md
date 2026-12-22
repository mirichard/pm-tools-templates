# Manual setup examples

Build these examples manually in a disposable workbook. Review recorded macros before use. No workbook download is required.

## Project Portfolio Dashboard

Create a Projects sheet with columns ID, owner, budget, actual, status. Enter P1, Lee, 6000, 4000, Open and P2, Sam, 4000, 4500, Closed in rows 2–3. In F2 enter `=C2-D2` and fill down. On a summary sheet use `=SUM(Projects!F2:F3)` and `=COUNTIF(Projects!E2:E3,"Open")`. Expect 1500 remaining and one open project. Filter F below zero to identify P2 at 500 over budget. Reject duplicate IDs before aggregation.

## Resource Utilization Dashboard

Group assigned hours by person and week in a PivotTable. Divide by available hours, flag missing or zero capacity for review and flag 42 of 40 hours as 105% allocated.

## Financial Performance Dashboard

Enter budget in B2 and actual cost in C2. Use `=C2-B2` for cost overrun. Confirm 120 against 100 returns 20. Apply the custom format `+0;-0;0` to display +20 and filter positive values for review.

## Project Status Automation

Filter the task table for unfinished items past the report date. Record a macro copying visible rows to a dated status sheet. Check a completed item stays out.

## Task Management Macros

Record sorting a copy of the task table by due date then owner. Run on two tasks in reverse order and check IDs travel with their rows.

## Time Tracking Automation

Subtract start date-time from finish and multiply by 24. Reject reversed intervals. Check 23:00 to 01:00 next day returns two hours.

## Budget Monitoring Macros

Compare actual plus unpaid commitments with the approved ceiling. Record a macro filtering negative headroom. Confirm 80 plus 30 against 100 flags 10.

## Multi Source Data Integration

In Power Query merge costs with the project list by unique project ID using a left join from costs. Review unmatched IDs and reconcile totals before loading.

## Api Data Connectors

Use Get Data from Web with an approved read-only endpoint. Expand the records list into ID and value. Validate pagination against a known count and keep credentials outside the workbook.

## Database Integration Templates

Use Get Data from SQL Server with a read-only view. Select project ID and date, filter the period and compare row counts against the source before refreshing.

## Web Data Extraction

In From Web select a permitted public table. Set column types explicitly and stop refresh if headers change. Compare the first and last rows with the source.

## Automated Report Generation

Record refreshing a PivotTable and setting the print area on a copy. Preview a PDF and verify the reporting date and totals before distribution.

## Kpi Tracking Workbooks

Record numerator and denominator by period. Use `=IF(C2>0,B2/C2,"Review")`. Check 9 of 10 shows 90% and a zero denominator prompts review.

## Variance Analysis Tools

Subtract baseline from forecast for each milestone. Format as days and flag positive delays. June 5 versus June 2 should give three days.

## Trend Analysis Templates

Sort monthly observations by date and chart values against dates. Leave missing periods as gaps. Confirm a change from 25 to 23 slopes down.

## Sharepoint Integration

Use From SharePoint Folder with read access to the approved site. Filter by folder and extension, exclude temporary files and verify the combined row count.

## Teams Integration Macros

Record a macro that updates a summary range in a copy. Review the range before sharing an approved workbook link in a restricted Teams channel. Check viewer access separately.

## Power Bi Integration

Convert the range to a named table. In Power BI Desktop select Excel Workbook and load that table. Reconcile a total and check refresh before publishing.

## Outlook Integration

Prepare recipient, subject and summary columns. Review one fictional row in an unsent Outlook draft. Keep sending manual and exclude confidential detail.
