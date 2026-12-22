# Maintaining the public template catalog

Edit the curated records under `templates` in [templates.json](../templates/templates.json). Use the canonical Markdown path and preserve its basename as the stable ID for previews, downloads and favorites. Leave ID absent on a new record for the generator to populate. Keep the purpose statement specific to the decision or output. Review the source's use cases, fields and prerequisites before selecting a task, delivery approach, tags or complexity.

Run `node scripts/generate-template-index.js` at the repository root and review the diff. The script regenerates IDs for new records, summary data, [the index](../TEMPLATE_INDEX.md) and README inventory counts. The manifest timestamp is the newest declared record update, so its 30-day statistic is relative to that snapshot. Run `node scripts/generate-template-index.js --check` and `node --test tests/catalog-inventory.test.cjs` before submission. The Astro build reads the same records. The separately approved search inventory includes guides and simplified drafts with revision-pinned links. Neither guides nor the [beginner kit](../quick-start-kits/first-time-pm-starter/README.md) add to canonical counts.

## Classification review

The six primary domains follow the reviewed mapping, overrides and explicit domain declarations used by `scripts/sync-catalog-domains.js`. The task describes the immediate output. For example, a dashboard can support reporting while its primary domain represents the audience. Starter, intermediate and advanced correspond to the source complexity. A starter assessment may require specific domain expertise. The simplified beginner drafts are separate.

Catalog methodology means the intended delivery context. Universal covers work reusable across delivery approaches, including general assessments and requirements. The following classifications use the actual workflow even where an older selection note says Universal.

| Stable ID | Method | Evidence in the artifact |
|---|---|---|
| agile-project-assessment-template | Agile | Iteration evidence, Scrum events and team practice review |
| agile-release-plan-template | Agile | Release forecast across product iterations |
| agile-risk-board-template | Agile | Iterative delivery board and frequent reassessment of owned risks |
| agile-stakeholder-map-template | Agile | Product decisions and engagement during Agile initiation |
| agile-team-charter-template | Agile | Shared product goals and agreements when forming an Agile team |
| hybrid-project-assessment-template | Hybrid | Assessment of a deliberate mix of predictive and iterative practices |
| hybrid-project-management-plan-template | Hybrid | Planning milestones and iterative increments together |
| traditional-project-charter-template | Traditional | Sponsor authorization for predictive work |
| traditional-project-management-plan-template | Traditional | Integration of predictive baselines and subsidiary plans |

The current-state analysis, executive summary, gap analysis and project health assessment follow their intermediate source declarations. The general team charter remains Universal because the working agreements apply across methods. For method-specific facilitation use the Agile team charter.
