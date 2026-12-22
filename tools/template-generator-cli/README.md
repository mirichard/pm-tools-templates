# PM Template Generator

Use the local questionnaire to compare Traditional, Agile and Hybrid approaches and generate project files. Recommendations use fixed weights. The displayed score is a heuristic, not a calibrated probability. AI insights are withdrawn pending validation. No provider key is needed for assessment or template generation.

<a id="features"></a>
<a id="business-value"></a>
<a id="prerequisites"></a>
## Prerequisites and installation

Use Node.js 22 (22.13.0 or newer within 22) or 24 with npm. Locked ora 10 requires Node 22 or later and the CommonJS launcher loads its ES module synchronously. Use a current patched release in either tested line. Installation requires registry access.

```bash
git clone https://github.com/mirichard/pm-tools-templates.git
cd pm-tools-templates/tools/template-generator-cli
npm ci --engine-strict
node src/index.js --help
node src/index.js list
node src/index.js generate
```

Before confirmation, choose the Charter that fits the decision. A first discussion uses a short draft, a bounded predictive project uses the traditional draft, and delegated spending or governance boards call for the comprehensive Charter. Sponsor approval is separate.

Successful generation saves one local record with the project name, answers, recommendation, timestamp and session ID in `tools/template-generator-cli/analytics/`. Exclude that directory from sharing. An occupied or invalid destination allows retry with the same answers or cancellation without a record. Integration files are optional and unselected. Review the visibility and files before opting in. The CLI does not publish or verify a remote connection.

Use fictional or non-sensitive project names. List shows categories. Generate prompts for a project profile. Review the recommendation before confirming file creation in a new or empty destination. Keep the full checkout available so the generator can read the maintained source files. Decline to cancel. For an unknown command, check the spelling against help.

<a id="installation"></a>
<a id="option-1-local-development"></a>
<a id="option-2-global-installation-future"></a>
<a id="usage"></a>
<a id="interactive-mode-recommended"></a>
<a id="how-it-works"></a>
## 🧠 How It Works

<a id="1-project-assessment"></a>
### 1. Project Assessment
The CLI asks intelligent questions about:
- Project name and industry
- Team size and experience level
- Project duration and complexity
- Expected change frequency
- Stakeholder types involved

<a id="2-ai-powered-recommendation"></a>
### 2. Weighted recommendation
The recommendation engine analyzes your answers using weighted scoring:
- **Change Frequency** (30% weight) - How often requirements change
- **Complexity** (25% weight) - Project complexity level
- **Team Size** (20% weight) - Size of your team
- **Duration** (15% weight) - Project timeline
- **Industry** (10% weight) - Industry-specific factors

<a id="3-template-generation"></a>
### 3. Template Generation
Based on the recommendation, the CLI:
- Creates project directory structure
- Copies relevant templates
- Customizes templates with your project information
- Generates setup instructions and README

<a id="supported-methodologies"></a>
## 📊 Supported Methodologies

<a id="agilescrum"></a>
### Agile/Scrum
**Best for:**
- Frequently changing requirements
- Small to medium teams (1-20 people)
- Software development projects
- Innovation and research projects

**Templates included:**
- Product backlog template
- Sprint planning template
- Sprint retrospective template
- User story template

<a id="traditionalwaterfall-traditional"></a>
### Traditional/Waterfall (Traditional)
**Best for:**
- Stable, well-defined requirements
- Large teams (20+ people)
- Construction and regulated industries
- Long-duration projects (1+ years)

**Templates included:**
- Project charter template
- Project management plan template
- Work breakdown structure template
- Status report template

### Hybrid
**Best for:**
- Mixed project characteristics
- Medium complexity projects
- Diverse stakeholder groups
- Organizations transitioning between methodologies

**Templates included:**
- Hybrid project charter template
- Hybrid release planning template
- Integrated change strategy template
- Progressive acceptance plan template

<a id="industry-support"></a>
## 🏭 Industry Support

Each method supplies four core Markdown templates. Construction, software and IT add a sector charter and risk register. Financial services adds a charter and healthcare adds a risk register. General projects use the core set. These are editable starting points. Verify industry obligations separately with your reviewers. Team size and complexity can prompt additional files.

<a id="generated-project-structure"></a>
## 📁 Generated Project Structure

```
your-project/
├── templates/          # Customized PM templates
├── docs/              # Project documentation
├── planning/          # Planning documents
├── reports/           # Status and progress reports
├── meetings/          # Meeting notes and agendas
├── [methodology-specific folders]
└── README.md          # Project overview and next steps
```

<a id="example-output"></a>
## 🎯 Illustrative output (fictional project)

```
┌─────────────────────────────────────────────────────────────┐
│               PM Template Generator CLI                     │
│         Intelligent Project Setup Automation               │
└─────────────────────────────────────────────────────────────┘

🚀 Let's set up your project with the perfect templates!

? What is your project name? E-commerce Platform
? What industry is this project for? Software Development
? What is your team size? Medium (6-20 people)
? What is your project duration? Medium (3-12 months)
? How complex is your project? Complex - Many unknowns, high risk

📊 Assessment Results:
Project: E-commerce Platform
Industry: software_development
Team Size: medium
Complexity: complex

🎯 Recommended Methodology: AGILE
Heuristic score: 87%
Reasoning: high change frequency suits iterative development, industry strongly benefits from agile practices, complex projects benefit from iterative discovery

✅ Project setup complete!
📁 Project created at: ./e-commerce-platform
📋 See e-commerce-platform/README.md for next steps
```

<a id="development"></a>
## 🔧 Development

### Project Structure
```
tools/template-generator-cli/
├── src/
│   ├── index.js          # Main CLI entry point
│   ├── recommender.js    # Methodology recommendation engine
│   └── generator.js      # Template generation and customization
├── package.json          # Dependencies and scripts
└── README.md            # This file
```

### Key Components

1. **Interactive Assessment (`index.js`)**
   - Command-line interface using Inquirer.js
   - Project questionnaire and user interaction
   - Results display and confirmation

2. **Recommendation Engine (`recommender.js`)**
   - Weighted scoring algorithm
   - Methodology-specific scoring functions
   - Reasoning generation

3. **Template Generator (`generator.js`)**
   - Project structure creation
   - Template copying and customization
   - Documentation generation

### Adding New Features

1. **New Methodology Support:**
   - Add scoring function in `recommender.js`
   - Add template mapping in `generator.js`
   - Update base templates array

2. **New Industry Support:**
   - Add industry scoring in recommendation engine
   - Add industry-specific instructions in generator
   - Create industry template variants

3. **New Assessment Questions:**
   - Add questions to `index.js` assessment prompt
   - Update recommendation scoring to use new data
   - Add reasoning logic for new factors

## Local dashboard and service access

The bundled dashboard, AI service, and health monitor bind to the IPv4 loopback interface (`127.0.0.1`). Use `localhost` or `127.0.0.1` with the configured port. Browser access must be same-origin; cross-origin browser requests and WebSocket connections are rejected. Do not expose these local services through an unauthenticated network proxy.

<a id="testing"></a>
## 🧪 Testing

```bash
# Run the CLI in development mode
npm run dev

# Test with different project scenarios
# - Small agile software project
# - Large traditional construction project
# - Medium hybrid IT project
```

<a id="success-metrics"></a>
## Evaluation

Review generated content with your team. No measured setup-time benefit is claimed.

<a id="contributing"></a>
## 🤝 Contributing

This CLI tool is part of the PM Tools Templates repository. To contribute:

1. **Fork the repository**
2. **Create a feature branch** (`git checkout -b feature/new-feature`)
3. **Make your changes** in the `tools/template-generator-cli/` directory
4. **Test thoroughly** with different project scenarios
5. **Submit a pull request** with detailed description

<a id="license"></a>
## 📄 License

MIT License - see the main repository LICENSE file for details.

<a id="support"></a>
## 🆘 Support

- **Issues:** [GitHub Issues](https://github.com/mirichard/pm-tools-templates/issues)
- **Documentation:** [Main Repository](https://github.com/mirichard/pm-tools-templates)
- **Templates:** Browse the repository for available templates

---

Keep generated drafts under project review. Configure integrations and dashboards separately.

