<a id="risk-management-templates-guidance"></a>
# Risk Management Templates & Guidance

**Identify, analyze, and respond to project uncertainties proactively**

Effective risk management is the difference between projects that succeed despite challenges and those that fail because of them. This guide provides systematic approaches to identify, assess, and manage project risks across all methodologies.

---
<a id="what-youll-find-here"></a>

## 📋 What You'll Find Here

- **[Quick Start Templates](#quick-start-templates)** - Ready-to-use risk management tools
- **[Risk Identification](#risk-identification-techniques)** - Systematic approaches to find risks
- **[Risk Analysis](#risk-analysis-methods)** - Assess probability and impact
- **[Response Strategies](#response-strategies)** - How to handle different types of risks
- **[Monitoring & Control](#monitoring-control)** - Keep risks under management

---

<a id="quick-start-templates"></a>
## 🚀 Quick Start Templates

Open a worksheet on GitHub and copy the Raw Markdown to an editor to adapt a draft. Obtain required approvals separately.

### Comprehensive Risk Register
**[Open Risk Register Template](../../../domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md)**
- Complete risk tracking from identification to closure
- Probability/impact matrix with scoring
- Response plans and ownership assignment
- Perfect for all project types and methodologies

### Agile Risk Board
**[Open Agile Risk Board Template](../../../domains/delivery/project-lifecycle/02-planning/risk-management/agile-risk-board-template.md)**
- Visual risk management for Agile teams
- Integration with sprint planning and retrospectives
- Risk burndown and velocity tracking
- Ideal for software development and iterative projects

### Enterprise Risk Assessment
**[Open Enterprise Risk Assessment Template](../../../domains/uncertainty/project-lifecycle/02-planning/risk-management/enterprise-risk-assessment-template.md)**
- Comprehensive risk analysis for large projects
- Multi-level risk categorization and reporting
- Quantitative risk analysis and Monte Carlo simulation
- Perfect for complex programs and portfolios

### Risk Management Plan Template
**[Open Risk Management Plan Template](../../../domains/measurement/project-lifecycle/02-planning/risk-management/risk-management-plan-template.md)**
- Complete framework for organizing risk activities
- Roles, responsibilities, and processes
- Risk categories and scoring methodology
- Essential for formal project environments

---

<a id="risk-identification-techniques"></a>
## 🎯 Risk Identification Techniques

### Brainstorming Sessions
**When to Use:** Early project phases, diverse team perspectives needed

**Process:**
1. **Gather diverse stakeholders** - technical, business, operations
2. **Use structured prompts** - "What could go wrong with...?"
3. **Encourage wild ideas** - no filtering during generation
4. **Build on others' ideas** - "Yes, and..." approach
5. **Document everything** - even unlikely scenarios

**Pro Tips:**
- Use anonymous input methods for sensitive topics
- Include external stakeholders and customers
- Consider both positive and negative risks (opportunities)

### Checklist-Based Identification
**When to Use:** Standard project types, compliance requirements

**Common Risk Categories:**
- [ ] **Technical Risks** - Technology failures, integration issues
- [ ] **Schedule Risks** - Dependencies, resource availability
- [ ] **Budget Risks** - Cost overruns, funding changes
- [ ] **Resource Risks** - Key person dependencies, skill gaps
- [ ] **External Risks** - Vendor issues, regulatory changes
- [ ] **Organizational Risks** - Politics, competing priorities
- [ ] **Quality Risks** - Defects, rework, compliance failures
- [ ] **Communication Risks** - Misunderstandings, stakeholder alignment

### SWOT Analysis for Risk Identification
**Strengths → Opportunities**
- How can we leverage our strengths for additional value?
- What opportunities might our strengths create?

**Weaknesses → Threats**
- How might our weaknesses create problems?
- What threats do our weaknesses expose us to?

**Opportunities → Risks**
- What could prevent us from capturing opportunities?
- How might opportunities create new risks?

**Threats → Mitigation**
- How can we prepare for external threats?
- What early warning signs should we monitor?

### Expert Interviews
**When to Use:** Complex technical projects, specialized domains

**Interview Structure:**
1. **Domain-specific risks** - "In your experience, what typically goes wrong?"
2. **Historical examples** - "Tell me about a similar project that had problems"
3. **Early warning signs** - "How would you know this risk was materializing?"
4. **Mitigation strategies** - "How have you successfully handled this before?"

---

<a id="risk-analysis-methods"></a>
## 📊 Risk Analysis Methods

### Qualitative Risk Analysis
Use the [risk management plan](../../../domains/measurement/project-lifecycle/02-planning/risk-management/risk-management-plan-template.md) below when adopted. If a different scale applies, retain the original assessment and re-rate its dated evidence under the approved plan. Never transfer raw scores between scales.

Rank each dimension independently. Divide hours lost or saved by the approved scheduled hours, or cost change by the approved budget. A missing or zero denominator leaves the percentage and score unknown. Request it before proceeding. Use absolute impact and keep opportunities separate from threats. Use unrounded percentages within range. Endpoints are included unless explicitly excluded.

| Level | Probability | Cost or schedule impact | Rank |
|---|---|---|---|
| Very Low | 0–20% | <1% | 1 |
| Low | >20–40% | 1–<5% | 2 |
| Medium | >40–60% | 5–<10% | 3 |
| High | >60–80% | 10–20% | 4 |
| Very High | >80–100% | >20% | 5 |

**Risk Score Matrix**

Select the probability row and the impact column. Each cell gives the product of the ranks and the resulting priority.

| Probability by impact | Very Low | Low | Medium | High | Very High |
|---|---|---|---|---|---|
| Very Low | 1 Very Low | 2 Very Low | 3 Very Low | 4 Low | 5 Low |
| Low | 2 Very Low | 4 Low | 6 Low | 8 Medium | 10 Medium |
| Medium | 3 Very Low | 6 Low | 9 Medium | 12 Medium | 15 High |
| High | 4 Low | 8 Medium | 12 Medium | 16 High | 20 Critical |
| Very High | 5 Low | 10 Medium | 15 High | 20 Critical | 25 Critical |

- **Critical (20-25)**: Immediate attention required
- **High (15-19)**: Senior management attention
- **Medium (8-14)**: Management attention
- **Low (4-7)**: Monitor and manage
- **Very Low (1-3)**: Document for routine review

| Risk Level | Response Required | Timeline | Authority |
|------------|-------------------|----------|-----------|
| Critical | Mandatory response plan | Immediate | Project Sponsor |
| High | Detailed response plan | Within 1 week | Project Manager |
| Medium | Basic response plan | Within 2 weeks | Risk Owner |
| Low | Monitor only | As needed | Risk Owner |
| Very Low | Document only | As needed | Risk Owner |

For example, two failures in five trials suggest 40% probability (Low). A two-hour delay on an assumed 16-hour schedule is 12.5% (High). Low × High = 8/25, Medium. The risk owner prepares a basic response plan within two weeks. Record assumptions and sample limitations.

### Quantitative Risk Analysis
**When to Use:** Large projects, financial modeling required

**Monte Carlo Simulation:**
1. **Define variables** - Schedule durations, cost estimates
2. **Assign distributions** - Triangular, normal, beta
3. **Run simulations** - 1000+ iterations
4. **Analyze results** - Confidence intervals, sensitivity analysis

**Expected Monetary Value (EMV):**
- **Formula:** EMV = Probability × Impact (in currency)
- **Example:** 30% chance of $100K cost overrun = $30K EMV
- **Use for:** Budget contingency planning, cost-benefit analysis

**Decision Tree Analysis:**
- **Use for:** Sequential decisions with multiple options
- **Process:** Map decision nodes, chance nodes, outcomes
- **Result:** Expected value of different decision paths

### Risk Velocity Assessment
**Definition:** How quickly a risk could impact the project

**Categories:**
- **Immediate** - Impact within days or weeks
- **Near-term** - Impact within current phase/sprint
- **Medium-term** - Impact in next phase/release
- **Long-term** - Impact in future phases

**Implications:**
- High-velocity risks need immediate attention
- Medium-velocity risks need monitoring and preparation
- Low-velocity risks can be managed through periodic review

---

<a id="response-strategies"></a>
## 🛡️ Response Strategies

<a id="for-threats-negative-risks"></a>
### For Threats (Negative Risks)

**Avoid**
- **Definition:** Eliminate the risk by changing project approach
- **Examples:** 
  - Change technology to avoid integration complexity
  - Modify scope to remove risky features
  - Use proven solutions instead of experimental ones
- **When to Use:** High probability, high impact risks with viable alternatives

**Mitigate**
- **Definition:** Reduce probability or impact of risk
- **Probability Reduction:** Add quality checks, training, prototyping
- **Impact Reduction:** Create workarounds, backup plans, partial solutions
- **When to Use:** Cannot avoid but can reduce risk to acceptable levels

**Transfer**
- **Definition:** Shift risk to another party better equipped to handle it
- **Examples:**
  - Insurance for natural disasters
  - Fixed-price contracts for scope certainty
  - Third-party services for specialized expertise
- **When to Use:** Risk is outside project team's expertise or control

**Accept**
- **Definition:** Acknowledge risk but take no proactive action
- **Active Acceptance:** Develop contingency plans for if risk occurs
- **Passive Acceptance:** No specific action planned
- **When to Use:** Low probability/impact risks or cost of response exceeds risk value

<a id="for-opportunities-positive-risks"></a>
### For Opportunities (Positive Risks)

**Exploit**
- **Definition:** Ensure opportunity definitely happens
- **Examples:**
  - Assign best resources to high-value features
  - Fast-track activities to capture market timing
  - Add scope to maximize opportunity value

**Enhance**
- **Definition:** Increase probability or positive impact
- **Examples:**
  - Add marketing to amplify benefits
  - Expand scope to include related opportunities
  - Provide additional resources to ensure success

**Share**
- **Definition:** Partner with others to capture opportunity
- **Examples:**
  - Joint ventures for market expansion
  - Partnerships for complementary capabilities
  - Revenue sharing for mutual benefit

**Accept**
- **Definition:** Take advantage if opportunity presents itself
- **Examples:**
  - Budget contingency for opportunity investment
  - Flexible resource allocation
  - Option contracts for quick scaling

---

<a id="monitoring-control"></a>
## 📈 Monitoring & Control

### Risk Review Meetings
Under the linked plan, owners monitor daily and teams review weekly. Apply any stricter governance cadence. Escalate critical exposure immediately. Update the register when evidence changes and recheck after a trigger.

**Review Agenda:**
1. **Risk Status Updates** - Current probability and impact
2. **New Risk Identification** - Recent discoveries
3. **Response Plan Effectiveness** - Are mitigation actions working?
4. **Early Warning Indicators** - Leading indicators of risk materialization
5. **Risk Closure** - Risks that are no longer relevant

### Risk Metrics and KPIs
**Risk Exposure Metrics:**
- **Total Risk Exposure:** Sum of all risk EMVs
- **Risk Burn-down:** Risk exposure reduction over time
- **Risk Velocity:** Rate of new risk discovery vs. closure

**Response Effectiveness:**
- **Mitigation Success Rate:** % of risks successfully mitigated
- **Response Plan Completion:** % of planned actions completed on time
- **Cost of Risk Management:** Actual spend vs. planned risk budget

**Leading Indicators:**
- **Risk Trigger Events:** Early warning signs being monitored
- **Assumption Changes:** Validation of planning assumptions
- **External Factor Changes:** Market, regulatory, technology shifts

### Integration with Project Methodology

**Traditional/Traditional Integration:**
- Risk register integrated with work breakdown structure
- Risk responses included in project schedule and budget
- Risk reviews at phase gates and major milestones
- Change control process includes risk impact assessment

**Agile Integration:**
- Risk items tracked in product backlog or separate risk backlog
- Risk assessment during sprint planning and retrospectives
- Daily standup includes risk status updates
- Definition of Done includes risk mitigation completion

**Hybrid Integration:**
- Phase-level risk planning with sprint-level risk monitoring
- Traditional risk register with Agile risk boards for execution
- Gateway reviews include both planned and emergent risks
- Continuous risk discovery throughout adaptive phases

---

<a id="common-risk-management-pitfalls"></a>
## ⚠️ Common Risk Management Pitfalls

### Risk Identification Issues
❌ **Avoiding difficult conversations** about political or organizational risks
✅ **Create safe environments** for honest risk discussion

❌ **Only identifying technical risks** while missing business and organizational risks
✅ **Use diverse stakeholder perspectives** and structured risk categories

❌ **One-time risk identification** at project start
✅ **Continuous risk discovery** throughout project lifecycle

### Risk Analysis Problems
❌ **Overly optimistic probability assessments** based on best-case thinking
✅ **Use historical data and expert judgment** for realistic assessments

❌ **Inconsistent impact scaling** across different risk types
✅ **Standardize impact criteria** and calibrate across the team

❌ **Analysis paralysis** trying to quantify everything precisely
✅ **Start with qualitative, add quantitative where valuable**

### Response Planning Failures
❌ **Generic response plans** like "monitor closely"
✅ **Specific, actionable response plans** with clear owners and timelines

❌ **Over-responding to low-impact risks** while under-responding to critical ones
✅ **Scale response effort to risk level** and organizational impact

❌ **Single-point-of-failure response plans** without backup options
✅ **Multiple response options** and contingency planning

---

<a id="risk-management-quality-checklist"></a>
## 📊 Risk Management Quality Checklist

### Risk Identification Quality
- [ ] Multiple identification techniques used
- [ ] Diverse stakeholder perspectives included
- [ ] All major risk categories addressed
- [ ] Both threats and opportunities identified
- [ ] Risk causes clearly understood

### Risk Analysis Quality
- [ ] Consistent probability and impact criteria used
- [ ] Assessments based on data and expert judgment
- [ ] Risk interactions and dependencies considered
- [ ] Quantitative analysis used where appropriate
- [ ] Risk velocity assessed for critical risks

### Response Planning Quality
- [ ] Specific response actions defined
- [ ] Response owners assigned and committed
- [ ] Response timelines established
- [ ] Response costs estimated and budgeted
- [ ] Contingency plans developed for critical risks

<a id="monitoring-control-quality"></a>
### Monitoring & Control Quality
- [ ] Regular review schedule established
- [ ] Early warning indicators defined
- [ ] Risk metrics and KPIs tracked
- [ ] Integration with project management processes
- [ ] Lessons learned captured and applied

---

<a id="related-resources"></a>
## 🔗 Related Resources

### Risk Planning Inputs
1. **[Project Charter](../../01-initiation/project-charter/)** - High-level project constraints and assumptions
2. **[Stakeholder Analysis](../../01-initiation/stakeholder-analysis/)** - Stakeholder-related risks and opportunities
3. **[Project Management Plan](../project-management-plan/)** - Integration with overall project planning

### Risk Planning Outputs
1. **[Resource Planning](../resource-planning/)** - Resource risks and mitigation strategies
2. **[Communication Planning](../communication-planning/)** - Risk communication and escalation
3. **[Schedule Planning](../schedule-planning/)** - Schedule risks and buffer management

### Execution Support
1. **[Issue Management](../../04-monitoring-control/issue-management/)** - Converting risks to issues when they materialize
2. **[Change Control](../../04-monitoring-control/change-control/)** - Managing scope changes from risk responses
3. **[Progress Tracking](../../04-monitoring-control/progress-tracking/)** - Monitoring risk indicators

---

<a id="pro-tips"></a>
## 💡 Pro Tips

### For First-Time Project Managers
1. **Start with templates and checklists** to ensure comprehensive risk coverage
2. **Focus on the top 10 risks** rather than trying to manage everything
3. **Get help from experienced team members** for risk assessment

### For Experienced Project Managers
1. **Develop organization-specific risk libraries** based on project history
2. **Integrate quantitative analysis** for large or critical projects
3. **Coach stakeholders** on effective risk thinking and communication

### For Organizations
1. **Standardize risk categories and scales** across all projects
2. **Build risk databases** to improve future project risk identification
3. **Invest in risk management training** for project managers and teams

---

*Effective risk management is about creating options and maintaining project control. Identify risks early, assess them honestly, and respond appropriately to keep your project on track.*

