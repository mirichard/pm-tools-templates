---
title: "Risk Register Template"
methodology: "universal"
complexity: "advanced"
owner: "mirichard"
updated: "2026-12-22"
primary_principles: ["risk-optimization"]
secondary_principles: ["evidence-based-decisions", "stewardship"]
principle_rationale: "Records threats and opportunities with assessed exposure, triggers and accountable responses for continued risk review."
---

# Risk Register Template

[Jump to the risk worksheet](#risk-register)

## When to Use

- When uncertain threats or opportunities need assessment and an accountable response.
- When risk owners must track triggers, response actions, contingency, and residual exposure.

## When NOT to Use

- For recording only events that have already occurred; use the issue log.
- Do not use a completed template or example configuration as proof of fitness for the actual environment. See [Template as substitute for judgment](../../../../../docs/principles/anti-patterns.md#template-judgment).

## Pairs Well With

- [Risk Management Plan Template](../../../../../domains/measurement/project-lifecycle/02-planning/risk-management/risk-management-plan-template.md).
- [Issue Log Template](../../../../../domains/delivery/templates/traditional/Traditional/Templates/issue_log_template.md).

Selection context: Uncertainty domain; universal methodology; advanced complexity. Match the situations above to project phase, risk, team size, and industry using the [decision-engine context model](../../../../../meta/architecture-research/800-801-context-assessment-model.md).

## Event-driven governance handoff

Use the [event catalog and response process](../../../../../docs/governance/event-driven-controls.md) for exceptions between scheduled reviews; retain the approved reporting cadence and mandatory gates. Record occurrence/event ID, detected time, source/as-of date, condition and baseline version, owner/backup/authority, acknowledgement and response-plan deadlines, next update, linked records and closure evidence.

Link a materialized high/critical risk or contingency condition to E03 and an issue record. Record verified response effectiveness and residual exposure here; event closure alone does not lower risk ratings or governance controls.

Use the [alert, escalation and closure notifications](../../../../../docs/governance/event-notifications.md). Missed response deadlines escalate to the backup/next authority; notification or silence never constitutes approval.


## Governance scaling recommendations

Use the [risk-based governance framework](../../../../../docs/governance/risk-based-scaling.md) to assess **technical, schedule, budget, organizational and compliance** exposure. Record each as low, medium, high or unknown, with risk IDs, dated evidence, current controls, an owner and next review.

- **Low:** combine evidence where the effective tier permits; retain weekly updates and required sponsor/acceptance gates.
- **Medium:** add dependency/contingency and change-impact evidence, weekly risk review and at least fortnightly sponsor review.
- **High or unknown:** use Rigorous controls, formal risk/control reporting and assurance at affected gates; assign evidence-gap owners and dates for unknowns.

Use the highest exposure, retaining higher context, size, team and policy floors; confirmed regulatory context remains Rigorous. Map local assessment scores to the approved exposure definitions with a rationale; do not average unlike scores. Reduce controls only after verified response effectiveness and sponsor/control-owner approval. Mandatory controls remain in force.

**Scaling decision:** [Five ratings and evidence; assessed/effective risk; tier and policy floor; affected artifacts/cadence; approval and effective date; next review].


## Purpose/Overview
Track uncertain events that could harm or benefit an objective. Keep the baseline assessment alongside the latest evidence so a reviewer can see what changed.

## Usage Instructions

1. Set a review horizon and objective. Give each event a unique ID and use it in both tables. Record the condition, potential consequence and category.
2. Select **Threat** for harm or **Opportunity** for benefit. Use separate linked rows if an event could do both. Rank initial probability and impact using the scales below.
3. Select a response strategy. For threats, avoid the cause, mitigate likelihood or harm, transfer agreed exposure to another party, or accept and monitor. For opportunities, exploit by securing the benefit, enhance its likelihood or size, share with a partner, or accept and monitor.
4. Name one accountable risk owner. Enter their planned action and deadline, then define a measurable trigger and the immediate response, responsible person and time limit.
5. Review with the team at least weekly and after a trigger. Record dated evidence, assumptions, residual ranks, next review date and next action. Report material changes through approved channels.

## Project Information
- **Project Name**: [Project Name]
- **Date**: [Date]
- **Risk Manager**: [Name]
- **Scale and initial assessment date**: [Local 1–9 or approved scale, version and date]
- **Objective and horizon**: [Outcome and end date]

## Risk Register

The worksheet uses local ranks of 1–3. If the approved plan differs, keep the original and create a separate assessment using the same ID and dated evidence. Re-rate each dimension against that plan. Never transfer raw scores across scales. Use the [status report](../../04-monitoring-control/progress-tracking/status-report-template.md) to show each trend on its own scale.

| ID | Type | Risk Description | Category | Probability | Impact | Risk Score | Response Strategy | Owner | Action and deadline | Status |
|----|------|------------------|----------|-------------|--------|------------|-------------------|-------|---------------------|--------|
| [ID] | [Threat or Opportunity] | [Event and consequence] | [Category] | [H/M/L] | [H/M/L] | [P × I] | [Strategy] | [Accountable person] | [Task and due date] | [Open/Closed] |

### Response and residual exposure

Use the same ID as above. Reassess the remaining threat or potential gain only after checking response effectiveness. Record unknown if evidence is insufficient. A planned response alone never changes a score.

| ID | Trigger | Contingency and owner | Residual exposure (P × I) | Evidence and review date |
|----|---------|-----------------------|---------------------------|--------------------------|
| [ID] | [Condition and threshold] | [Action, owner, deadline] | [Ranks and score, or unknown] | [Dated evidence, reasoning, next review and action] |

#### Fictional example — West branch equipment booking pilot

Risk manager Morgan opened the register on 2026-12-10 to protect the launch and reduce staff setup time through 2027-01-08. For this pilot, a schedule effect under 30 minutes is minor, from 30 through 60 minutes is moderate and over 60 minutes is major. Comparable trials inform estimates but small samples limit confidence.

- R001. Two of five import rehearsals failed (40%, M). Manual recovery took two hours (H). Local M × H = 6/9.
  - For comparison only, assume a 16-hour schedule. Under the linked plan, 40% is Low and 2/16 = 12.5% is High. Low × High = 8/25, Medium. The risk owner prepares a basic response plan within two weeks. If the schedule denominator is missing or zero, mark percentage impact and the plan score unknown and request the baseline.
- R002. One of five pilot teams could reuse the booking layout (20%, L). Reuse saved 45 minutes of setup (M).

| ID | Type | Risk Description | Category | Probability | Impact | Risk Score | Response Strategy | Owner | Action and deadline | Status |
|----|------|------------------|----------|-------------|--------|------------|-------------------|-------|---------------------|--------|
| R001 | Threat | Final booking import fails and delays launch | Technical | M | H | 6 | Mitigate | Morgan | Validate rows and rehearse rollback by 2026-12-16 | Open |
| R002 | Opportunity | Another team can reuse the layout and save setup time | Project | L | M | 2 | Enhance | Sam | Publish a configurable layout by 2026-12-16 | Open |

| ID | Trigger | Contingency and owner | Residual exposure (P × I) | Evidence and review date |
|----|---------|-----------------------|---------------------------|--------------------------|
| R001 | Any rejected row in the final import | Morgan stops cutover immediately, restores the previous list within one hour and opens an issue | L × M = 2 | 2026-12-17 rehearsal log, five successful validated imports suggest low likelihood and a 45-minute restore limits delay to moderate. Review 2026-12-24 and retest the fallback. |
| R002 | A team confirms all required fields match | Sam enables the layout within one business day and logs setup time | M × M = 4 | 2026-12-17 trial log, three of five teams reused the configurable layout (60%, M) and saved 45 minutes each (M). Review 2026-12-24 and verify the next team's field mapping. |

## Risk Categories
- **Technical Risks**: Technology, integration, performance
- **Business Risks**: Requirements, stakeholder, funding
- **External Risks**: Regulatory, market, vendor
- **Project Risks**: Schedule, resource, scope

## Risk Assessment Scale
### Probability
Define an assessment horizon and calibrate these illustrative bands with the team:
- **High (H = 3)**: greater than 70% through 100%
- **Medium (M = 2)**: greater than 30% through 70%
- **Low (L = 1)**: 0% through 30%

Record the evidence or uncertainty behind each estimate. Score = probability rank × impact rank (1–9); this is ordinal prioritization, not a monetary loss estimate. Higher scores call for closer attention within each type. Never offset threats with opportunities. Agree escalation thresholds and record override reasons.

### Impact

Rank the magnitude of **harm** for threats and **benefit** for opportunities against the same objective. Agree boundaries before scoring.

- **High (H = 3)**: Major impact to scope, schedule, budget
- **Medium (M = 2)**: Moderate change to an objective
- **Low (L = 1)**: Minor impact, minimal effect

---
*Adapt the register to the approved risk management plan.*

