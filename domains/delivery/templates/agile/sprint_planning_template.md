---
title: "Sprint Planning Template"
methodology: "agile"
complexity: "intermediate"
owner: "mirichard"
updated: "2026-12-22"
primary_principles: ["collaborative-leadership", "adaptability"]
secondary_principles: ["value-focus"]
principle_rationale: "Helps a Scrum team agree a Sprint Goal and feasible work using developer capacity, dependencies and acceptance expectations."
---

# SPRINT PLANNING

## When to Use

- At sprint planning when a Scrum team agrees a Sprint Goal and feasible work.
- When developers need capacity, dependencies, and acceptance expectations to form a plan.

## When NOT to Use

- To convert estimated capacity into a mandatory individual productivity target.
- Do not impose enterprise coordination or approval layers where team size and risk do not justify them. See [Maximum governance](../../../../docs/principles/anti-patterns.md#maximum-governance).

## Pairs Well With

- [Product Backlog Template](../../../../domains/delivery/templates/agile/product_backlog_template.md).
- [User Story Template](../../../../domains/uncertainty/role-based-toolkits/product-owner/user-story-template.md).

Selection context: Delivery domain; agile methodology; intermediate complexity. Match the situations above to project phase, risk, team size, and industry using the [decision-engine context model](../../../../meta/architecture-research/800-801-context-assessment-model.md).

## Scrum tailoring

These worksheets and suggested agendas are optional practices. In Scrum, the Developers own the plan for delivering the Sprint Goal; selected work is a forecast that can be adapted. A Definition of Ready and story points are optional team practices. Use the product Definition of Done consistently, and treat the Sprint Review as inspection and adaptation rather than a release-approval gate. See the [Scrum Guide](https://scrumguides.org/scrum-guide.html).


## Document Information

Copy this blank worksheet for each Sprint. Duplicate the capacity and selection rows as needed. Sections 2–10 illustrate the same fields with a fictional portal project. Replace the example values before use.

| Field | Planning record |
|-------|-----------------|
| Product and Sprint | [Name, number, dates and duration] |
| People | [Developers, Product Owner and Scrum Master] |
| Sprint Goal | [Single outcome and evidence of success] |
| Capacity | [Total available hours × focus factor = adjusted hours] |
| Forecast | [Selected points, historical comparison, estimated hours and remaining capacity] |
| Adaptation | [When to revisit scope and how to protect the goal] |
| Local practices | [Readiness or sign-off if applicable] |
| Last updated | [Date] |

| Team Member | Role | Days Available | Hours/Day | Total Hours | Notes |
|-------------|------|----------------|-----------|-------------|-------|
| [Name] | [Skill] | [Days] | [Hours] | [Days × hours] | [Absences] |

| ID | User Story | Acceptance Criteria | Story Points | Priority | Dependencies | Notes |
|----|------------|---------------------|--------------|----------|--------------|-------|
| [ID] | [Need] | [Observable result] | [Estimate] | [Order] | [Prerequisites] | [Plan] |

| ID | Work including tests and review | Estimated hours |
|----|---------------------------------|-----------------|
| [ID] | [Approach] | [Hours] |

## Document Purpose
*This Sprint Planning document captures the outcomes of the Sprint Planning meeting for Sprint [X]. It outlines the Sprint Goal, selected Product Backlog Items (PBIs), capacity planning, and the resulting Sprint Backlog with task breakdowns. This document serves as a reference for the Scrum Team throughout the Sprint and provides transparency to stakeholders on what the team is working on.*

---

## Table of Contents
1. [Sprint Planning Meeting Structure](#1-sprint-planning-meeting-structure)
2. [Sprint Goal](#2-sprint-goal)
3. [Capacity Planning](#3-capacity-planning)
4. [Sprint Backlog Creation](#4-sprint-backlog-creation)
5. [Task Breakdown Structure](#5-task-breakdown-structure)
6. [Sprint Planning Checklist](#6-sprint-planning-checklist)
7. [Example Sprint Backlog](#7-example-sprint-backlog)
8. [Definition of Done](#8-definition-of-done)
9. [Sprint Commitment](#9-sprint-commitment)

---

## 1. Sprint Planning Meeting Structure

### 1.1 Meeting Logistics
- **Date and Time:** *[YYYY-MM-DD, HH:MM - HH:MM]*
- **Location:** *[Meeting Room / Virtual Platform]*
- **Participants:** *[List team members present]*
- **Duration:** *[At most eight hours for a one-month Sprint, usually shorter for shorter Sprints]*

### 1.2 Suggested two-part agenda

#### Part 1: Why and what
Led by the Product Owner, this part focuses on selecting Product Backlog Items (PBIs) for the Sprint:

1. **Review Product Backlog**: Product Owner presents the highest priority items
2. **Discuss and Clarify**: Developers ask questions to understand requirements
3. **Define Sprint Goal**: Collaborative formulation of a clear, focused goal
4. **Select PBIs**: Developers select items in discussion with the Product Owner that align with the goal and can be completed within the Sprint
5. **Check the forecast**: Developers discuss assumptions with the Product Owner

#### Part 2: How
Led by the Developers, this part focuses on how the work will be accomplished:

1. **Task Breakdown**: Team breaks down PBIs into tasks
2. **Effort Estimation**: Team estimates effort for each task
3. **Capacity Check**: Compare effort to available capacity
4. **Dependency Identification**: Identify dependencies and sequencing
5. **Volunteer for Tasks**: Team members self-select initial tasks
6. **Confirm the plan**: Developers commit to the Sprint Goal and identify the first steps

### 1.3 Meeting Facilitation Tips (For Scrum Master)

- Keep the meeting timeboxed and focused
- Ensure all team members participate
- Address impediments that arise during planning
- Capture action items and decisions
- Help the team form a realistic forecast
- Allow enough design discussion to start work
- Keep the focus on the Sprint Goal
- Use visual tools to maintain engagement

---

## 2. Sprint Goal

### 2.1 Sprint Goal Definition
*A concise statement that provides focus and direction for the Sprint. It should be specific, measurable, and achievable within the Sprint timebox.*

### 2.2 Characteristics of Good Sprint Goals

- **Focused**: Addresses a specific business need or value
- **Concise**: Can be easily remembered and communicated
- **Inspirational**: Motivates the team
- **Independent**: Not contingent on work outside the Sprint
- **Measurable**: Success can be objectively determined
- **Achievable**: Realistic within the Sprint timebox

### 2.3 Sprint Goal Creation Process

1. Product Owner proposes initial goal based on business priorities
2. Team discusses and refines the goal
3. Team confirms the goal is achievable within the Sprint
4. Team and Product Owner agree on final wording

### 2.4 Sprint Goal Example

*Fictional Sprint 5: Give visitors secure self-service access to the customer portal. Demonstrate registration, login, logout and password recovery in staging.*

---

## 3. Capacity Planning

### 3.1 Team Capacity Calculation

| Team Member | Role | Days Available | Hours/Day | Total Hours | Notes |
|-------------|------|----------------|-----------|-------------|-------|
| *Alex Smith* | *Frontend Developer* | *8* | *6* | *48* | *Two days of leave* |
| *Jamie Jones* | *Backend Developer* | *10* | *6* | *60* | *Full availability* |
| *Riley Green* | *QA Engineer* | *7* | *6* | *42* | *Three training days* |
| *Casey Brown* | *UX Designer* | *5* | *4* | *20* | *Five half days* |
| **TOTAL** | | | | **170** | |

### 3.2 Capacity Adjustments

- **Standard Availability**: The Sprint spans 10 working days. Hours per day reflect project allocation before routine interruptions
- **Focus Factor**: 80% (accounts for meetings, emails, interruptions)
- **Adjusted Team Capacity**: 170 hours × 80% = 136 hours

### 3.3 Historical Velocity

| Sprint | Story Points Completed |
|--------|------------------------|
| Sprint 1 | 24 |
| Sprint 2 | 28 |
| Sprint 3 | 22 |
| Sprint 4 | 26 |
| **Average** | **25** |

### 3.4 Sprint Capacity Planning Notes

Developers forecast 23 points for Sprint 5, two below the four-Sprint average of 25. Section 7 estimates 128 hours against 136 available, leaving 8 hours for integration uncertainty. Points describe relative size. Hours check feasibility independently.

---

## 4. Sprint Backlog Creation

### 4.1 Selection Criteria
When selecting PBIs for the Sprint, consider:

- Alignment with Sprint Goal
- Item priority in the Product Backlog
- Dependencies and technical constraints
- Team capacity
- Optional readiness criteria if the team uses them
- Balance of work types (features, bugs, technical debt)

### 4.2 Selected PBIs

| ID | User Story | Acceptance Criteria | Story Points | Priority | Dependencies | Notes |
|----|------------|---------------------|--------------|----------|--------------|-------|
| *US-101* | *As a visitor, I want to create an account so that I can access the system* | *1. Email validation 2. Password requirements 3. Confirmation email 4. Approved privacy notice displayed* | *5* | *Critical* | *None* | *Frontend and backend work required* |
| *US-102* | *As a user, I want to log in with my credentials so that I can access my account* | *1. Email/password login 2. Error handling 3. Remember me option 4. Logout functionality* | *3* | *Critical* | *US-101* | *Session management included* |
| *US-103* | *As a user, I want to reset my password if I forget it so that I can regain access to my account* | *1. Email reset flow 2. Secure token generation 3. Password update form 4. Notification of change* | *3* | *High* | *US-101* | *Security review required* |
| *US-104* | *As a user, I want to edit my profile information so that my account details stay up to date* | *1. Edit form with validation 2. Profile picture upload 3. Email change verification 4. Save confirmation* | *5* | *Medium* | *US-102* | *S3 integration for images* |
| *TECH-015* | *Refactor authentication service to improve security* | *1. Implement password hashing 2. Add rate limiting 3. Update unit tests 4. Documentation* | *5* | *High* | *None* | *Technical debt item* |
| *BUG-042* | *Password requirements not clearly displayed during registration* | *1. Requirements displayed 2. Real-time validation 3. Consistent across devices* | *2* | *Medium* | *None* | *UX improvement* |
| **TOTAL** | | | **23** | | | |

### 4.3 PBIs Not Selected (Considered but Deferred)

| ID | User Story | Story Points | Priority | Reason for Deferral |
|----|------------|--------------|----------|---------------------|
| *US-105* | *As a user, I want to delete my account so that I can remove my data from the system* | *5* | *Low* | *Does not align with sprint goal, lower priority* |
| *BUG-043* | *UI layout issues on ultrawide monitors* | *3* | *Low* | *Limited user impact, lower priority* |

---

## 5. Task Breakdown Structure

### 5.1 Task Breakdown Guidelines

- Break down PBIs into tasks of one day or less where practical
- Include all work required to meet the Definition of Done
- Include testing, documentation, and review tasks
- Be specific enough to track progress daily
- Consider dependencies between tasks
- Identify tasks that can be worked on in parallel
- Include setup, research, and integration tasks

### 5.2 Common Task Categories

- **Development Tasks**: Coding, implementation, configuration
- **Design Tasks**: UX design, UI implementation, mockups
- **Testing Tasks**: Unit tests, integration tests, user acceptance tests
- **Documentation Tasks**: Code documentation, user guides, API docs
- **Review Tasks**: Code reviews, design reviews, security reviews
- **Infrastructure Tasks**: Environment setup, deployment, CI/CD
- **Research Tasks**: Spikes, prototypes, evaluations

### 5.3 Task Template

```
Task ID: [PBI-ID]-[Sequential Number]
Task Name: [Descriptive Name]
Description: [Detailed description of work to be done]
Estimated Hours: [X hours]
Assigned To: [Team Member or "Unassigned"]
Dependencies: [List of task IDs this task depends on]
Task completion: [Task checks supporting the product Definition of Done]
```

---

## 6. Sprint Planning Checklist

### 6.1 Pre-Planning Checklist (For Scrum Master)

- [ ] Product Backlog is refined and prioritized
- [ ] If used, review local readiness criteria for the highest ordered PBIs
- [ ] Product Owner is prepared to discuss priorities and answer questions
- [ ] Team members are available for the entire meeting
- [ ] Previous sprint's metrics and lessons learned are available
- [ ] Meeting space and tools are prepared and working
- [ ] Any pre-reading materials have been shared with the team

### 6.2 During Planning Checklist

- [ ] Timebox is respected (max 8 hours for a one-month Sprint)
- [ ] Sprint Goal is clearly defined and agreed upon
- [ ] Team capacity is calculated and considered
- [ ] PBIs selected align with Sprint Goal
- [ ] If the team uses a Definition of Ready, discuss gaps and how to handle them
- [ ] PBIs are broken down into tasks
- [ ] Dependencies are identified and addressed
- [ ] Developers check the forecast against capacity and commit to the Sprint Goal
- [ ] Developers choose initial tasks

### 6.3 Post-Planning Checklist

- [ ] Sprint Backlog is visible to all stakeholders
- [ ] Sprint Goal is communicated to stakeholders
- [ ] Any impediments identified during planning are logged
- [ ] Team is clear on next steps and initial focus
- [ ] Sprint Planning outcomes are documented
- [ ] Sprint board/tool is updated with all tasks
- [ ] First Daily Scrum is scheduled

---

## 7. Example Sprint Backlog

The fictional plan below includes all selected items. Use the first breakdown as a model for refining later tasks as more becomes known.

### User Story: US-101 - User Registration

**Story**: As a visitor, I want to create an account so that I can access the system

**Story Points**: 5

**Tasks**:

| Task ID | Task Description | Estimated Hours | Assigned To | Dependencies | Status |
|---------|-----------------|----------------|------------|--------------|--------|
| US-101-1 | Design registration form UI and workflow | 4 | Casey | None | To Do |
| US-101-2 | Create API endpoint for user registration | 6 | Jamie | None | To Do |
| US-101-3 | Implement front-end registration form | 8 | Alex | US-101-1 | To Do |
| US-101-4 | Implement email validation and confirmation | 6 | Jamie | US-101-2 | To Do |
| US-101-5 | Implement password strength requirements | 4 | Alex | US-101-3 | To Do |
| US-101-6 | Display approved privacy notice | 4 | Jamie | US-101-2 | To Do |
| US-101-7 | Write unit tests for registration API | 3 | Jamie | US-101-2, US-101-4, US-101-6 | To Do |
| US-101-8 | Write front-end tests for registration | 3 | Alex | US-101-3, US-101-5 | To Do |
| US-101-9 | Perform integration testing | 4 | Riley | All US-101 development tasks | To Do |
| US-101-10 | Update user documentation | 2 | Riley | US-101-9 | To Do |

Total Estimated Hours: 44

### Forecast by selected item

| ID | Work including tests and review | Estimated hours |
|----|---------------------------------|-----------------|
| US-101 | Registration tasks detailed above | 44 |
| US-102 | Login, persistence and logout checks | 16 |
| US-103 | Reset flow and notification verification | 16 |
| US-104 | Profile editing and upload checks | 24 |
| TECH-015 | Hashing, throttling and regression tests | 20 |
| BUG-042 | Password guidance and device checks | 8 |
| **TOTAL** | Count US-101 only once | **128** |

---

## 8. Definition of Done

*The Definition of Done is the shared understanding of what it means for work to be complete. All items in the Sprint Backlog must meet this definition to be considered done.*

### 8.1 Global Definition of Done (All PBIs)

The following fictional product checks illustrate a local standard. Retain applicable organizational minimums.

- [ ] Code written and peer-reviewed (using pull request process)
- [ ] All acceptance criteria met and verified
- [ ] Unit tests written and passing
- [ ] Integration tests written and passing
- [ ] UI/UX review completed (for front-end changes)
- [ ] Documentation updated
- [ ] Code merged to the main/development branch
- [ ] Build pipeline passes
- [ ] Deployed to staging environment
- [ ] Tested in staging environment
- [ ] Performance testing completed (if applicable)
- [ ] Security requirements met and verified
- [ ] Accessibility requirements met (WCAG 2.1 AA compliance)
- [ ] No known defects (or all identified defects documented and prioritized)
- [ ] Technical debt identified and documented

If local policy calls for Product Owner review, capture feedback and track any separate release approval outside the Definition of Done.

### 8.2 Feature-Specific Definition of Done

*Additional DoD items specific to features in this Sprint:*

**User Authentication Features:**
- [ ] Security review completed
- [ ] Password policies enforced
- [ ] Session management tested
- [ ] Rate limiting implemented and tested
- [ ] Applicable privacy controls verified against local policy

---

## 9. Sprint Commitment

### 9.1 Team Commitment

Developers commit to the Sprint Goal. Their Sprint Backlog is an adaptable plan. These practices support that commitment.

1. Working toward the Sprint Goal with focus and dedication
2. Adhering to the team's engineering practices and Definition of Done
3. Collaborating daily and communicating openly about progress and impediments
4. Being transparent about challenges that may impact the Sprint Goal
5. Adapting the plan daily and renegotiating scope with the Product Owner as needed without jeopardizing the Sprint Goal or lowering quality

The fictional example is complete without signatures. Use [Appendix D](#appendix-d) only if local policy requires acknowledgment or approval.

---

## 10. Sprint Summary and Key Information

### 10.1 Sprint Overview

**Product and Sprint:** Customer Portal Application, Sprint 5. Updated 2026-12-07.

Carry the goal, six selected IDs and forecast into the [Sprint Review](../../../team/templates/agile/sprint_review_template.md). Record actual outcomes separately once the work meets the Definition of Done.

**People:** Alex, Jamie, Riley and Casey are the Developers. Jane is Product Owner and John is Scrum Master.

**Sprint Goal:** Give visitors secure self-service access to the customer portal. Demonstrate registration, login, logout and password recovery in staging.

**Adaptation:** If email integration needs more than the reserve, Developers will renegotiate profile enhancements with Jane, protect secure access and refresh the forecast.

**Local practices:** Acceptance examples guide selection. No formal readiness checklist or sign-off applies. Security review remains required before deployment.

**Sprint Duration:** *2 weeks (2026-12-07 to 2026-12-20)*

**Total Story Points:** *23*

**Total Estimated Hours:** *128*

**Capacity:** 170 allocated hours × 80% = 136 available hours. Reserve 8 hours.

**Team Focus Factor:** *80%*

**Forecast deliverables:**
- Complete user registration functionality
- Complete login/logout functionality 
- Password reset capability
- User profile management
- Improved authentication security

### 10.2 Key Risks and Mitigations

| Risk | Mitigation Plan |
|------|----------------|
| *Integration with email service may take longer than estimated* | *Start email service integration early in the sprint; have mockup fallback ready* |
| *Security review may identify additional requirements* | *Early security review scheduled; buffer time allocated for fixes* |
| *Team member Casey has limited availability* | *Front-loaded design tasks; Alex trained as backup for UI implementation* |

### 10.3 Dependencies and Coordination Needs

| Dependency | Description | Owner | Due Date | Status |
|------------|-------------|-------|----------|--------|
| *Email Service API Keys* | *Required for password reset functionality* | *Ops Team* | *2026-12-08* | *Requested* |
| *S3 Storage Configuration* | *Required for profile picture upload* | *DevOps* | *2026-12-10* | *In Progress* |
| *Security Team Review* | *Required before deployment* | *Security Lead* | *2026-12-15* | *Scheduled* |

### 10.4 Sprint Success Metrics

| Metric | Target | Measurement Method |
|--------|--------|-------------------|
| *Sprint Goal Achievement* | *Secure self-service access* | *Demonstrate registration, login, logout and recovery in staging* |
| *Velocity* | *Observe only, initial forecast 23 points* | *Completed story points at sprint end* |
| *Quality* | *0 critical bugs, <3 minor bugs* | *Bug count in testing* |
| *Test Coverage* | *>85% code coverage* | *Test coverage reports* |
| *Team Satisfaction* | *>4/5 average* | *Sprint retrospective survey* |

---

## Appendix A: Sprint Planning Meeting Agenda

Optional example for a one-month Sprint, 295 minutes including the break. Shorten the agenda for smaller planning needs.

```
SPRINT PLANNING MEETING AGENDA

Date: [Date]
Time: [Start Time] - [End Time]
Location: [Location/Virtual Platform]

PART 1: WHY AND WHAT (130 min including break) - Product Owner opens
1. Welcome and sprint planning overview (5 min)
2. Review of sprint retrospective action items (10 min)
3. Review of product vision and roadmap (10 min)
4. Product backlog review and clarification (30 min)
5. Team capacity calculation (15 min)
6. Sprint goal definition and refinement (20 min)
7. Developers select work and check assumptions (30 min)
8. Break (10 min)

PART 2: HOW (165 min) - Led by Developers
1. Task breakdown for each backlog item (60 min)
2. Task estimation (30 min)
3. Dependency identification (15 min)
4. Capacity check and adjustment (15 min)
5. Developers choose initial tasks (15 min)
6. Review of plan and commitment to the Sprint Goal (15 min)
7. Identify and address initial impediments (10 min)
8. Next steps and close (5 min)
```

## Appendix B: Task Breakdown Worksheet

```
USER STORY TASK BREAKDOWN WORKSHEET

Story ID: [ID]
Story Title: [Title]
Story Points: [Points]
Story Owner: [Team Member]

Step 1: Identify the main components of work
- [ ] Frontend work required?
- [ ] Backend work required?
- [ ] Database changes required?
- [ ] Integration work required?
- [ ] Documentation needed?
- [ ] Special testing required?

Step 2: Break down into specific tasks
1. [Task description] - [Estimated hours]
2. [Task description] - [Estimated hours]
3. [Task description] - [Estimated hours]
...

Step 3: Identify dependencies between tasks
- Task 2 depends on Task 1
- Task 3 depends on Task 2
...

Step 4: Identify potential risks or blockers
- [Risk/blocker description]
- [Risk/blocker description]
...

Step 5: Define acceptance criteria for tasks
- [ ] [Criterion 1]
- [ ] [Criterion 2]
...

Total Estimated Hours: [Sum of hours]
```

## Appendix C: Daily Scrum Template

```
DAILY SCRUM MEETING

Date: [YYYY-MM-DD]
Time: [HH:MM] - [HH:MM]
Location: [Location/Virtual Platform]

Progress toward the Sprint Goal and adaptations to the plan:
[Outcome, evidence and next step]

Optional team prompts:

[Team Member Name]:
- What did I accomplish yesterday?
  * [Task completed/progress]
  * [Task completed/progress]
- What will I do today?
  * [Task planned]
  * [Task planned]
- Do I have any blockers?
  * [Blocker, if any]

[Team Member Name]:
...

Blockers/Impediments to Discuss:
1. [Blocker description] - Owner: [Name] - Action: [Next steps]
2. [Blocker description] - Owner: [Name] - Action: [Next steps]

Sprint Burndown Update:
- Story Points Remaining: [X] of [Y] (Z%)
- On track: [Yes/No/At Risk]
- Adjustment needed: [Yes/No] - [Description if Yes]

Focus for Today:
- [Key focus area]
- [Key focus area]
```

---

*Adapt these prompts to the work. The Developers use the Daily Scrum to inspect progress toward the Sprint Goal and adjust their plan.*


<a id="appendix-d"></a>
<a id="92-commitment-signatures"></a>
## Appendix D — Conditional local signatures

Complete only when required by local policy. Scrum requires no signatures. Follow the applicable approval process and retain the signed record under local policy. Signing does not freeze the selected work. Replace the sample roles as needed.

- Policy and authority — [Reference]
- Sprint Goal — [Agreed outcome]
- Decision and effective date — [Outcome, date]

| Team Member | Role | Signature | Date |
|-------------|------|-----------|------|
| *Alex Smith* | *Frontend Developer* | ______________ | *YYYY-MM-DD* |
| *Jamie Jones* | *Backend Developer* | ______________ | *YYYY-MM-DD* |
| *Riley Green* | *QA Engineer* | ______________ | *YYYY-MM-DD* |
| *Casey Brown* | *UX Designer* | ______________ | *YYYY-MM-DD* |
| *Jane Smith* | *Product Owner* | ______________ | *YYYY-MM-DD* |
| *John Doe* | *Scrum Master* | ______________ | *YYYY-MM-DD* |
