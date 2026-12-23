const path = require('path');
const chalk = require('chalk');
const oraImport = require('ora');
const ora = oraImport.default || oraImport;
const inquirer = require('inquirer');
const IntegrationManager = require('./integrations');
const nativeFs = require('node:fs');
const { initializeProjectRoot, createProjectDirectory, simpleName, readTemplate, writeProjectComponents } = require('./safe-project-files');

const TEMPLATE_SOURCE_MAP = Object.freeze({
  agile: 'role-based-toolkits/scrum-master/agile-ceremonies',
  traditional: 'Traditional/Templates',
  hybrid: 'Hybrid/Templates'
});

// Stable output names can differ from the maintained source. Do not fall
// through to legacy migration pointers when a mapped source is unavailable.
const SOURCES = new Map(Object.entries({
  'product_backlog_template.md': 'domains/delivery/templates/agile/product_backlog_template.md',
  'sprint_planning_template.md': 'domains/delivery/templates/agile/sprint_planning_template.md',
  'sprint_retrospective_template.md': 'domains/team/templates/agile/sprint_retrospective_template.md',
  'user_story_template.md': 'domains/uncertainty/role-based-toolkits/product-owner/user-story-template.md',
  'project-charter-simple.md': 'quick-start-kits/first-time-pm-starter/project-charter-simple.md',
  'traditional-project-charter-template.md': 'domains/planning/project-lifecycle/01-initiation/project-charter/traditional-project-charter-template.md',
  'project_charter_template.md': 'domains/planning/templates/traditional/Traditional/Process_Groups/Initiating/project_charter_template.md',
  'project_management_plan_template.md': 'domains/delivery/templates/traditional/Traditional/Process_Groups/Planning/project_management_plan_template.md',
  'work_breakdown_structure_template.md': 'domains/delivery/templates/traditional/Traditional/Process_Groups/Planning/work_breakdown_structure_template.md',
  'status_report_template.md': 'domains/uncertainty/project-lifecycle/04-monitoring-control/progress-tracking/status-report-template.md',
  'hybrid_project_charter_template.md': 'domains/planning/templates/hybrid/Hybrid/Templates/hybrid_project_charter_template.md',
  'hybrid_release_planning_template.md': 'domains/delivery/templates/hybrid/Hybrid/Templates/hybrid_release_planning_template.md',
  'integrated_change_strategy_template.md': 'domains/delivery/templates/hybrid/Hybrid/Templates/integrated_change_strategy_template.md',
  'progressive_acceptance_plan_template.md': 'domains/delivery/templates/hybrid/Hybrid/Templates/progressive_acceptance_plan_template.md',
  'risk_register_template.md': 'domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md',
  'change_request_template.md': 'domains/delivery/templates/traditional/Traditional/Templates/change_request_template.md',
  'team_performance_assessment_template.md': 'domains/team/templates/traditional/Traditional/Process_Groups/Executing/team_performance_assessment_template.md',
  'construction_project_charter.md': 'industry_templates/construction/construction_project_charter.md',
  'construction_risk_register.md': 'industry_templates/construction/construction_risk_register.md',
  'software_project_charter.md': 'industry_templates/software_development/software_project_charter.md',
  'software_risk_register.md': 'industry_templates/software_development/software_risk_register.md',
  'it_project_charter.md': 'industry_templates/information_technology/it_project_charter.md',
  'it_risk_register.md': 'industry_templates/information_technology/it_risk_register.md',
  'financial_services_project_charter.md': 'industry_templates/financial_services/financial_services_project_charter.md',
  'healthcare_risk_register.md': 'industry_templates/healthcare_pharmaceutical/healthcare_risk_register.md'
}));
const COMMUNICATION = new Map([
  [TEMPLATE_SOURCE_MAP.agile, 'templates/agile/stakeholder_communication_planning.md'],
  [TEMPLATE_SOURCE_MAP.traditional, 'templates/traditional/Traditional/Process_Groups/Planning/stakeholder_communication_planning.md'],
  [TEMPLATE_SOURCE_MAP.hybrid, 'templates/hybrid/Hybrid/Templates/stakeholder_communication_planning.md']
]);

function projectSlug(name) {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 100) || 'project';
}

const ALLOWED_TEMPLATE_ROOTS = new Set([
  ...Object.values(TEMPLATE_SOURCE_MAP),
  'Waterfall/Templates',
  'Agile/Templates'
]);

// Both source lookups and output names are portable single components. A
// filename must not identify a Windows device or alternate data stream.
function sanitizeTemplateName(value) {
  const name = simpleName(value);
  if (/[<>:"|?*]/.test(name) || /[. ]$/.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i.test(name) ||
      Buffer.byteLength(name, 'utf8') > 255) {
    throw new Error('Invalid portable template filename');
  }
  return name;
}

function sanitizeTemplateSourceMap(value) {
  if (!ALLOWED_TEMPLATE_ROOTS.has(value)) throw new Error('Unsupported template source root');
  return value;
}

function sanitizeIndustryPrefix(name) {
  const prefix = name.split('_')[0];
  if (!prefix || prefix === '.' || prefix === '..') return null;
  try { return sanitizeTemplateName(prefix); } catch { return null; }
}

class TemplateGenerator {
  constructor() {
    this.rootPath = path.resolve(__dirname, '../../..');
  }

  async selectCharter({ templates }) {
    const charters = templates.filter(name => name.includes('charter'));
    if (!charters.length) return templates;
    const choices = new Map([
      ['project-charter-simple.md', 'First discussion — short editable draft'],
      ['traditional-project-charter-template.md', 'Small bounded predictive project — scope, milestones and sponsor decision'],
      ['project_charter_template.md', 'Formal governance — delegated spending and governance boards']
    ]);
    for (const name of charters) {
      if (!choices.has(name)) choices.set(name, name.startsWith('hybrid_')
        ? 'Hybrid delivery — combine iteration and phase decisions'
        : 'Industry draft — tailor the sector-specific example to your project');
    }
    const { charter } = await inquirer.prompt([{
      type: 'list', name: 'charter', message: 'Choose a Charter draft. Sponsor approval is separate.',
      choices: [
        ...Array.from(choices, ([value, label]) => ({ value, name: label + ' (' + value + ')' })),
        ...(charters.length > 1 ? [{ value: 'compare', name: 'Compare original recommendations side by side: ' + charters.join(', ') }] : []),
        { value: 'cancel', name: 'Cancel generation' }
      ]
    }]);
    if (charter === 'compare') return templates;
    if (!choices.has(charter)) return null;
    return [charter, ...templates.filter(name => !charters.includes(name))];
  }

  async chooseDestination(assessment) {

    const { outputDir } = await inquirer.prompt([
      {
        type: 'input',
        name: 'outputDir',
        message: 'Where would you like to create the project directory?',
        default: `./${projectSlug(assessment.projectName)}`
      }
    ]);

    // This prompt selects the root itself. Reject ambiguous traversal before
    // resolving it, and let the shared directory guard check every ancestor.
    if (typeof outputDir !== 'string' || !outputDir.trim() || /[\x00-\x1f\x7f]/.test(outputDir) ||
        outputDir.split(/[\\/]/).includes('..') || /^[A-Za-z]:(?![\\/])/.test(outputDir) ||
        /^[\\/]{2}/.test(outputDir)) {
      throw new Error('Choose an absolute or relative local project directory without parent traversal.');
    }
    const projectPath = initializeProjectRoot(outputDir);

    if (nativeFs.readdirSync(projectPath).length) {
      throw new Error('Choose a new or empty project directory to preserve existing files.');
    }
    nativeFs.accessSync(projectPath, nativeFs.constants.W_OK);
    return projectPath;
  }

  async generateTemplates(assessment, recommendation, { retry = false } = {}) {
    console.log(chalk.blue('\n📁 Setting up your project templates...'));

    const prepared = this.prepareTemplates(assessment, recommendation);
    if (!prepared.length || prepared.length !== recommendation.templates.length) {
      throw new Error('Missing required template source. Use a complete repository checkout.');
    }
    let projectPath;
    for (;;) {
      try {
        projectPath = await this.chooseDestination(assessment);
        break;
      } catch (error) {
        if (!retry || error.isTtyError || error.name === 'ExitPromptError') throw error;
        console.warn('Destination unavailable:', error.message);
        const answer = await inquirer.prompt([{
          type: 'confirm', name: 'retry', default: true,
          message: 'Try another local directory with these answers? Decline to cancel without recording.'
        }]);
        if (!answer.retry) return null;
      }
    }
    const integrationManager = new IntegrationManager();
    const plan = await integrationManager.chooseIntegrations();
    if (!plan) return null;
    if (nativeFs.readdirSync(projectPath).length) {
      throw new Error('Project directory changed during review. Existing files preserved.');
    }
    // Create project directory structure
    await this.createProjectStructure(projectPath, assessment, recommendation);
    
    // Copy and customize templates
    this.writeTemplates(projectPath, prepared);
    
    // Generate project README
    await this.generateProjectReadme(projectPath, assessment, recommendation);
    
    // Generate setup instructions
    await this.generateSetupInstructions(projectPath, assessment, recommendation);
    
    // Setup integrations
    await integrationManager.setupIntegrations(projectPath, assessment, recommendation, plan);
    
    console.log(chalk.green('\n✅ Local files created. No remote integration has been verified.'));
    console.log(chalk.white(`📁 Project created at: ${projectPath}`));
    console.log(chalk.white('📋 See README.md in the project directory for next steps.'));
    if (nativeFs.readdirSync(projectPath, { withFileTypes: true }).some(entry => entry.name === 'integrations' && entry.isDirectory())) {
      console.log(chalk.white('Check integrations/ for selected tool setup guides.'));
    }
    return prepared.map(item => item.name);
  }

  async createProjectStructure(projectPath, assessment, recommendation) {
    projectPath = initializeProjectRoot(projectPath);
    const spinner = ora('Creating project structure...').start();
    
    const directories = [
      'templates',
      'docs',
      'planning',
      'reports',
      'meetings'
    ];

    // Add methodology-specific directories
    if (recommendation.methodology === 'agile') {
      directories.push('sprints', 'backlog', 'retrospectives');
    } else if (recommendation.methodology === 'traditional') {
      directories.push('phases', 'deliverables', 'approvals');
    } else if (recommendation.methodology === 'hybrid') {
      directories.push('iterations', 'milestones', 'releases');
    }

    // Add industry-specific directories
    if (assessment.industry === 'software_development') {
      directories.push('architecture', 'testing', 'deployment');
    } else if (assessment.industry === 'construction') {
      directories.push('permits', 'inspections', 'materials');
    } else if (assessment.industry === 'healthcare_pharmaceutical') {
      directories.push('compliance', 'validation', 'regulatory');
    }

    for (const dir of directories) {
      createProjectDirectory(projectPath, dir);
    }
    
    spinner.succeed('Project structure created');
  }

  async copyTemplates(projectPath, assessment, recommendation) {
    projectPath = initializeProjectRoot(projectPath);
    return this.writeTemplates(projectPath, this.prepareTemplates(assessment, recommendation));
  }

  prepareTemplates(assessment, recommendation) {
    const templateMap = this.getTemplateSourceMap(recommendation.methodology);
    const prepared = [];
    for (const template of recommendation.templates) {
      const name = sanitizeTemplateName(template);
      const source = this.readTemplateSource(name, templateMap);
      if (!source) continue;
      let content = source.content.toString('utf8');
      if (!content.trim() || /^\s*\*{0,2}Canonical location:?\*{0,2}\s*\[/im.test(content)) {
        throw new Error('A required template is empty or points to a legacy location.');
      }
      if (source.relative) {
        // A standalone draft no longer lives next to its repository references.
        content = content.replace(/\]\(((?:\.\.\/|\.\/)[^\s)]+|[\w.-]+\.md(?:#[\w-]+)?)\)/g, (match, target) => {
          const normalized = path.posix.join(path.posix.dirname(source.relative), target);
          if (normalized.startsWith('../')) throw new Error('Template reference outside the repository');
          return '](https://github.com/mirichard/pm-tools-templates/blob/main/' + normalized + ')';
        });
        content = content.replace(/^# .+$/m, title => title + '\n\n> Draft for {{PROJECT_NAME}}. Replace illustrative details before sharing.');
      }
      prepared.push({ name, content: this.customizeTemplate(content, assessment, recommendation) });
    }
    return prepared;
  }

  writeTemplates(projectPath, prepared) {
    projectPath = initializeProjectRoot(projectPath);
    for (const { name, content } of prepared) {
      writeProjectComponents(projectPath, ['templates', sanitizeTemplateName(name)], content);
    }
    return prepared.length;
  }

  getTemplateSourceMap(methodology) {
    return Object.hasOwn(TEMPLATE_SOURCE_MAP, methodology)
      ? TEMPLATE_SOURCE_MAP[methodology] : TEMPLATE_SOURCE_MAP.traditional;
  }

  readTemplateSource(templateName, templateMap) {
    const canonicalRoot = nativeFs.realpathSync(this.rootPath);
    const name = sanitizeTemplateName(templateName);
    const sourceMap = sanitizeTemplateSourceMap(templateMap);
    const relative = name === 'stakeholder_communication_planning.md'
      ? COMMUNICATION.get(sourceMap) : SOURCES.get(name);
    if (relative) {
      const content = readTemplate(canonicalRoot, relative);
      if (content === null) throw new Error('Missing required template: ' + name);
      return { sourcePath: path.join(canonicalRoot, relative), relative, content };
    }
    const prefix = sanitizeIndustryPrefix(name);
    const candidatePaths = [
      path.join(sourceMap, name),
      path.join('Waterfall/Templates', name),
      path.join('Agile/Templates', name),
      path.join('Hybrid/Templates', name)
    ];
    if (prefix !== null) candidatePaths.push(path.join('industry_templates', prefix, name));

    // Every candidate is assembled from approved source roots and verified
    // single components. The shared reader verifies containment, links,
    // regular-file identity and the template byte limit as it reads.
    for (const relative of new Set(candidatePaths)) {
      const content = readTemplate(canonicalRoot, relative);
      if (content !== null) return { sourcePath: path.join(canonicalRoot, relative), content };
    }
    return null;
  }

  findTemplateSource(templateName, templateMap) {
    return this.readTemplateSource(templateName, templateMap)?.sourcePath ?? null;
  }

  customizeTemplate(content, assessment, recommendation) {
    // Replace placeholders with project-specific information
    const replacements = {
      '{{PROJECT_NAME}}': assessment.projectName,
      '{{METHODOLOGY}}': recommendation.methodology.toUpperCase(),
      '{{INDUSTRY}}': assessment.industry.replace('_', ' ').toUpperCase(),
      '{{TEAM_SIZE}}': assessment.teamSize.toUpperCase(),
      '{{COMPLEXITY}}': assessment.complexity.replace('_', ' ').toUpperCase(),
      '{{CHANGE_FREQUENCY}}': assessment.changeFrequency.toUpperCase(),
      '{{DURATION}}': assessment.duration.toUpperCase(),
      '{{CURRENT_DATE}}': new Date().toISOString().split('T')[0],
      '{{STAKEHOLDERS}}': assessment.stakeholderTypes ? assessment.stakeholderTypes.join(', ') : 'TBD'
    };

    let customizedContent = content;
    for (const [placeholder, value] of Object.entries(replacements)) {
      customizedContent = customizedContent.replaceAll(placeholder, () => String(value));
    }

    // Add methodology-specific customizations
    if (recommendation.methodology === 'agile') {
      customizedContent = this.addAgileCustomizations(customizedContent, assessment);
    } else if (recommendation.methodology === 'traditional') {
      customizedContent = this.addTraditionalCustomizations(customizedContent, assessment);
    } else if (recommendation.methodology === 'hybrid') {
      customizedContent = this.addHybridCustomizations(customizedContent, assessment);
    }

    return customizedContent;
  }

  addAgileCustomizations(content, assessment) {
    // Add agile-specific sections if not present
    if (!content.includes('Sprint Duration') && assessment.teamSize === 'small') {
      content += '\n\n## Sprint Configuration\n- **Sprint Duration:** 2 weeks (recommended for small teams)\n- **Sprint Planning:** 2 hours\n- **Daily Standups:** 15 minutes\n- **Sprint Review:** 1 hour\n- **Sprint Retrospective:** 1 hour';
    }
    return content;
  }

  addTraditionalCustomizations(content, assessment) {
    // Add traditional PM phases if not present
    if (!content.includes('Project Phases') && assessment.complexity !== 'simple') {
      content += '\n\n## Project Phases\n1. **Initiation:** Project charter and stakeholder identification\n2. **Planning:** Detailed project planning and resource allocation\n3. **Execution:** Project work and deliverable creation\n4. **Monitoring:** Progress tracking and control\n5. **Closure:** Project completion and lessons learned';
    }
    return content;
  }

  addHybridCustomizations(content, assessment) {
    // Add hybrid approach explanations
    if (!content.includes('Hybrid Approach')) {
      content += '\n\n## Hybrid Approach\n- **Traditional Elements:** Comprehensive planning and documentation\n- **Agile Elements:** Iterative development and regular feedback\n- **Integration Points:** Regular milestone reviews with agile delivery cycles';
    }
    return content;
  }

  async generateProjectReadme(projectPath, assessment, recommendation) {
    const readmeContent = `# ${assessment.projectName}

## Project Overview

**Methodology:** ${recommendation.methodology.toUpperCase()}  
**Industry:** ${assessment.industry.replace('_', ' ')}  
**Team Size:** ${assessment.teamSize}  
**Duration:** ${assessment.duration}  
**Complexity:** ${assessment.complexity.replace('_', ' ')}  

## Recommendation Summary

**Heuristic score:** ${recommendation.confidence}%
**Reasoning:** ${recommendation.reasoning}

## Project Structure

\`\`\`
${projectSlug(assessment.projectName)}/
├── templates/          # Customized PM templates
├── docs/              # Project documentation
├── planning/          # Planning documents
├── reports/           # Status and progress reports
├── meetings/          # Meeting notes and agendas
${recommendation.methodology === 'agile' ? '├── sprints/           # Sprint artifacts\n├── backlog/           # Product backlog\n└── retrospectives/    # Sprint retrospectives' : ''}
${recommendation.methodology === 'traditional' ? '├── phases/            # Project phase documents\n├── deliverables/      # Project deliverables\n└── approvals/         # Approval documents' : ''}
${recommendation.methodology === 'hybrid' ? '├── iterations/        # Iteration planning\n├── milestones/        # Milestone reviews\n└── releases/          # Release planning' : ''}
\`\`\`

## Getting Started

1. **Review Templates:** Check the \`templates/\` directory for customized templates
2. **Project Setup:** ${recommendation.methodology === 'agile' ? 'Prioritize the product backlog' : 'Review the draft project charter with the sponsor'}
3. **Team Setup:** Share this structure with your team members
4. **Tool Integration:** Consider integrating with your preferred PM tools

## Generated Templates

${recommendation.templates.map(template => `- [${template}](templates/${template})`).join('\n')}

## Next Steps

${this.getNextSteps(recommendation.methodology, assessment)}

---

*Generated by PM Template Generator CLI v1.0.0*
*The score is a weighted recommendation, not a probability.*
`;

    projectPath = initializeProjectRoot(projectPath);
    writeProjectComponents(projectPath, ['README.md'], readmeContent);
  }

  getNextSteps(methodology, assessment) {
    if (methodology === 'agile') {
      return `1. **Product Backlog:** Create initial product backlog items
2. **Sprint 0:** Set up development environment and team processes  
3. **Sprint Planning:** Plan your first sprint
4. **Team Formation:** Establish team roles (Scrum Master, Product Owner)
5. **Definition of Done:** Agree on completion criteria`;
    } else if (methodology === 'traditional') {
      return `1. **Project Charter:** Complete and get approval for project charter
2. **Stakeholder Analysis:** Identify and analyze all stakeholders
3. **Project Plan:** Develop detailed project management plan
4. **Resource Planning:** Secure necessary resources and team members
5. **Risk Assessment:** Conduct initial risk identification and assessment`;
    } else {
      return `1. **Hybrid Framework:** Define your specific hybrid approach
2. **Phase Planning:** Plan traditional phases with agile iterations
3. **Stakeholder Alignment:** Ensure all stakeholders understand the approach
4. **Tool Setup:** Configure tools to support both methodologies
5. **Team Training:** Train team on hybrid practices and processes`;
    }
  }

  async generateSetupInstructions(projectPath, assessment, recommendation) {
    const instructions = `# Project Setup Instructions

## Quick Start Guide

### 1. Immediate Actions
- [ ] ${recommendation.methodology === 'agile' ? 'Review and customize the product backlog' : 'Review and customize the project charter template'}
- [ ] Set up team communication channels
- [ ] Schedule project kick-off meeting
- [ ] Identify key stakeholders

### 2. Methodology-Specific Setup

${this.getMethodologyInstructions(recommendation.methodology)}

### 3. Industry-Specific Considerations

${this.getIndustryInstructions(assessment.industry)}

### 4. Tool Recommendations

Based on your assessment, consider these tools:
- **Project Management:** ${this.getToolRecommendations(assessment, recommendation)}

### 5. Team Roles

${this.getTeamRoles(recommendation.methodology, assessment.teamSize)}

---

*For questions about templates or methodology, refer to the main repository documentation.*
`;

    projectPath = initializeProjectRoot(projectPath);
    writeProjectComponents(projectPath, ['docs', 'SETUP_INSTRUCTIONS.md'], instructions);
  }

  getMethodologyInstructions(methodology) {
    const instructions = {
      agile: `- [ ] Set up product backlog management tool
- [ ] Define sprint duration (recommended: 2 weeks)
- [ ] Schedule recurring ceremonies (daily standups, sprint planning, review, retrospective)
- [ ] Establish Definition of Done criteria
- [ ] Set up sprint board (Kanban/Scrum board)`,
      traditional: `- [ ] Complete project charter and get approval
- [ ] Develop detailed work breakdown structure (WBS)
- [ ] Create project schedule with critical path
- [ ] Set up change control process
- [ ] Establish progress reporting cadence`,
      hybrid: `- [ ] Define hybrid framework specifics for your project
- [ ] Plan traditional phases with agile iterations
- [ ] Set up both waterfall milestones and agile ceremonies
- [ ] Establish integration points between methodologies
- [ ] Create hybrid governance structure`
    };
    return instructions[methodology] || '';
  }

  getIndustryInstructions(industry) {
    const instructions = {
      construction: '- Consider regulatory compliance requirements\n- Plan for inspection checkpoints\n- Factor in weather and environmental constraints',
      healthcare_pharmaceutical: '- Ensure FDA/regulatory compliance\n- Plan for validation activities\n- Consider patient safety requirements',
      software_development: '- Set up development environment\n- Plan for continuous integration/deployment\n- Consider security and scalability requirements',
      financial_services: '- Ensure regulatory compliance (SOX, etc.)\n- Plan for security and audit requirements\n- Consider market timing constraints',
      information_technology: '- Plan for system integration requirements\n- Consider cybersecurity implications\n- Factor in user training and adoption'
    };
    return instructions[industry] || 'Consider industry-specific regulations and requirements';
  }

  getToolRecommendations(assessment, recommendation) {
    if (recommendation.methodology === 'agile') {
      return 'Jira, Azure DevOps, Trello';
    } else if (recommendation.methodology === 'traditional') {
      return 'Microsoft Project, Smartsheet, Monday.com';
    } else {
      return 'Asana, Notion, Microsoft Project + Jira integration';
    }
  }

  getTeamRoles(methodology, teamSize) {
    if (methodology === 'agile') {
      return `**Core Agile Roles:**
- Product Owner: Defines requirements and priorities
- Scrum Master: Facilitates process and removes blockers
- Development Team: Creates the product increment
${teamSize === 'large' || teamSize === 'enterprise' ? '\n**Additional Roles:**\n- Release Train Engineer (for scaled agile)\n- Product Manager\n- Architect' : ''}`;
    } else if (methodology === 'traditional') {
      return `**Core PM Roles:**
- Project Manager: Overall project leadership
- Business Analyst: Requirements gathering and analysis
- Team Leads: Technical and functional leadership
- Stakeholder Representatives: Business guidance
${teamSize === 'large' || teamSize === 'enterprise' ? '\n**Additional Roles:**\n- Program Manager\n- PMO Support\n- Quality Assurance Lead' : ''}`;
    } else {
      return `**Hybrid Roles:**
- Project Manager/Scrum Master: Dual methodology leadership
- Product Owner/Business Analyst: Requirements and priorities
- Technical Lead: Architecture and development guidance
- Process Coach: Methodology integration support`;
    }
  }
}

module.exports = TemplateGenerator;

