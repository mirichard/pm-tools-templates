---
title: "Sprint Planning Template"
methodology: "agile"
complexity: "intermediate"
owner: "mirichard"
updated: "2026-12-22"
---

# Sprint Planning Template

For the [canonical Sprint Planning Template](../../../domains/delivery/templates/agile/sprint_planning_template.md), open the editable worksheet with a complete worked example. Use this shorter agenda to facilitate the meeting.

## Executive Summary
The Scrum Team defines a Sprint Goal during planning. Developers commit to that goal and own the Sprint Backlog. Selected work is a forecast. Developers adapt the plan daily and negotiate scope with the Product Owner as needed while protecting the goal and quality.

Use the agenda, readiness prompts, estimation techniques and tracking tools as optional local practices. See the [Scrum Guide](https://scrumguides.org/scrum-guide.html).

## Sprint Planning Overview
**Sprint Number:** [Sprint X]
**Sprint Duration:** [2 weeks / 3 weeks / 4 weeks]
**Sprint Start Date:** [Date]
**Sprint End Date:** [Date]
**Planning Meeting Date:** [Date and time]
**Team Capacity:** [Total available project hours]

## Pre-Planning Preparation

### Product Backlog Readiness
**Backlog Refinement Status:**
- [ ] Product backlog prioritized by Product Owner
- [ ] Top stories estimated and refined
- [ ] Acceptance criteria defined for priority items
- [ ] Dependencies identified and documented
- [ ] If used, discuss any gaps in the local Definition of Ready

**Story Readiness Checklist:**
- [ ] User stories follow INVEST criteria (Independent, Negotiable, Valuable, Estimable, Small, Testable)
- [ ] Acceptance criteria clearly defined
- [ ] If used, story points estimated by Developers
- [ ] Business value/priority assigned
- [ ] Dependencies documented

### Team Capacity Planning
**Team Member Availability**

Subtract absences from working days first. Apply the project allocation to the remaining hours only once. Deduct routine overhead separately if the allocation does not already account for it. Record each person's estimates using the blank row.

| Team member | Role | Available days | Hours per day | Project allocation | Available project hours |
|-------------|------|----------------|---------------|--------------------|-------------------------|
| [Name] | [Role] | [Days] | [Hours] | [Percent] | [Days × hours × allocation] |

**Fictional example** for ten working days. The allocations include routine overhead.

| Team member | Role | Available days | Hours per day | Project allocation | Available project hours |
|-------------|------|----------------|---------------|--------------------|-------------------------|
| Lee | Developer | 8 | 8 | 80% | 51.2 |
| Ren | Tester | 8 | 8 | 100% | 64 |
| Kim | Designer | 6 | 8 | 60% | 28.8 |

Total capacity is 51.2 + 64 + 28.8 = 144 hours. Compare the sum of task estimates with this total and check each person's availability. If the team uses points, compare the selected points with historical team results separately.

**Capacity Considerations:**
- [ ] Team member vacation/time off
- [ ] Training or conference attendance
- [ ] Support duties or production issues
- [ ] Other project commitments
- [ ] Historical velocity considerations

### Sprint Goal Definition
**Sprint Goal Framework:**
**Primary Objective:** [High-level goal for the sprint]
**Success Criteria:** [How we'll know the goal is achieved]
**Business Value:** [Why this goal matters to stakeholders]
**Risks:** [Potential obstacles to achieving the goal]

**Example Sprint Goals:**
- "Implement user authentication feature to enable secure user login"
- "Complete payment processing integration to support e-commerce transactions"
- "Enhance search functionality to improve user experience and findability"

## Sprint Planning Meeting Structure

The illustrative agenda takes 195–285 minutes before breaks. Shorten it as needed. Scrum allows at most eight hours for a one-month Sprint. Shorter Sprints usually need less time.

<a id="part-1-what-to-build-1-2-hours"></a>

### Part 1: What to Build (90–120 minutes)
**Agenda Items:**
1. **Review Sprint Goal** (15 minutes)
   - Product Owner presents proposed sprint goal
   - Team discusses feasibility and alignment
   - Finalize sprint goal commitment

2. **Product Backlog Review** (45-60 minutes)
   - Product Owner explains top priority stories
   - Team asks clarifying questions
   - Review acceptance criteria and business value
   - Identify potential risks or dependencies

3. **Initial Story Selection** (30-45 minutes)
   - Developers select stories in discussion with the Product Owner that align with sprint goal
   - Sum the relative sizes of selected items if used
   - Verify selection fits team capacity
   - Identify any missing requirements

**Part 1 Outputs:**
- [ ] Confirmed sprint goal
- [ ] Initial list of sprint backlog items
- [ ] Clarified requirements and acceptance criteria
- [ ] Identified risks and dependencies

<a id="part-2-how-to-build-1-2-hours"></a>

### Part 2: How to Build (105–165 minutes)
**Agenda Items:**
1. **Task Breakdown** (60-90 minutes)
   - Break down each story into specific tasks
   - Estimate task effort in hours
   - Identify task dependencies
   - Developers decide how to organize the work

2. **Technical Planning** (30-45 minutes)
   - Review technical approach for complex stories
   - Identify architecture or design decisions needed
   - Plan integration points and testing strategy
   - Discuss any technical risks or unknowns

3. **Final Capacity Check** (15-30 minutes)
   - Sum up all task estimates
   - Compare against team capacity
   - Adjust scope if necessary
   - Confirm commitment to the Sprint Goal

**Part 2 Outputs:**
- [ ] Detailed task breakdown for each story
- [ ] Task estimates and assignments
- [ ] Technical approach documented
- [ ] Adaptable Sprint Backlog with the goal, selected work and delivery plan

## Sprint Backlog Creation

### Story Selection Criteria
**Story Prioritization Factors:**
- [ ] **Business Value:** Impact on users and business goals
- [ ] **Sprint Goal Alignment:** Contribution to overall sprint objective
- [ ] **Dependencies:** Stories that unblock future work
- [ ] **Risk Level:** Balance of high-risk and low-risk items
- [ ] **Team Expertise:** Match stories to team skills and interests

### Sprint Backlog Format
**Story Template:**
```
Story: [User story title]
As a [user type], I want [functionality] so that [benefit]

Acceptance Criteria:
- [ ] [Specific testable criteria 1]
- [ ] [Specific testable criteria 2]
- [ ] [Specific testable criteria 3]

Story Points: [X points]
Priority: [High/Medium/Low]
Dependencies: [Other stories or external dependencies]

Tasks:
- [ ] [Task 1] - [X hours] - [Assigned to]
- [ ] [Task 2] - [X hours] - [Assigned to]
- [ ] [Task 3] - [X hours] - [Assigned to]
```

### Commitment and Risk Management
**Sprint Goal and forecast:**
- [ ] **Commitment:** [Sprint Goal]
- [ ] **Total Story Points:** [Selected points if used]
- [ ] **Team Capacity:** [Estimated hours against available hours]
- [ ] **Forecast Confidence:** [High/Medium/Low]
- [ ] **Additional work supporting the goal:** [Optional items if ahead of schedule]

**Risk Assessment:**
| Risk | Probability | Impact | Mitigation Plan |
|------|-------------|--------|-----------------|
| [Technical complexity higher than estimated] | [Medium] | [High] | [Pair programming, spike research] |
| [External dependency delays] | [Low] | [Medium] | [Early communication, backup plan] |
| [Team member unavailability] | [Low] | [Medium] | [Cross-training, task redistribution] |

## Sprint Execution Planning

### Daily Scrum Preparation
**Optional prompts for Developers to inspect progress toward the Sprint Goal and adapt the plan**
- What did I complete yesterday?
- What will I work on today?
- What impediments are blocking my progress?

**Tracking Mechanisms:**
- [ ] **Sprint Burndown Chart:** Track story points/hours remaining
- [ ] **Task Board:** Visual representation of work in progress
- [ ] **Impediment Log:** Document and track blockers
- [ ] **Sprint Goal Progress:** Regular assessment of goal achievement

### Definition of Done
The product Definition of Done governs the Increment. Retain organizational minimum standards. Incomplete work returns to the Product Backlog for future consideration.

**Example quality checks:**
- [ ] Code completed and peer reviewed
- [ ] Unit tests written and passing
- [ ] Integration tests passing
- [ ] Acceptance criteria validated
- [ ] Documentation updated
- [ ] Code merged to main branch

- [ ] No critical defects in the Increment

**Separate review preparation:**
- [ ] Identify completed and unfinished work
- [ ] Assess the Sprint Goal against evidence
- [ ] Gather Product Owner feedback and record any separate local approvals where required
- [ ] Demo prepared for sprint review

## Sprint Planning Outputs

### Key Deliverables
**Planning Artifacts:**
- [ ] **Sprint Goal:** Clear, achievable objective
- [ ] **Sprint Backlog:** Sprint Goal, selected items and an adaptable plan
- [ ] **Capacity Plan:** Team availability and workload
- [ ] **Risk Register:** Identified risks and mitigation plans
- [ ] **Definition of Done:** Completion criteria

### Communication Plan
**Stakeholder Communication:**
- [ ] Sprint goal shared with stakeholders
- [ ] Sprint backlog visible to organization
- [ ] Progress reporting mechanism established
- [ ] Demo preparation scheduled
- [ ] Retrospective planning initiated

### Success Metrics
**Sprint Planning Effectiveness:**
- [ ] **Planning Time:** Completed within the agreed timebox
- [ ] **Team Buy-in:** Shared understanding of the Sprint Goal
- [ ] **Scope Accuracy:** Actual vs. planned story completion
- [ ] **Goal Achievement:** Sprint goal met at sprint end
- [ ] **Stakeholder Satisfaction:** Value delivered meets expectations

## Common Sprint Planning Challenges

### Overcommitment
**Problem:** Forecast exceeds available capacity
**Solutions:**
- Use historical velocity data for capacity planning
- Include buffer time for unexpected issues
- Focus on sprint goal rather than maximizing story points
- Renegotiate scope with the Product Owner if work changes

### Unclear Requirements
**Problem:** Stories lack sufficient detail for estimation and execution
**Solutions:**
- Consider optional Definition of Ready criteria if helpful
- Conduct backlog refinement sessions before planning
- Involve Product Owner in clarifying requirements
- Break down large stories into smaller, clearer pieces

### Technical Debt Impact
**Problem:** Technical debt slows development velocity
**Solutions:**
- Allocate capacity percentage to technical debt stories
- Include refactoring tasks in story estimates
- Track technical debt and communicate impact to stakeholders
- Balance feature development with technical improvements

### Dependency Management
**Problem:** External dependencies block sprint progress
**Solutions:**
- Identify dependencies during planning
- Communicate with external teams early
- Plan alternative stories as backup options
- Track dependency status in daily standups

## Continuous Improvement

### Sprint Planning Retrospective
**Evaluation Questions:**
- Was our sprint planning effective?
- Did we accurately estimate our capacity?
- Were requirements clear enough for execution?
- What would we do differently next planning session?

**Improvement Actions:**
- [ ] Adjust planning process based on team feedback
- [ ] Refine estimation techniques
- [ ] Improve backlog refinement practices
- [ ] Enhance communication with Product Owner

### Planning Maturity Assessment
**Maturity Indicators:**
- Planning consistently completed within time box
- High accuracy in scope prediction
- Team confidence in the forecast
- Timely scope adjustments that protect the Sprint Goal
- Consistent achievement of sprint goals

---
Related Resources:
- [Product Backlog Management](../../../domains/uncertainty/role-based-toolkits/product-owner/backlog-management-template.md)
- [Sprint planning agenda](../../../role-based-toolkits/scrum-master/agile-ceremonies/sprint-planning-template.md)
- [Sprint Review Template](../../../role-based-toolkits/scrum-master/agile-ceremonies/sprint-review-template.md)
- [Sprint Retrospective Template](../../../role-based-toolkits/scrum-master/agile-ceremonies/sprint-retrospective-template.md)
