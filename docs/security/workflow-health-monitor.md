# Workflow health monitoring modes

The health monitor is informational and does not create incident issues. Both
manual modes collect all workflow categories, analyze recent performance,
classify the same health score, and retain the existing health reports.

| Entry point | Recent health and performance | 30-day historical trend |
|---|---|---|
| Workflow Health Monitor (manual) | Yes | Yes |
| Workflow Health Monitor (Quick) (manual) | Yes | No |
| Scheduled monitor | Yes | No |
| Pull request validation | Monitor retrieval tests only | No |

Manual commands (no input flags):

```sh
gh workflow run workflow-health-monitor.yml
gh workflow run workflow-health-monitor-quick.yml
```

The Quick workflow replaces the former manual `include_historical=false`
control. The main manual workflow replaces the former default
`include_historical=true` control. Scheduled and pull-request behavior is
unchanged; the two manual entries share the same bounded monitoring logic.

The old `monitoring_scope` choices did not filter collection or analysis; they
only changed a report label. The old `alert_threshold` did not change
classification; it was validated and printed but the classifier used fixed
thresholds. These misleading controls have been retired, not silently
reinterpreted. Reports now state their actual comprehensive scope, and the
fixed thresholds remain critical below 60, warning below 75, notice below 85,
and good at or above 85. Clients must stop passing the retired input flags.

Neither entry authorizes production modifications, issue creation, or
deployment. The information is a historical indicator, not proof that every
workflow or security control is healthy.
