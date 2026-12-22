# Sprint Planning: Customer Portal Project - Sprint 1

> Fictional worked example. Names, figures, quotes and outcomes are illustrative assumptions for practicing project decisions.

**Project**: Enterprise Customer Portal  
**Sprint**: 1  
**Duration**: 2 weeks (May 12–25, 2025, inclusive)<br>
**Scrum Master**: David Chen  
**Product Owner**: Sarah Johnson

## Sprint Goal

> Establish the foundation for the customer portal by implementing a secure authentication and user management system that allows administrators to create and manage users with appropriate access levels.

### Objectives

1. Complete the user authentication and basic authorization system
2. Implement administrator functionality for user management
3. Set up the development environment and CI/CD pipeline
4. Establish security baseline and compliance foundations

## Selected Product Backlog Items

| ID | Type | Description | Priority | Story Points |
|----|------|-------------|----------|--------------|
| US-101 | User Story | As an administrator, I want to create and manage user accounts so that I can control who has access to our company portal | Must Have | 8 |
| US-102 | User Story | As an administrator, I want to assign specific roles to users so that they have appropriate access levels | Must Have | 5 |
| US-103 | User Story | As a user, I want to securely log in to the portal using my corporate credentials so that I don't need a separate password | Must Have | 13 |
| TR-01 | Technical Req | Portal must work seamlessly on desktop, tablet, and mobile devices | Must Have | 5 |
| TR-02 | Technical Req | Create RESTful APIs for all backend functionality (authentication portion) | Must Have | 8 |
| NFR-01 | Non-Functional | All data must be encrypted in transit and at rest | Must Have | 3 |
| NFR-02 | Non-Functional | System must maintain GDPR and SOC 2 compliance | Must Have | 5 |

**Total Story Points**: 47

## Team Capacity Planning

### Team Members

| Team Member | Role | Availability (hours) | Notes |
|-------------|------|----------------------|-------|
| Maria Garcia | Full Stack Developer | 70 | 10 hours reserved for technical leadership |
| Alex Johnson | Backend Developer | 80 | |
| Wei Zhang | Frontend Developer | 80 | |
| Priya Patel | UI/UX Designer | 60 | Supporting multiple projects |
| James Wilson | QA Engineer | 70 | 10 hours reserved for the test automation framework |
| Rafael Sanchez | DevOps Engineer | 40 | 50% allocation to this project |

### Capacity Calculation

- 6 team members
- Sprint duration: 10 working days
- Total available hours: 400 hours
- Focus factor (historical): 70%
- Actual capacity: 280 hours
- Initial task estimate below: 80 + 60 + 66 + 76 = 282 hours. The team uses hours to check feasibility independently of points.

**Conclusion**: The 282-hour estimate exceeds the 280-hour capacity by two hours. Developers and the Product Owner defer two hours of optional batch-operation polish in US-102. The revised estimate is 280 hours. The relative sizing remains 47 points. With no reserve, review progress daily and renegotiate scope if secure access is at risk. Do not assume overtime.

## Sprint Backlog: Task Breakdown

The tables show the initial estimates. The 70% focus factor is a team assumption, not an individual quota. Developers split the 12 role-testing hours equally between Alex and Wei before rebalancing.

| Developer | Initial hours | Change agreed during planning | Revised hours |
| --- | --- | --- | --- |
| Maria | 48 | No change | 48 |
| Alex | 74 | Defer 2 hours of polish and transfer 6 testing hours to James | 66 |
| Wei | 68 | Transfer 8 responsive layout hours to Priya | 60 |
| Priya | 20 | Take 8 layout hours using front-end experience | 28 |
| James | 34 | Take 6 testing hours and 4 pipeline verification hours | 44 |
| Rafael | 38 | Transfer 4 pipeline verification hours to James | 34 |
| Total | 282 | Defer 2 hours and redistribute 18 hours | 280 |

### US-101: Administrator User Management

| Task | Assignee | Estimate (hours) | Technical Notes |
|------|----------|------------------|-----------------|
| Design user management screens | Priya | 8 | Include mockups for create, edit, delete, search, and list views |
| Create user entity and database schema | Alex | 4 | Include audit fields, use PostgreSQL |
| Implement user management API endpoints | Alex | 16 | RESTful API with JWT authentication |
| Develop user management UI components | Wei | 16 | Use React with Material UI |
| Connect UI to API | Wei | 8 | Implement error handling and loading states |
| Write unit tests for backend | Alex | 8 | Minimum 90% code coverage |
| Write unit tests for frontend | Wei | 8 | Use Jest and React Testing Library |
| Integration testing | James | 8 | Test all CRUD operations |
| Documentation | Maria | 4 | API documentation and user guide |

**Total Hours**: 80

### US-102: Role-based Authorization

| Task | Assignee | Estimate (hours) | Technical Notes |
|------|----------|------------------|-----------------|
| Design role management screens | Priya | 6 | Include mockups for role assignment UI |
| Create role entity and permissions model | Alex | 8 | Implement RBAC model with hierarchical permissions |
| Implement role management API endpoints | Alex | 10 | Include batch operations for efficiency |
| Develop role management UI components | Wei | 10 | Include drag-drop functionality for permissions |
| Implement permission checking middleware | Maria | 8 | Reusable authorization middleware |
| Unit testing | Alex/Wei | 12 | Test all permission combinations |
| Integration testing | James | 6 | Test across different roles and edge cases |

**Total Hours**: 60

### US-103: Secure Authentication with SSO

| Task | Assignee | Estimate (hours) | Technical Notes |
|------|----------|------------------|-----------------|
| Research SSO options | Maria | 4 | Evaluate SAML vs OAuth solutions |
| Design login flow and screens | Priya | 6 | Include error states and password recovery |
| Implement OAuth/SAML integration | Maria | 16 | Support for Azure AD, Google Workspace, Okta |
| Develop login UI components | Wei | 12 | Responsive design for all devices |
| Session management implementation | Alex | 12 | Secure cookie handling, token refresh mechanism |
| Security testing | James | 12 | Include penetration testing |
| Create admin documentation | Maria | 4 | SSO configuration guide |

**Total Hours**: 66

### Technical and Non-Functional Requirements

| Task | Assignee | Estimate (hours) | Technical Notes |
|------|----------|------------------|-----------------|
| Set up responsive framework | Wei | 8 | Bootstrap 5 with custom theming |
| Configure SSL/TLS | Rafael | 6 | Use Let's Encrypt with auto-renewal |
| Implement data encryption | Alex | 10 | Field-level encryption for PII |
| Set up CI/CD pipeline | Rafael | 16 | GitLab CI with automated testing |
| Implement logging and auditing | Maria | 12 | GDPR-compliant logging |
| Configure infrastructure as code | Rafael | 16 | Terraform for AWS resources |
| Conduct security review | James | 8 | Use OWASP top 10 as checklist |

**Total Hours**: 76

## Definition of Done

A user story is considered DONE when:

1. All tasks associated with the story are complete
2. Code has been reviewed and approved by at least one peer
3. All unit tests are passing with >90% coverage
4. Integration tests are passing
5. UI components are responsive on all target devices
6. Documentation is complete and up-to-date
7. Required security and access checks have passed
8. Code is deployed to the development environment

## Sprint Planning Notes

1. **Risk Factors**:
   - SSO integration complexity may exceed estimates
   - Team has limited experience with GDPR compliance requirements
   - DevOps engineer has limited availability

2. **Mitigation Strategies**:
   - Technical spike on SSO completed pre-sprint
   - Compliance expert available for consultation
   - Critical DevOps tasks scheduled early in sprint
   - Daily check-ins on progress of high-risk items

3. **Dependencies**:
   - Cloud infrastructure needs to be provisioned before deployment (Rafael, Day 1-2)
   - UI design approval needed before frontend implementation (Priya, Day 1-3)
   - SSO provider needs to approve our application (Maria, Day 1, external dependency)

## Team Commitments

Developers commit to the Sprint Goal. The selected work is an adaptable forecast. Local practices include the following.

1. Inspecting the Sprint Backlog daily and negotiating scope with the Product Owner as needed
2. Holding daily stand-ups at 9:30 AM
3. Maintaining the task board with up-to-date status
4. Communicating blockers immediately to the Scrum Master
5. Supporting each other to ensure sprint success

## Acceptance Criteria Refinement

During sprint planning, the team refined some acceptance criteria for clarity:

### US-101 Additional Details:
- Password requirements: min 12 characters, require uppercase, lowercase, number, special character
- User accounts must have mandatory fields: First name, Last name, Email, Department
- Deactivated users should be hidden by default in the user list but accessible through a filter

### US-103 Additional Details:
- Maximum session duration: 8 hours regardless of activity
- Remember user preference must be explicitly opted-in and comply with privacy regulations
- Failed login attempts should be limited to 5 before temporary account lock

---

**Optional local planning acknowledgment**

Record only if required locally. Scrum requires no sign-off. Product Owner feedback informs refinements and does not replace the Definition of Done.

- [ ] Product Owner: Sarah Johnson
- [ ] Scrum Master: David Chen 
- [ ] Team Lead: Maria Garcia

Date: May 12, 2025
