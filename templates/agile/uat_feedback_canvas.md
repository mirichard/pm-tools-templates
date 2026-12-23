---
title: "UAT Feedback Canvas"
methodology: "agile"
complexity: "intermediate"
owner: "mirichard"
updated: "2026-12-22"
---

# UAT Feedback Canvas

## Overview
The UAT Feedback Canvas is an Agile tool for capturing, organizing, and acting on user acceptance feedback during sprint reviews and testing activities. It provides a visual, collaborative way to gather insights and drive continuous improvement in product development.

## Canvas Structure

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                               UAT FEEDBACK CANVAS                              │
├─────────────────────────────────────────────────────────────────────────────────┤
│  1. WHAT WORKS WELL      │  2. USER PAIN POINTS     │  3. MISSING FEATURES     │
│                          │                          │                          │
│  [Positive Feedback]     │  [Problems & Issues]     │  [Gaps & Needs]         │
│  • Features users love   │  • Usability problems    │  • Expected functionality│
│  • Smooth workflows      │  • Performance issues    │  • Workflow gaps        │
│  • Intuitive design      │  • Confusing elements    │  • Integration needs    │
│                          │                          │                          │
├──────────────────────────┼──────────────────────────┼──────────────────────────┤
│  4. USER EMOTIONS        │  5. ACCEPTANCE LEVEL     │  6. QUICK WINS           │
│                          │                          │                          │
│  [Feelings & Reactions]  │  [Readiness Assessment]  │  [Easy Improvements]     │
│  • Frustration points    │  • Ready to go-live?     │  • UI tweaks             │
│  • Delight moments       │  • Confidence level      │  • Copy changes          │
│  • Anxiety areas         │  • Risk tolerance        │  • Simple fixes         │
│                          │                          │                          │
├──────────────────────────┼──────────────────────────┼──────────────────────────┤
│  7. MUST-FIX BEFORE      │  8. FUTURE ENHANCEMENTS  │  9. ACTION ITEMS         │
│     GO-LIVE              │                          │                          │
│                          │  [Backlog Items]         │  [Next Steps]            │
│  [Critical Issues]       │  • Nice-to-have features │  • Sprint planning       │
│  • Blockers             │  • Long-term improvements│  • Defect assignments    │
│  • Show-stoppers        │  • Strategic additions   │  • Follow-up sessions    │
│  • Data corruption      │  • Integration wishes    │  • User training needs   │
│                          │                          │                          │
└──────────────────────────┴──────────────────────────┴──────────────────────────┘
```

## How to Use This Canvas

### Workshop Format
1. **Setup** (10 minutes)
   - Prepare canvas on whiteboard or digital tool
   - Gather feedback from sprint demo or UAT session
   - Have sticky notes and markers ready

2. **Feedback Collection** (30 minutes)
   - Work through each section systematically
   - Encourage specific, actionable feedback
   - Use different colored sticky notes for different themes
   - Ask clarifying questions to understand root causes

3. **Prioritization** (15 minutes)
   - Dot voting on most critical items
   - Identify dependencies and relationships
   - Assign urgency levels (sprint, release, backlog)

4. **Action Planning** (15 minutes)
   - Define specific next steps
   - Assign owners and timelines
   - Plan follow-up activities

### Section Guidelines

#### 1. What Works Well (Positive Feedback)
**Purpose**: Capture what users appreciate and want to preserve

**Questions to explore**:
- What features do you find most useful?
- Which workflows feel natural and efficient?
- What exceeded your expectations?
- What would you miss if it was removed?

**Tips**:
- Celebrate successes with the team
- Use positive feedback to guide future development
- Identify patterns in what users value
- Reinforce good design decisions

#### 2. User Pain Points (Problems & Issues)
**Purpose**: Identify specific problems and usability issues

**Questions to explore**:
- Where do you get confused or stuck?
- What takes longer than expected?
- What feels unnecessarily complicated?
- Where do errors occur most often?

**Tips**:
- Ask for specific examples and scenarios
- Look for patterns across different users
- Understand the impact on user productivity
- Distinguish between bugs and design issues

#### 3. Missing Features (Gaps & Needs)
**Purpose**: Capture functionality gaps and unmet needs

**Questions to explore**:
- What features did you expect to find?
- What would make your work easier?
- What integrations do you need?
- What workflows are not supported?

**Tips**:
- Focus on "what" not "how" - avoid designing solutions
- Understand the business value of missing features
- Consider workarounds users are currently using
- Prioritize based on frequency of need

#### 4. User Emotions (Feelings & Reactions)
**Purpose**: Understand the emotional impact and user experience

**Questions to explore**:
- How does using this system make you feel?
- What causes the most frustration?
- What gives you confidence in the system?
- What makes you anxious or worried?

**Tips**:
- Use emotion words and faces
- Connect emotions to specific features or workflows
- Understand stress points and confidence builders
- Consider impact on user adoption

#### 5. Acceptance Level (Readiness Assessment)
**Purpose**: Gauge user readiness for go-live and deployment

**Questions to explore**:
- Are you ready to use this in production?
- What concerns do you have about going live?
- How confident are you in the system?
- What would increase your comfort level?

**Tips**:
- Use rating scales (1-5 or 1-10)
- Understand specific concerns and blockers
- Identify training or support needs
- Assess risk tolerance for different user groups

#### 6. Quick Wins (Easy Improvements)
**Purpose**: Identify small changes that can have immediate impact

**Questions to explore**:
- What small changes would make a big difference?
- What cosmetic issues are distracting?
- What simple features would be valuable?
- What text or labels are confusing?

**Tips**:
- Focus on low-effort, high-impact changes
- Consider UI/UX improvements
- Look for copy and labeling issues
- Identify configuration or setting adjustments

#### 7. Must-Fix Before Go-Live (Critical Issues)
**Purpose**: Identify blockers that prevent production deployment

**Questions to explore**:
- What would prevent you from using this system?
- What issues could cause data problems?
- What failures would impact business operations?
- What security or compliance concerns exist?

**Tips**:
- Focus on true blockers vs. nice-to-haves
- Assess business risk and impact
- Consider workarounds and mitigation
- Validate severity with business stakeholders

#### 8. Future Enhancements (Backlog Items)
**Purpose**: Capture ideas for future development cycles

**Questions to explore**:
- What features would be nice to have later?
- What improvements would optimize your workflow?
- What integration opportunities exist?
- What would make this system exceptional?

**Tips**:
- Don't commit to timelines
- Focus on value and business benefit
- Consider technical feasibility
- Add to product backlog for prioritization

#### 9. Action Items (Next Steps)
**Purpose**: Define concrete next steps and responsibilities

**Questions to explore**:
- Who will address each identified issue?
- What timeline is realistic for fixes?
- What follow-up sessions are needed?
- What additional testing is required?

**Tips**:
- Be specific about owners and timelines
- Distinguish between current sprint and future work
- Plan communication back to users
- Schedule follow-up feedback sessions

## Example: E-commerce Platform UAT Canvas

### 1. What Works Well
- Shopping cart functionality is intuitive
- Product search works quickly and accurately
- Mobile responsive design looks great
- Order confirmation emails are clear
- Customer account management is straightforward

### 2. User Pain Points
- Checkout process takes too many steps
- Payment form validation errors are confusing
- Product images load slowly on some pages
- Filter options are limited for product search
- No way to save items for later

### 3. Missing Features
- Wishlist/favorites functionality
- Guest checkout option
- Social media login integration
- Product comparison feature
- Order tracking after purchase

### 4. User Emotions
- **Confident**: about product information accuracy
- **Frustrated**: with complex checkout process
- **Excited**: about mobile experience
- **Anxious**: about payment security (need visual indicators)
- **Delighted**: with fast search results

### 5. Acceptance Level
- **Overall readiness**: 7/10
- **Concerns**: Checkout conversion rates, mobile payment flow
- **Confidence**: High for browsing, medium for purchasing
- **Go-live comfort**: Ready with minor fixes

### 6. Quick Wins
- Update checkout button text to be clearer
- Add progress indicator to checkout steps
- Improve error message clarity
- Add loading indicators for slow operations
- Update product image compression

### 7. Must-Fix Before Go-Live
- Payment processing error handling
- Mobile checkout flow completion issue
- Product inventory display accuracy
- SSL certificate implementation

### 8. Future Enhancements
- Advanced product filtering
- Recommendation engine
- Customer reviews and ratings
- Social sharing capabilities
- Advanced analytics dashboard

### 9. Action Items
- **Sprint 15**: Fix payment errors (Dev Team)
- **Sprint 15**: Improve checkout UX (Design Team)
- **Sprint 16**: Add wishlist feature (Product Owner priority)
- **Next UAT**: Test fixes with same user group (UAT Lead)
- **Communication**: Update stakeholders on timeline (Scrum Master)

## Digital Tools for Virtual Sessions

### Recommended Platforms
- **Miro**: Interactive canvas with template capability
- **Mural**: Collaborative workspace with voting features
- **FigJam**: Simple collaboration with Figma integration
- **Conceptboard**: Digital whiteboard with structured templates
- **Microsoft Whiteboard**: Integrated with Office 365

### Virtual Session Tips
1. **Pre-session**: Send canvas template and demo recording
2. **During session**: Use breakout rooms for detailed discussions
3. **Screen sharing**: Rotate facilitator for different sections
4. **Real-time**: Use polls and reactions for quick feedback
5. **Post-session**: Export results and share summary

## Integration with Agile Practices

### Sprint Reviews
- Use canvas to structure demo feedback
- Capture user reactions in real-time
- Identify stories for next sprint
- Validate acceptance criteria

### Sprint Planning
- Review previous canvas results
- Prioritize items from "Must-Fix" section
- Estimate effort for quick wins
- Plan UAT activities for upcoming features

### Sprint Retrospectives
- Reflect on UAT feedback quality
- Improve feedback collection process
- Adjust user engagement approach
- Enhance collaboration techniques

### Backlog Refinement
- Convert future enhancements to user stories
- Prioritize based on user feedback themes
- Add acceptance criteria from user needs
- Estimate value and effort for new features

## Feedback Analysis Techniques

### Affinity Mapping
- Group similar feedback themes
- Identify patterns across user groups
- Prioritize by frequency and impact
- Create user journey pain point maps

### Impact vs. Effort Matrix
- Plot feedback items on 2x2 grid
- Focus on high-impact, low-effort quick wins
- Defer low-impact, high-effort items
- Plan carefully for high-impact, high-effort items

### User Persona Analysis
- Segment feedback by user type
- Identify persona-specific needs
- Validate persona assumptions
- Adjust feature prioritization by user value

### Sentiment Tracking
- Monitor emotional feedback over time
- Track user confidence trends
- Measure satisfaction improvements
- Identify adoption barriers

## Metrics and Measurement

### Feedback Quality Metrics
- **Participation Rate**: % of users providing feedback
- **Actionability**: % of feedback that leads to specific actions
- **Completeness**: Coverage across all canvas sections
- **Specificity**: Detail level of feedback items

### User Acceptance Metrics
- **Readiness Score**: Average user confidence rating
- **Issue Ratio**: Critical issues vs. total feedback items
- **Satisfaction Trend**: Emotional feedback over time
- **Adoption Indicators**: User willingness to go-live

### Process Effectiveness
- **Time to Action**: Days from feedback to implementation
- **Resolution Rate**: % of issues addressed
- **User Follow-through**: Participation in multiple sessions
- **Stakeholder Satisfaction**: Value of feedback process

## Common Facilitation Challenges

### Challenge: Users Focus Only on Problems
**Solution**: Start with "What Works Well" section, celebrate successes

### Challenge: Vague or General Feedback
**Solution**: Ask "Can you show me an example?" and "What specifically...?"

### Challenge: Feature Requests vs. Problem Focus
**Solution**: Ask "What problem would that solve?" to understand root needs

### Challenge: Conflicting User Opinions
**Solution**: Capture all perspectives, validate with broader user base

### Challenge: Limited Time for Thorough Feedback
**Solution**: Focus on 3-4 key sections per session, rotate focus

## Adaptation for Different Contexts

### Early Prototype Testing
- Focus on sections 1, 2, 3, and 4
- Emphasize concept validation
- Capture high-level user needs
- Identify fundamental usability issues

### Pre-Release UAT
- Use all sections comprehensively
- Focus heavily on sections 5 and 7
- Detailed bug and issue identification
- Formal acceptance decision support

### Post-Release Feedback
- Emphasize sections 2, 3, and 8
- Focus on real-world usage patterns
- Identify optimization opportunities
- Plan next iteration priorities

### Stakeholder Reviews
- Adapt language for business audience
- Focus on business value and ROI
- Emphasize strategic alignment
- Include competitive analysis elements

## Related Agile UAT Tools

- [User Story Acceptance Criteria](../../domains/uncertainty/role-based-toolkits/product-owner/user-story-template.md#acceptance-criteria) - Define story acceptance
- [Sprint Demo Checklist](../../domains/team/templates/agile/sprint_review_template.md#32-demo-preparation-checklist) - Structure demo sessions
- [Definition of Done for UAT](../../user_acceptance_testing_framework.md#completion-and-acceptance) - Set completion criteria
- [Acceptance Test Automation Guide](../../user_acceptance_testing_framework.md#acceptance-test-automation) - Automate testing

---

**Facilitation Note**: This canvas works best when users feel safe to share honest feedback. Create a collaborative environment where all input is valued and acted upon.

