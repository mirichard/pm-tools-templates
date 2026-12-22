# SAFe Executive Dashboards

## Overview

Each panel is an independent fictional example. Values, dates and targets illustrate the layout. No organizational results are asserted. Progress estimates are separate from counts of completed objectives.
This collection provides executive-level dashboards and reporting templates specifically designed for SAFe (Scaled Agile Framework) implementations. These dashboards enable business leaders to monitor portfolio performance, program health, value delivery, and strategic alignment across the organization.

## Dashboard Collection
- **Portfolio Performance Dashboard:** Track epic flow, investment allocation, and ROI
- **Program Health Dashboard:** Monitor ART performance and PI objective achievement
- **Value Delivery Dashboard:** Measure customer outcomes and business results
- **Strategic Alignment Dashboard:** Ensure initiatives align with business strategy
- **Risk and Quality Dashboard:** Oversee program risks and quality metrics

## Target Audience
- **C-Level Executives:** CEO, CTO, CPO, CFO
- **Portfolio Management:** Portfolio Managers, Epic Owners
- **Business Owners:** Stakeholders funding and directing work
- **Program Leadership:** Solution Management, Solution Architects

## Dashboard Types
- **Real-time Operational:** Live data for immediate decision-making
- **Strategic Planning:** Quarterly and annual performance trends
- **Executive Briefings:** Summary views for leadership meetings
- **Board Reporting:** High-level metrics for board presentations

---

## Portfolio Performance Dashboard

### Key Metrics
- **Epic Throughput:** Number of epics completed per quarter
- **Investment Allocation:** Spending by strategic theme and category
- **ROI Performance:** Return on investment by epic and theme
- **Portfolio Health:** Overall portfolio flow and predictability

### Visual Components
```
Portfolio Performance Dashboard

┌─────────────────────────────────────────────────────────────────┐
│  Portfolio Health Score: 85% (Good)          Q2 2025 Summary   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  Epic Flow (Last 12 Quarters)                                   │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │ 8 │     ●         ●                                     │   │
│  │ 6 │   ●   ●     ●   ●       ●                         │   │
│  │ 4 │ ●       ● ●       ● ● ●   ●                       │   │
│  │ 2 │                           ● ●                     │   │
│  │ 0 └─Q3──Q4──Q1──Q2──Q3──Q4──Q1──Q2──Q3──Q4──Q1──Q2─┘   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│  Investment by Theme                ROI Performance             │
│  ┌─────────────────────┐            ┌─────────────────────────┐ │
│  │ Customer Exp   40%  │            │ Target ROI:     25%     │ │
│  │ Operational Ex 25%  │            │ Actual ROI:     32%     │ │
│  │ New Products   20%  │            │ Best Epic:     180%     │ │
│  │ Technology     15%  │            │ Worst Epic:     12%     │ │
│  └─────────────────────┘            └─────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### Business Value Tracking

For this separate fictional annual scenario, treat revenue impact as incremental contribution after operating costs. Assume savings do not overlap with that contribution. Simple ROI = (contribution + savings − investment) ÷ investment, shown as a percentage to one decimal. All amounts are in USD.
| Strategic Theme | Investment | Revenue Impact | Cost Savings | Total ROI |
|----------------|------------|----------------|--------------|-----------|
| Customer Experience | $2.5M | $3.2M | $800K | 60.0% |
| Operational Excellence | $1.8M | $1.1M | $1.2M | 27.8% |
| New Products | $3.2M | $4.8M | $400K | 62.5% |
| Technology Platform | $1.5M | $900K | $600K | 0.0% |

---

## Program Health Dashboard

### ART Performance Overview
```
Program Health Summary - All ARTs

ART Performance:
┌──────────────┬──────────┬──────────────┬──────────────┬────────┐
│ ART Name     │ Teams    │ PI Objectives│ Predictability│ Health │
├──────────────┼──────────┼──────────────┼──────────────┼────────┤
│ Customer ART │ 8 teams  │ 12/14 (86%)  │ 87%          │ Green  │
│ Platform ART │ 6 teams  │ 10/12 (83%)  │ 82%          │ Yellow │
│ Mobile ART   │ 7 teams  │ 15/16 (94%)  │ 91%          │ Green  │
│ Data ART     │ 5 teams  │ 8/10 (80%)   │ 78%          │ Yellow │
└──────────────┴──────────┴──────────────┴──────────────┴────────┘

Overall Program Health: 85% (Target: 80%+)
```

### Key Performance Indicators
- **PI Predictability:** (87 + 82 + 91 + 78) ÷ 4 = 84.5% across four equally weighted ARTs
- **Feature Delivery Rate:** 88% of planned features delivered
- **Quality Score:** 92% (defect rate, test coverage, tech debt)
- **Team Health:** 83% average team satisfaction

### Risk and Issue Summary
| Risk Level | Count | Top Risk | Mitigation Status |
|------------|-------|----------|------------------|
| High | 3 | External API dependency | In Progress |
| Medium | 7 | Resource constraints | Planned |
| Low | 12 | Minor technical debt | Ongoing |

---

## Value Delivery Dashboard

### Customer Outcomes
```
Customer Value Metrics - Q2 2025

Customer Satisfaction:
NPS Score:           62 ▲ (+8 from Q1)
CSAT Score:         4.2/5 ▲ (+0.3 from Q1)
Retention Rate:      94% ▲ (+2% from Q1)

Business Metrics:
Revenue Growth:      12% ▲ (vs 8% target)
Market Share:        23% ▲ (+1% from Q1)
Time to Market:     4.2 months ▼ (-1.3 months)

Operational Metrics:
System Uptime:       99.7% ▲ (+0.2% from Q1)
Response Time:       1.2s ▼ (-0.3s from Q1)
Error Rate:          0.3% ▼ (-0.2% from Q1)
```

### Feature Adoption Tracking
| Feature Category | Features Released | Adoption Rate | Business Impact |
|-----------------|------------------|---------------|-----------------|
| Customer Portal | 8 features | 67% | High |
| Mobile App | 12 features | 78% | High |
| Analytics | 5 features | 45% | Medium |
| API Platform | 6 features | 82% | High |

### Revenue Attribution

In this fictional breakdown, divide each feature amount by $5.2M. Percentages are rounded independently.
```
Revenue Attribution by Feature (Last 6 Months)

Customer Portal Features:    $1.8M (34.6%)
Mobile App Enhancements:     $1.2M (23.1%)
Payment Platform:            $0.9M (17.3%)
Analytics Suite:             $0.7M (13.5%)
API Improvements:            $0.6M (11.5%)

Total Feature-Driven Revenue: $5.2M
```

---

## Strategic Alignment Dashboard

### Theme Performance
```
Strategic Theme Alignment - 2025 Progress

Theme 1: Digital Customer Experience
├── Progress: ████████████████████ 78% complete
├── Investment: $4.2M of $5.5M budget
├── Key Results: 3 of 4 objectives achieved
└── Risk Level: Green

Theme 2: Operational Excellence  
├── Progress: ████████████████     65% complete
├── Investment: $2.8M of $3.2M budget
├── Key Results: 2 of 3 objectives achieved
└── Risk Level: Yellow

Theme 3: Market Expansion
├── Progress: ██████████████████   72% complete
├── Investment: $3.1M of $4.0M budget
├── Key Results: 4 of 5 objectives achieved
└── Risk Level: Green

Theme 4: Technology Modernization
├── Progress: ████████████         55% complete
├── Investment: $2.3M of $3.8M budget
├── Key Results: 1 of 3 objectives achieved
└── Risk Level: Red
```

<a id="okr-objectives-and-key-results-tracking"></a>
### OKR (Objectives and Key Results) Tracking
| Objective | Owner | Progress | Key Results Achieved | Status |
|-----------|-------|----------|---------------------|---------|
| Increase Customer NPS by 10 points | CPO | 80% | 2 of 3 | On Track |
| Reduce operational costs by 15% | COO | 60% | 1 of 2 | At Risk |
| Launch 3 new markets | VP Sales | 0.0% | 3 of 3 | Complete |
| Modernize core platform | CTO | 45% | 1 of 4 | Behind |

---

## Risk and Quality Dashboard

### Enterprise Risk Overview
```
Enterprise Risk Heat Map

High Impact    │ R003: Security  │ R001: Market   │ R007: Regulatory
               │ Vulnerability   │ Competition    │ Changes
               │                │                │
Medium Impact  │ R005: Talent   │ R002: Tech     │ R006: Partner
               │ Retention      │ Debt           │ Dependencies  
               │                │                │
Low Impact     │ R008: Process  │ R004: Tool     │ R009: Minor
               │ Inefficiency   │ Licensing      │ Compliance
               └────────────────┼────────────────┼────────────────
                 Low Probability  Medium Prob.    High Probability
```

### Quality Metrics Across Portfolio
| Quality Dimension | Target | Actual | Trend | Action Required |
|------------------|--------|--------|-------|-----------------|
| Code Coverage | >80% | 84% | ↑ | None |
| Security Vulnerabilities | <10 High | 3 High | ↓ | Monitor |
| Performance SLA | 99.5% | 99.7% | ↑ | None |
| Customer Defects | <50/month | 38/month | ↓ | None |
| Technical Debt Ratio | <15% | 12% | ↓ | None |

### Compliance Status
```
Regulatory Compliance Dashboard

SOX Compliance:        ████████████████████ 100%
GDPR Compliance:       ████████████████████ 100%  
SOC 2 Compliance:      ██████████████████   90%
ISO 27001:            ████████████████     80%
Industry Specific:     ██████████████████   90%

Overall Compliance Score: 92% (Target: 90%+)
```

---

## Executive Meeting Templates
<a id="monthly-executive-review-60-minutes"></a>

### Monthly Executive Review (60 minutes)

#### Agenda Template
1. **Portfolio Performance Overview** (15 minutes)
   - Epic throughput and ROI summary
   - Investment allocation vs. plan
   - Strategic theme progress

2. **Program Health Check** (15 minutes)
   - ART performance summary
   - PI predictability trends
   - Resource utilization

3. **Value Delivery Review** (15 minutes)
   - Customer outcome metrics
   - Business impact measurement
   - Feature adoption rates

4. **Strategic Alignment** (10 minutes)
   - OKR progress review
   - Market position updates
   - Competitive intelligence

5. **Risk and Decision Items** (5 minutes)
   - Escalated risks requiring attention
   - Investment decisions needed
   - Resource allocation requests

#### Executive Summary Template
**Date:** [Meeting Date]
**Portfolio Health:** [Green/Yellow/Red] - [Score]%
**Key Decisions Made:** [List major decisions]
**Actions Required:** [List follow-up actions with owners]

**Performance Highlights:**
- [Major achievement 1]
- [Major achievement 2]
- [Major achievement 3]

**Areas of Concern:**
- [Issue 1]: [Mitigation plan]
- [Issue 2]: [Mitigation plan]

**Investment Recommendations:**
- [Recommendation 1]: [Business case]
- [Recommendation 2]: [Business case]

<a id="quarterly-business-review-3-hours"></a>
### Quarterly Business Review (3 hours)

#### Extended Review Format
1. **Portfolio Performance Deep Dive** (45 minutes)
   - Detailed ROI analysis by epic
   - Investment efficiency assessment
   - Market impact evaluation

2. **Strategic Theme Assessment** (45 minutes)
   - Theme-by-theme progress review
   - OKR achievement analysis
   - Competitive positioning update

3. **Organizational Capabilities** (30 minutes)
   - SAFe maturity assessment
   - Team health and engagement
   - Skills and capacity planning

4. **Future Planning** (45 minutes)
   - Next quarter priorities
   - Resource allocation planning
   - Risk mitigation strategies

5. **Stakeholder Feedback** (15 minutes)
   - Customer feedback summary
   - Market intelligence
   - Partner ecosystem updates

---

## Dashboard Implementation Guide

### Technology Requirements

#### Minimum Technical Stack
- **Data Sources:** Jira, Azure DevOps, Rally, financial systems
- **ETL/Integration:** Power Query, Zapier, or custom APIs
- **Visualization:** Power BI, Tableau, or Grafana
- **Hosting:** Cloud platform (Azure, AWS, GCP)

#### Advanced Implementation
- **Real-time Data:** Streaming analytics, event processing
- **Machine Learning:** Predictive analytics, anomaly detection
- **Mobile Access:** Responsive design, native apps
- **Integration:** ERP, CRM, marketing automation systems

### Data Integration Architecture
```
Executive Dashboard Data Flow

Source Systems     │ Integration Layer │ Analytics Layer  │ Presentation
                  │                   │                  │
┌─────────────┐   │ ┌───────────────┐ │ ┌─────────────┐  │ ┌─────────────┐
│ Jira/ADO    │──▶│ │ Data Lake     │─│▶│ Analytics   │──│▶│ Executive   │
│ Financial   │   │ │ (Raw Data)    │ │ │ Engine      │  │ │ Dashboards  │
│ Customer    │   │ │               │ │ │             │  │ │             │
│ Systems     │   │ │ Data Warehouse│ │ │ ML Models   │  │ │ Mobile Apps │
│ HR/Survey   │   │ │ (Clean Data)  │ │ │             │  │ │             │
└─────────────┘   │ └───────────────┘ │ └─────────────┘  │ └─────────────┘
                  │                   │                  │
                  │ ETL/Streaming     │ Real-time        │ Role-based
                  │ Processing        │ Analytics        │ Access
```

### Success Metrics for Dashboard Adoption

Illustrative pilot targets. Compare like decisions before and after the pilot.
- **Executive Engagement:** 80%+ executives using dashboards weekly
- **Decision Speed:** 25% reduction in median decision time
- **Data Accuracy:** 95%+ accuracy in reported metrics
- **User Satisfaction:** 4.0+ rating on dashboard usability

---

## Customization Guidelines

### Organization Size Adaptations

<a id="small-organization-1-3-arts"></a>
#### Small Organization (1-3 ARTs)
- **Simplified Metrics:** Focus on essential KPIs only
- **Manual Updates:** Weekly/monthly manual data entry acceptable
- **Basic Visualization:** Simple charts and tables
- **Combined Dashboards:** Merge program and portfolio views

<a id="medium-organization-4-10-arts"></a>
#### Medium Organization (4-10 ARTs)
- **Standard Implementation:** Full dashboard suite
- **Semi-automated:** Mix of automated and manual data
- **Role-based Views:** Different dashboards by role
- **Regular Reviews:** Weekly operational, monthly strategic

<a id="large-organization-10-arts"></a>
#### Large Organization (10+ ARTs)
- **Enterprise Platform:** Full automation and integration
- **Real-time Data:** Live dashboards with alerts
- **Advanced Analytics:** Predictive modeling and ML
- **Custom Solutions:** Industry-specific adaptations

### Industry Customizations

#### Technology Companies
- **Technical Metrics:** Code quality, deployment frequency, MTTR
- **Innovation Tracking:** R&D investment, patent applications
- **Market Metrics:** User growth, feature adoption, churn

#### Financial Services
- **Regulatory Metrics:** Compliance scores, audit readiness
- **Risk Metrics:** Operational risk, security incidents
- **Business Metrics:** Transaction volumes, processing costs

<a id="healthcarelife-sciences"></a>
#### Healthcare/Life Sciences
- **Safety Metrics:** Patient safety incidents, adverse events
- **Compliance Metrics:** FDA, HIPAA, clinical trial compliance
- **Outcome Metrics:** Patient outcomes, care quality measures

---

## Related Resources

### SAFe Framework Templates
- [PI Planning Template](../../domains/delivery/methodology-frameworks/agile-scrum/scaling-frameworks/safe/pi_planning_template.md)
- [Portfolio Kanban Template](../../domains/delivery/methodology-frameworks/agile-scrum/scaling-frameworks/safe/portfolio_kanban_template.md)
- [ART Coordination Template](../../domains/delivery/methodology-frameworks/agile-scrum/scaling-frameworks/safe/art_coordination_template.md)
- [SAFe Metrics Dashboard](../../domains/delivery/methodology-frameworks/agile-scrum/scaling-frameworks/safe/metrics_dashboard_template.md)

### Business Stakeholder Resources
- [Executive Communication Templates](../executive-dashboards/README.md)
- [Business Case Templates](../../domains/planning/templates/traditional/Traditional/Templates/business_case_template.md)
- [ROI Tracking Templates](../../Traditional/Knowledge_Areas/Project_Cost_Management/roi_tracking_template.md)

### External Resources
- [SAFe Measurement Guide](https://scaledagile.com/guidance/measure/)
- [Lean Portfolio Management](https://scaledagile.com/lean-portfolio-management/)
- [SAFe Business Agility Assessment](https://scaledagile.com/assessment/)

---

## Version History
| Version | Date | Changes | Author |
|---------|------|---------|--------|
| 1.0 | [Date] | Initial executive dashboard collection | [Author] |

---

*This dashboard collection is part of the PM Tools Templates library. For more information and additional templates, visit [repository root](../../README.md).*

