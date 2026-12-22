#!/usr/bin/env node

const chalk = require('chalk');
const { EcosystemGateway } = require('./src/ecosystem-gateway');
const MethodologyRecommender = require('./src/recommender');

console.log(chalk.blue.bold(`
┌─────────────────────────────────────────────────────────────┐
│         Project Intelligence CLI Gateway - DEMO            │
│      Rule-based assessment and planning suggestions               │
└─────────────────────────────────────────────────────────────┘
`));

async function runEcosystemDemo() {
  console.log(chalk.green('🚀 Demo: Creating an intelligent project ecosystem...\n'));
  
  // Mock assessment data
  const assessment = {
    projectName: 'Fictional E-commerce Platform',
    industry: 'software_development',
    teamSize: 'medium',
    duration: 'medium',
    complexity: 'complex',
    changeFrequency: 'frequently',
    stakeholderTypes: ['executive', 'business', 'technical'],
    experience: 'advanced'
  };
  
  console.log(chalk.cyan('📊 Sample Project Assessment:'));
  console.log(chalk.white(`  Project: ${assessment.projectName}`));
  console.log(chalk.white(`  Industry: ${assessment.industry}`));
  console.log(chalk.white(`  Team Size: ${assessment.teamSize}`));
  console.log(chalk.white(`  Complexity: ${assessment.complexity}`));
  console.log(chalk.white(`  Change Frequency: ${assessment.changeFrequency}`));
  
  // Get methodology recommendation
  const recommender = new MethodologyRecommender();
  const recommendation = recommender.recommend(assessment);
  
  console.log(chalk.green('\n🎯 Weighted methodology recommendation:'));
  console.log(chalk.bold.green(`  ${recommendation.methodology.toUpperCase()}`));
  console.log(chalk.white(`  Heuristic score: ${recommendation.confidence}%`));
  console.log(chalk.white(`  Reasoning: ${recommendation.reasoning}`));
  
  // Initialize Ecosystem Gateway
  const ecosystemGateway = new EcosystemGateway();
  
  // Discover ecosystem capabilities
  console.log(chalk.blue('\n🔍 Discovering ecosystem capabilities...'));
  const capabilities = await ecosystemGateway.discoverEcosystemCapabilities();
  
  // Display available ecosystem features
  console.log(chalk.cyan('\n🌐 Available Ecosystem Features:'));
  if (capabilities.aiInsights.available) {
    console.log(chalk.green('  ✅ AI Project Intelligence'));
    console.log(chalk.dim(`     Features: ${capabilities.aiInsights.features.join(', ')}`));
  } else {
    console.log(chalk.dim('  ⏳ AI insights withdrawn pending validation'));
  }
  
  if (capabilities.businessDashboards.available) {
    console.log(chalk.green('  ✅ Executive Business Dashboards'));
    console.log(chalk.dim(`     Components: ${Object.keys(capabilities.businessDashboards.features).length} available`));
  } else {
    console.log(chalk.dim('  ⏳ Dashboards require separate setup'));
  }
  
  console.log(chalk.green(`  Available assessment methods: Agile, Traditional and Hybrid`));
  if (capabilities.methodologySupport.available) {
    console.log(chalk.dim(`     Frameworks: ${capabilities.methodologySupport.frameworks.slice(0, 3).join(', ')}...`));
  }
  
  console.log(chalk.green(`  Optional setup guides: GitHub Projects, Jira Software and Azure DevOps`));
  if (capabilities.toolIntegrations.available) {
    console.log(chalk.dim(`     Integrations: ${capabilities.toolIntegrations.integrations.slice(0, 3).join(', ')}...`));
  }
  
  // Create intelligent project ecosystem
  console.log(chalk.blue('\n🌟 Creating intelligent project ecosystem...'));
  const ecosystem = await ecosystemGateway.createProjectEcosystem(assessment, recommendation);
  
  // Display comprehensive ecosystem summary
  console.log(chalk.green('\n✨ Project setup suggestions:'));
  
  // AI Insights Summary
  if (capabilities.aiInsights.available && ecosystem.projectIntelligence) {
    console.log(chalk.cyan('\n🧠 AI Project Intelligence:'));
    console.log(chalk.white(`  Project: ${ecosystem.projectIntelligence.overview.projectName}`));
    console.log(chalk.white(`  Methodology: ${ecosystem.projectIntelligence.overview.methodology}`));
    console.log(chalk.white(`  Provider assessment: ${Math.round(ecosystem.projectIntelligence.overview.aiConfidence * 100)}%`));
    
    // Risk Analysis
    if (ecosystem.projectIntelligence.predictions.risks.length > 0) {
      console.log(chalk.yellow(`\n  ⚠️  AI Risk Predictions (${ecosystem.projectIntelligence.predictions.risks.length} identified):`));
      ecosystem.projectIntelligence.predictions.risks.forEach(risk => {
        console.log(chalk.dim(`    • ${risk.type}: ${Math.round(risk.probability * 100)}% probability (${risk.impact} impact)`));
        console.log(chalk.dim(`      Mitigation: ${risk.mitigation}`));
      });
    }
    
    // Schedule Forecasting
    if (ecosystem.projectIntelligence.predictions.schedule) {
      console.log(chalk.blue(`\n  📅 AI Schedule Forecast:`));
      console.log(chalk.white(`    Duration: ${ecosystem.projectIntelligence.predictions.schedule.estimatedDuration}`));
      console.log(chalk.white(`    Confidence: ${ecosystem.projectIntelligence.predictions.schedule.confidenceInterval}`));
      console.log(chalk.dim(`    Critical Path: ${ecosystem.projectIntelligence.predictions.schedule.criticalPath.join(' → ')}`));
    }
    
    // Resource Optimization
    if (ecosystem.projectIntelligence.predictions.resources) {
      console.log(chalk.magenta(`\n  👥 Resource Optimization:`));
      const resources = ecosystem.projectIntelligence.predictions.resources;
      console.log(chalk.white(`    Recommended Team Size: ${resources.capacityPlanning.recommendedFTE} FTE`));
      console.log(chalk.white(`    Buffer Recommendation: ${resources.capacityPlanning.bufferRecommendation}`));
      if (resources.skillGapAnalysis.length > 0) {
        console.log(chalk.yellow(`    Skill Gaps: ${resources.skillGapAnalysis.join(', ')}`));
      }
    }
    
    // Success Factors
    if (ecosystem.projectIntelligence.successFactors.length > 0) {
      console.log(chalk.green(`\n  🎯 Success Factors:`));
      ecosystem.projectIntelligence.successFactors.forEach(factor => {
        console.log(chalk.green(`    ✓ ${factor}`));
      });
    }
  }
  
  // Business Dashboards Summary
  if (ecosystem.businessDashboards) {
    console.log(chalk.cyan('\n📊 Illustrative dashboard designs (manual setup):'));
    Object.entries(ecosystem.businessDashboards).forEach(([dashboardType, dashboard]) => {
      console.log(chalk.green(`  ✅ ${dashboardType.charAt(0).toUpperCase() + dashboardType.slice(1)} dashboard design`));
      console.log(chalk.dim(`     Audience: ${dashboard.audience}`));
      console.log(chalk.dim(`     Update: ${dashboard.updateFrequency}`));
      console.log(chalk.dim(`     Components: ${dashboard.components.slice(0, 3).join(', ')}...`));
    });
  }
  
  // Methodology Framework
  if (ecosystem.methodologyFramework) {
    console.log(chalk.cyan(`\n🎯 ${ecosystem.methodologyFramework.methodology.toUpperCase()} Framework Integration:`));
    console.log(chalk.green(`  ✅ Framework: ${ecosystem.methodologyFramework.methodology}`));
    console.log(chalk.white(`  Recommended drafts: ${recommendation.templates.length}`));
    console.log(chalk.white(`  Practices: ${ecosystem.methodologyFramework.practices.join(', ')}`));
  }
  
  // Tool Integrations Summary
  if (ecosystem.toolIntegrations) {
    console.log(chalk.cyan('\n🔗 Tool Integration Ecosystem:'));
    console.log(chalk.white(`  Recommended Tools: ${ecosystem.toolIntegrations.recommended.join(', ')}`));
    console.log(chalk.dim('  The setup wizard writes local guides for selected integrations.'));
  }
  
  // Community Connections
  if (ecosystem.communityConnections) {
    console.log(chalk.cyan('\n👥 Community & Learning Ecosystem:'));
    console.log(chalk.green(`  ✅ ${ecosystem.communityConnections.learningPaths.length} suggested learning topics`));
    console.log(chalk.green(`  ✅ ${ecosystem.communityConnections.communityResources.length} community resource categories`));
    console.log(chalk.green(`  ✅ ${ecosystem.communityConnections.contributionOpportunities.length} contribution opportunities`));
    
    console.log(chalk.white(`\n  Learning Paths:`));
    ecosystem.communityConnections.learningPaths.forEach(path => {
      console.log(chalk.dim(`    • ${path.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}`));
    });
  }
  
  const TemplateGenerator = require('./src/generator');
  const drafts = new TemplateGenerator().prepareTemplates(assessment, recommendation);
  console.log('Available project drafts for this example:');
  for (const draft of drafts) console.log('  ' + draft.name);
  console.log('Run node src/index.js generate to create editable files. Dashboard suggestions require manual setup.');
}

runEcosystemDemo().catch(error => {
  console.error('Demo failed:', error.message);
  process.exitCode = 1;
});
