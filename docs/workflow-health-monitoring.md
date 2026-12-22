# Workflow health monitoring: coverage and alert policy

The Enhanced Monitoring Dashboard is manual-only; its schedule remains disabled.
The existing quick/comprehensive/detailed/trending labels are retained, but
all use the same measured population. Distinct scope-specific reports and
historical trends were not implemented. Choose a whole number of days from 1
to 365 (default 7). Choose whether to enable eligible critical issue alerts
(default enabled). Alert publication requires the default branch; other refs
can collect evidence without creating issues.

Collection queries the requested UTC window, paginates, and reconciles unique
run IDs to the reported total. The
[GitHub workflow-run API limits filtered searches to 1,000 results](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-repository).
At that ceiling, or if counts/identity/window reconciliation fails, the report
marks coverage incomplete, displays observed counts, and makes no repository
health assertion or issue alert. Narrow the window and rerun. Empty inventories
and inventories without scored completed runs have unavailable scores, not zero
health or assured health.

Completed success and adverse conclusions (failure, timeout, startup failure,
action required, stale) contribute to the score. Pending, cancelled, neutral,
and skipped runs are separately counted, not assumed unsuccessful. A run is
assigned to only one category by priority: security, quality, infrastructure,
monitoring, other. The existing category weights and failure/runtime penalties
are retained for measured data. Runtime is approximate (run start to last
update), explicitly reports the number of observations, and is unavailable
when not recorded. Queue delay, runner-resource data and trends are not inferred.

Only complete measured populations with a critical health score below 50 may
create an alert issue when enabled. The report never treats missing evidence as
healthy or critical. It does not send external notifications or establish
release acceptance. Artifacts retain the Markdown report and metrics JSON for
90 days.
