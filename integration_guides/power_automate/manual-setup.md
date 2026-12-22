# Manual setup examples

These are manual flow designs. No import package is supplied. Use fictional data and Compose for test outputs. Before enabling a connector, restrict access to the required records and confirm the recipient and retry rules.

## Milestone Alert System

Use a daily recurrence in the project time zone. Read milestones with ID, due date, owner, completion and last alert key. Skip completed rows. Route missing dates or owners to review. For due dates from today through three days ahead, compose an alert with ID, due date and owner. Key it by ID and due date. Skip previously notified keys, serialize runs and store the key after success. Review uncertain delivery before retry. With June 1 as today, M1 due June 3 produces one draft, M2 due June 5 and completed M3 produce none. Repeating with M1 already logged produces none.

## Stakeholder Dashboard Updates

On approved status change, update the dashboard row by project ID and version. Ignore older versions. Replay version 2 after version 3 and confirm no change.

## Executive Summary Generator

Each Friday group approved updates by project and compose a summary of exceptions and decisions. Show missing updates explicitly. Verify two projects and one missing report.

## Stakeholder Notification System

On decision approval, look up the permitted audience by decision scope. Hold an unknown group for review. Compose one notice per decision and recipient.

## Task Assignment Notifications

On assignee change compare old and new owner IDs. Compose a task link for the new owner only. A title edit must produce nothing.

## Meeting Reminder Automation

Every hour list meetings starting in the next hour. Exclude cancelled events and key reminders by occurrence. Check two recurring dates separately.

## Document Approval Flow

On submission request approval from the document owner for the exact version. Record response and time. Require review again if that version changes.

## Change Request Automation

On a new change request route by delegated cost limit. Escalate amounts above the limit and missing authority. Keep the baseline unchanged until approval.

## Quality Gate Approvals

On stage review collect required evidence links. Hold missing evidence. Request a decision from the gate owner and advance only after recorded approval.

## Deliverable Review Process

When a deliverable enters review send the acceptance criteria to the designated reviewer. Return rejected work with comments. Test a resubmitted revision.

## Meeting Scheduling Automation

On meeting request intersect required attendees’ availability within working hours. Propose a slot for confirmation. If none overlap return alternatives.

## Resource Booking Flow

On booking request check the resource calendar for overlap and recheck before reservation. Route competing requests to review. Test two requests for the same slot.

## Calendar Integration Sync

On event change update the destination by source event ID. Ignore changes originating at the destination and verify a replay creates no duplicate.

## Availability Checker

On a proposed date range compare free intervals with requested duration. Return free times only. Confirm a 30-minute gap fails a 45-minute request.

## Time Tracking Automation

On time entry approval aggregate by person and week using unique entry IDs. Exclude pending entries and reconcile the total after a replay.

## Budget Monitoring Flow

After cost updates calculate budget less paid and unpaid commitments. Flag negative balances. Verify 10000 less 4000 and 3000 leaves 3000.

## Performance Metrics Collection

Each week collect completed and planned counts by project. Store the period and source. Flag a missing denominator and confirm 8 of 10 gives 80%.

## Risk Register Updates

On approved reassessment update by risk ID, retaining prior rating, scale, evidence and date. Route changed scales for review. Verify a second update preserves history.
