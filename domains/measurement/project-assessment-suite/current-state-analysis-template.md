---
title: "Current State Analysis Template"
methodology: "universal"
complexity: "intermediate"
process_group: "initiating"
industry: "financial"
role: "stakeholder"
tags: ["initiating", "risk-management", "stakeholder-management", "communication", "planning", "quality"]
version: "1.0.0"
owner: "mirichard"
updated: "2025-08-06"
estimated_completion_time: "30-45 minutes"
primary_principles: ["evidence-based-decisions", "systems-thinking"]
secondary_principles: ["continuous-learning"]
principle_rationale: "Establishes a current-state baseline across processes, technology, capabilities and performance to identify connected improvement needs."
---


# Current State Analysis Template

## When to Use

- At the start of an assessment or transformation when the existing operating state is unclear.
- When process, technology, capability, and performance evidence must establish a baseline.

## When NOT to Use

- To describe the desired future as though it were observed current performance.
- Do not report sample values, unsupported ratings, or missing data as verified performance. See [Metric without source](../../../docs/principles/anti-patterns.md#metric-source).

## Pairs Well With

- [Future State Blueprint Template](../../../domains/measurement/project-assessment-suite/future-state-blueprint-template.md).
- [Gap Analysis Matrix Template](../../../domains/measurement/project-assessment-suite/gap-analysis-matrix-template.md).

Selection context: Measurement domain; universal methodology; intermediate complexity. Match the situations above to project phase, risk, team size, and industry using the [decision-engine context model](../../../meta/architecture-research/800-801-context-assessment-model.md).

## Overview

This template provides a comprehensive framework for analyzing the current state of an organization, process, system, or project before initiating change or transformation efforts. Use this analysis to establish baseline metrics, identify improvement opportunities, and inform strategic planning decisions.

## Executive Summary

### Current State Overview
- **Assessment Date:** {{ assessment_date }}
- **Assessment Scope:** {{ scope_description }}
- **Assessment Team:** {{ team_members }}
- **Executive Sponsor:** {{ sponsor_name }}
- **Analysis Period:** {{ analysis_period }}

### Key Findings Summary
- **Overall Maturity Score:** {{ maturity_score }}/100
- **Critical Issues Identified:** {{ critical_issues_count }}
- **Immediate Opportunities:** {{ opportunity_count }}
- **Recommended Priority Level:** {{ priority_level }}

## 1. Organizational Assessment

### 1.1 Organizational Structure Analysis

#### Current Organizational Chart
```
[Include visual representation of current structure]

CEO/Executive Level:
├── {{ department1 }} - {{ department1_head }}
├── {{ department2 }} - {{ department2_head }}
└── {{ department3 }} - {{ department3_head }}
```

#### Roles and Responsibilities Matrix

| Role/Position | Primary Responsibilities | Decision Authority Level | Key Stakeholders |
|---------------|--------------------------|-------------------------|-------------------|
| {{ role1 }} | {{ responsibilities1 }} | {{ authority1 }} | {{ stakeholders1 }} |
| {{ role2 }} | {{ responsibilities2 }} | {{ authority2 }} | {{ stakeholders2 }} |
| {{ role3 }} | {{ responsibilities3 }} | {{ authority3 }} | {{ stakeholders3 }} |

#### Organizational Health Indicators

**Structure Assessment:**
- **Clarity of Roles:** {{ role_clarity_score }}/10
- **Decision-Making Speed:** {{ decision_speed_score }}/10
- **Communication Effectiveness:** {{ communication_score }}/10
- **Cross-Functional Collaboration:** {{ collaboration_score }}/10

**Resource Allocation:**
- **Budget Utilization:** {{ budget_utilization }}%
- **Resource Efficiency:** {{ resource_efficiency_score }}/10
- **Capacity Utilization:** {{ capacity_utilization }}%
- **Skill Gap Assessment:** {{ skill_gap_score }}/10

### 1.2 Culture and Change Readiness

#### Culture Assessment Dimensions

**Current Culture Characteristics:**
- **Innovation Orientation:** {{ innovation_score }}/10
- **Risk Tolerance:** {{ risk_tolerance_score }}/10
- **Collaboration Level:** {{ collaboration_level_score }}/10
- **Customer Focus:** {{ customer_focus_score }}/10
- **Performance Orientation:** {{ performance_score }}/10

**Change Readiness Indicators:**
- **Leadership Support:** {{ leadership_support_score }}/10
- **Employee Engagement:** {{ engagement_score }}/10
- **Change History Success:** {{ change_history_score }}/10
- **Communication Quality:** {{ communication_quality_score }}/10

#### Stakeholder Analysis

| Stakeholder Group | Influence Level | Support Level | Resistance Level | Engagement Strategy |
|-------------------|----------------|---------------|------------------|-------------------|
| {{ stakeholder1 }} | {{ influence1 }} | {{ support1 }} | {{ resistance1 }} | {{ strategy1 }} |
| {{ stakeholder2 }} | {{ influence2 }} | {{ support2 }} | {{ resistance2 }} | {{ strategy2 }} |
| {{ stakeholder3 }} | {{ influence3 }} | {{ support3 }} | {{ resistance3 }} | {{ strategy3 }} |

## 2. Process Analysis

### 2.1 Current Process Mapping

#### Core Business Processes

**Process 1: {{ process1_name }}**
- **Process Owner:** {{ process1_owner }}
- **Key Activities:** {{ process1_activities }}
- **Input Sources:** {{ process1_inputs }}
- **Output Deliverables:** {{ process1_outputs }}
- **Current Performance:** {{ process1_performance }}

**Process 2: {{ process2_name }}**
- **Process Owner:** {{ process2_owner }}
- **Key Activities:** {{ process2_activities }}
- **Input Sources:** {{ process2_inputs }}
- **Output Deliverables:** {{ process2_outputs }}
- **Current Performance:** {{ process2_performance }}

#### Process Efficiency Metrics

| Process | Cycle Time | Error Rate | Cost per Transaction | Customer Satisfaction |
|---------|------------|------------|---------------------|----------------------|
| {{ process_a }} | {{ cycle_time_a }} | {{ error_rate_a }} | {{ cost_a }} | {{ satisfaction_a }} |
| {{ process_b }} | {{ cycle_time_b }} | {{ error_rate_b }} | {{ cost_b }} | {{ satisfaction_b }} |
| {{ process_c }} | {{ cycle_time_c }} | {{ error_rate_c }} | {{ cost_c }} | {{ satisfaction_c }} |

### 2.2 Process Maturity Assessment

#### Maturity Levels by Process Area

**Project Management Maturity:**
- **Planning:** {{ planning_maturity }}/5 ({{ planning_description }})
- **Execution:** {{ execution_maturity }}/5 ({{ execution_description }})
- **Monitoring:** {{ monitoring_maturity }}/5 ({{ monitoring_description }})
- **Closure:** {{ closure_maturity }}/5 ({{ closure_description }})

**Quality Management Maturity:**
- **Quality Planning:** {{ quality_planning_maturity }}/5
- **Quality Assurance:** {{ quality_assurance_maturity }}/5
- **Quality Control:** {{ quality_control_maturity }}/5
- **Continuous Improvement:** {{ improvement_maturity }}/5

#### Process Pain Points and Bottlenecks

**Critical Issues:**
1. **{{ pain_point1 }}**
   - Impact: {{ impact1 }}
   - Frequency: {{ frequency1 }}
   - Root Cause: {{ root_cause1 }}

2. **{{ pain_point2 }}**
   - Impact: {{ impact2 }}
   - Frequency: {{ frequency2 }}
   - Root Cause: {{ root_cause2 }}

3. **{{ pain_point3 }}**
   - Impact: {{ impact3 }}
   - Frequency: {{ frequency3 }}
   - Root Cause: {{ root_cause3 }}

## 3. Technology and Systems Analysis

### 3.1 Current Technology Infrastructure

#### System Inventory

| System Name | Primary Function | Users | Age | Health Status | Integration Level |
|-------------|------------------|-------|-----|---------------|-------------------|
| {{ system1 }} | {{ function1 }} | {{ users1 }} | {{ age1 }} | {{ health1 }} | {{ integration1 }} |
| {{ system2 }} | {{ function2 }} | {{ users2 }} | {{ age2 }} | {{ health2 }} | {{ integration2 }} |
| {{ system3 }} | {{ function3 }} | {{ users3 }} | {{ age3 }} | {{ health3 }} | {{ integration3 }} |

#### Technology Performance Metrics

**System Availability:**
- **Uptime:** {{ uptime_percentage }}%
- **Mean Time to Recovery (MTTR):** {{ mttr_hours }} hours
- **Mean Time Between Failures (MTBF):** {{ mtbf_days }} days
- **User Satisfaction:** {{ tech_satisfaction_score }}/10

**Data Quality and Management:**
- **Data Accuracy:** {{ data_accuracy }}%
- **Data Completeness:** {{ data_completeness }}%
- **Data Integration:** {{ data_integration_score }}/10
- **Reporting Capability:** {{ reporting_capability_score }}/10

### 3.2 Technical Debt and Modernization Needs

#### Technical Debt Assessment

**Categories of Technical Debt:**
- **Legacy System Debt:** {{ legacy_debt_score }}/10
- **Integration Debt:** {{ integration_debt_score }}/10
- **Security Debt:** {{ security_debt_score }}/10
- **Performance Debt:** {{ performance_debt_score }}/10

**Modernization Priority Matrix:**

| System/Component | Business Impact | Technical Risk | Modernization Effort | Priority Level |
|------------------|----------------|----------------|----------------------|----------------|
| {{ component1 }} | {{ business_impact1 }} | {{ tech_risk1 }} | {{ effort1 }} | {{ priority1 }} |
| {{ component2 }} | {{ business_impact2 }} | {{ tech_risk2 }} | {{ effort2 }} | {{ priority2 }} |
| {{ component3 }} | {{ business_impact3 }} | {{ tech_risk3 }} | {{ effort3 }} | {{ priority3 }} |

## 4. Performance Metrics and KPIs

### 4.1 Current Performance Dashboard

#### Business Performance Metrics

**Financial Performance:**
- **Revenue:** ${{ current_revenue }} ({{ revenue_trend }} vs last period)
- **Cost per Unit:** ${{ cost_per_unit }} ({{ cost_trend }})
- **Profit Margin:** {{ profit_margin }}% ({{ margin_trend }})
- **ROI:** {{ current_roi }}% ({{ roi_trend }})

**Operational Performance:**
- **Customer Satisfaction:** {{ customer_satisfaction }}% ({{ satisfaction_trend }})
- **Quality Metrics:** {{ quality_score }}/10 ({{ quality_trend }})
- **Delivery Performance:** {{ delivery_performance }}% ({{ delivery_trend }})
- **Productivity Index:** {{ productivity_index }} ({{ productivity_trend }})

#### Capability Maturity Metrics

**Project Management Capabilities:**
- **On-Time Delivery:** {{ ontime_delivery }}%
- **Budget Adherence:** {{ budget_adherence }}%
- **Scope Management:** {{ scope_management_score }}/10
- **Risk Management:** {{ risk_management_score }}/10

**Resource Management:**
- **Resource Utilization:** {{ resource_utilization }}%
- **Skill Coverage:** {{ skill_coverage }}%
- **Training Effectiveness:** {{ training_effectiveness_score }}/10
- **Employee Retention:** {{ retention_rate }}%

### 4.2 Benchmarking Analysis

#### Industry Comparison

| Metric | Current Performance | Industry Average | Best in Class | Gap Analysis |
|--------|-------------------|------------------|---------------|--------------|
| {{ metric1 }} | {{ current1 }} | {{ industry1 }} | {{ best1 }} | {{ gap1 }} |
| {{ metric2 }} | {{ current2 }} | {{ industry2 }} | {{ best2 }} | {{ gap2 }} |
| {{ metric3 }} | {{ current3 }} | {{ industry3 }} | {{ best3 }} | {{ gap3 }} |

## 5. Risk and Compliance Assessment

### 5.1 Current Risk Profile

#### Risk Categories and Assessment

**Operational Risks:**
- **Process Risks:** {{ process_risk_level }}
- **Technology Risks:** {{ technology_risk_level }}
- **Resource Risks:** {{ resource_risk_level }}
- **Quality Risks:** {{ quality_risk_level }}

**Strategic Risks:**
- **Market Risks:** {{ market_risk_level }}
- **Competitive Risks:** {{ competitive_risk_level }}
- **Regulatory Risks:** {{ regulatory_risk_level }}
- **Financial Risks:** {{ financial_risk_level }}

#### Risk Register Summary

| Risk ID | Risk Description | Probability | Impact | Risk Level | Mitigation Status |
|---------|------------------|-------------|--------|------------|-------------------|
| {{ risk1_id }} | {{ risk1_desc }} | {{ prob1 }} | {{ impact1 }} | {{ level1 }} | {{ mitigation1 }} |
| {{ risk2_id }} | {{ risk2_desc }} | {{ prob2 }} | {{ impact2 }} | {{ level2 }} | {{ mitigation2 }} |
| {{ risk3_id }} | {{ risk3_desc }} | {{ prob3 }} | {{ impact3 }} | {{ level3 }} | {{ mitigation3 }} |

### 5.2 Compliance and Governance

#### Regulatory Compliance Status

**Compliance Framework Assessment:**
- **Industry Standards:** {{ industry_compliance_score }}/10
- **Data Protection:** {{ data_protection_score }}/10
- **Financial Controls:** {{ financial_controls_score }}/10
- **Quality Standards:** {{ quality_standards_score }}/10

**Governance Effectiveness:**
- **Decision-Making Process:** {{ decision_process_score }}/10
- **Oversight Mechanisms:** {{ oversight_score }}/10
- **Accountability Structures:** {{ accountability_score }}/10
- **Audit and Review Process:** {{ audit_process_score }}/10

## 6. SWOT Analysis

### Strengths
- **{{ strength1 }}:** {{ strength1_description }}
- **{{ strength2 }}:** {{ strength2_description }}
- **{{ strength3 }}:** {{ strength3_description }}

### Weaknesses
- **{{ weakness1 }}:** {{ weakness1_description }}
- **{{ weakness2 }}:** {{ weakness2_description }}
- **{{ weakness3 }}:** {{ weakness3_description }}

### Opportunities
- **{{ opportunity1 }}:** {{ opportunity1_description }}
- **{{ opportunity2 }}:** {{ opportunity2_description }}
- **{{ opportunity3 }}:** {{ opportunity3_description }}

### Threats
- **{{ threat1 }}:** {{ threat1_description }}
- **{{ threat2 }}:** {{ threat2_description }}
- **{{ threat3 }}:** {{ threat3_description }}

## 7. Gap Analysis and Recommendations

### 7.1 Critical Gaps Identified

#### High-Priority Gaps

**Gap 1: {{ gap1_name }}**
- **Current State:** {{ gap1_current }}
- **Desired State:** {{ gap1_desired }}
- **Impact:** {{ gap1_impact }}
- **Effort to Close:** {{ gap1_effort }}

**Gap 2: {{ gap2_name }}**
- **Current State:** {{ gap2_current }}
- **Desired State:** {{ gap2_desired }}
- **Impact:** {{ gap2_impact }}
- **Effort to Close:** {{ gap2_effort }}

### 7.2 Improvement Roadmap

#### Short-term Recommendations (0-6 months)
1. **{{ shortterm_rec1 }}**
   - **Expected Impact:** {{ shortterm_impact1 }}
   - **Resource Requirements:** {{ shortterm_resources1 }}
   - **Success Metrics:** {{ shortterm_metrics1 }}

2. **{{ shortterm_rec2 }}**
   - **Expected Impact:** {{ shortterm_impact2 }}
   - **Resource Requirements:** {{ shortterm_resources2 }}
   - **Success Metrics:** {{ shortterm_metrics2 }}

#### Medium-term Recommendations (6-18 months)
1. **{{ mediumterm_rec1 }}**
   - **Expected Impact:** {{ mediumterm_impact1 }}
   - **Resource Requirements:** {{ mediumterm_resources1 }}
   - **Success Metrics:** {{ mediumterm_metrics1 }}

#### Long-term Recommendations (18+ months)
1. **{{ longterm_rec1 }}**
   - **Expected Impact:** {{ longterm_impact1 }}
   - **Resource Requirements:** {{ longterm_resources1 }}
   - **Success Metrics:** {{ longterm_metrics1 }}

## 8. Implementation Considerations

### 8.1 Change Readiness Assessment
- **Leadership Commitment:** {{ leadership_commitment_score }}/10
- **Resource Availability:** {{ resource_availability_score }}/10
- **Change Capacity:** {{ change_capacity_score }}/10
- **Cultural Readiness:** {{ cultural_readiness_score }}/10

### 8.2 Success Factors and Risks
**Critical Success Factors:**
- {{ success_factor1 }}
- {{ success_factor2 }}
- {{ success_factor3 }}

**Implementation Risks:**
- {{ implementation_risk1 }}
- {{ implementation_risk2 }}
- {{ implementation_risk3 }}

## Appendices

### Appendix A: Data Collection Methods
- **Interviews Conducted:** {{ interview_count }}
- **Surveys Administered:** {{ survey_count }}
- **Workshops Facilitated:** {{ workshop_count }}
- **Documentation Reviewed:** {{ documentation_count }}

### Appendix B: Detailed Metrics and Data
[Include detailed supporting data, charts, and analysis]

### Appendix C: Stakeholder Feedback Summary
[Include consolidated feedback from key stakeholders]


## Related Resources

- [Future State Blueprint Template](./future-state-blueprint-template.md)
- [Gap Analysis Framework](gap-analysis-matrix-template.md)
- [Process Maturity Assessment](./process-maturity-assessment-template.md)
- [Risk Assessment Template](../../uncertainty/project-lifecycle/02-planning/risk-management/enterprise-risk-assessment-template.md)


**Assessment Date:** {{ assessment_date }}
**Document Version:** 1.0
**Next Review Date:** {{ next_review_date }}
**Prepared By:** {{ assessment_team }}
**Approved By:** {{ approver_name }}

