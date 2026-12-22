# Anchor Link Maintenance System

Internal Markdown fragments such as `[Planning](#project-planning)` should reach the intended rendered section, not merely match a string in a source file. There are two distinct checks: link-existence suggestions and explicit bookmark destination validation.

## Read-only tools

### Rendered destination regression check (CI gate)

Use Python 3.12 and the same pinned renderer versions as CI:

```bash
python3 -m pip install --no-deps markdown-it-py==3.0.0 mdurl==0.1.2
python3 scripts/check_anchor_links_filtered.py --report anchor_report.json
python3 scripts/check_anchor_links_filtered.py --base origin/main --report anchor_report.json
python3 -m unittest discover -s tests -p test_anchor_destinations.py -v
```

The first command after installation audits all tracked Markdown files, including paths with spaces. The base comparison rejects new confident placement, duplicate and malformed-anchor findings, increases in duplicate count, and removal of previously correct explicit targets when the corresponding unique heading remains. `--strict` rejects all confident findings, including historical debt; without `--base` or `--strict`, the tool audits and reports without a regression verdict. Failed scans or invalid bases are errors, not passes.

The scanner renders CommonMark with HTML, tables and strikethrough enabled, then parses actual HTML elements. It distinguishes comments, fenced/indented/inline code from rendered targets. Explicit IDs are case-sensitive, can be quoted or unquoted, and must not collide with another rendered element. An explicit anchor whose fragment uniquely matches a visible heading under the historical normalized-slug convention must identify that heading: on/in the heading or directly before it outside the preceding list/paragraph. Consecutive compatibility anchors may share one heading.

The historical normalization rule is **not** an exact implementation of GitHub's sanitizer, emoji or duplicate-heading slug algorithm. Nonmatching and ambiguous aliases are reported as counts for interpretation rather than assigned to arbitrary headings. In particular, legacy navigation aliases can intentionally differ from their heading; do not delete them based on the report. Test changed fragments on the rendered GitHub README.

#### Relative link destinations (#1472)

The same scan resolves every rendered relative `href` and image `src` (outside comments and code) against **tracked** files in the checked tree. It reports `link-malformed` (an unparseable URL, reported per link instead of aborting the audit), `link-missing-target` (no tracked file or directory, including case mismatches and untracked local files), `link-outside-repository` (a path escaping the repository root) and `link-missing-fragment` (a fragment, including a same-file `#fragment`, matching no heading or explicit ID in the target Markdown file). Fragment comparison is case-insensitive and accepts explicit IDs, the `user-content-` prefix, GitHub-style heading slugs with `-1`, `-2` duplicate suffixes, and the historical slug. URL schemes, protocol-relative and root-absolute (`/…`) links, fragments on non-Markdown files and `?plain=1` line links are not resolved. With `--base`, a source file fails only when it gains a broken link it did not have at the base, evaluated against the base tree. Renamed files (Git rename detection) are compared with their base path. A link that was already broken (existing debt) passes; adding another copy fails, and so does deleting or renaming a target that unchanged files still link to. `--strict` fails on all broken links. The report includes `link_issues`, and the summary includes `broken_links`.

The guard is not a GitHub-exact renderer or a check of external URLs.

### Legacy link-existence checks (advisory)

```bash
bash scripts/quick_anchor_check.sh
python3 scripts/check_anchor_links.py --verbose
```

The former repository-root copies of `check_anchor_links.py` and
`check_anchor_links_filtered.py` were removed (#1472); use the `scripts/` paths above.

These read-only checks provide complementary approximations and suggestions. They do not prove a matching anchor lands at the intended heading; raw Markdown examples can also be misleading. Review results rather than accepting every suggestion as a defect.

## Correct a bookmark

Place an explicit anchor immediately above its heading, separated from preceding list content by a blank line:

```markdown
- Previous list item

<a id="project-planning"></a>
## 📋 Project Planning
```

Preserve stable fragment IDs. If a repeated heading has multiple identical explicit IDs, retain the original fragment at its intended first destination when that intention is established; avoid creating duplicate IDs. Determine the actual intended destination from navigation links, historical changes and the document context. If it remains ambiguous, do not guess.

Never add tags inside comments, shell/YAML examples, or fenced/indented code blocks to make a bookmark. Use reviewed pull requests for corrections. The historical `--fix` and `--auto-fix` mutation modes and workflow automatic source commits are intentionally disabled because sequential insertions and raw-Markdown heading detection previously corrupted anchor placements and some code examples. The tools still provide read-only checks.

## GitHub Actions

`.github/workflows/anchor-link-check.yml` keeps the existing Markdown push, pull-request and manual triggers and the advisory quick check. It runs the rendered-destination tests and the repository-wide comparison against the PR base or previous push commit. The JSON and command outputs are retained in the `anchor-link-report` artifact; the same-repository PR comment distinguishes new regressions, existing debt, incomplete checks and unclassified aliases. The **Anchor Link Check** manual workflow runs the read-only audit without a regression verdict, as before. To fail on every confident finding, including historical debt, manually run **Anchor Link Check (Strict)** (`.github/workflows/anchor-link-check-strict.yml`); it runs the same checks and retains the same report artifact but has only repository-content read permissions and no PR-comment step. Neither entry accepts dispatch inputs. Existing API/CLI callers that selected `strict=true` must instead dispatch `anchor-link-check-strict.yml`; ordinary `anchor-link-check.yml` dispatch is unchanged without inputs. The retired deprecated `auto_fix` input cannot be submitted now (unknown inputs are rejected); automatic source editing remains unavailable. No workflow step writes Markdown or pushes commits.

## Historical recovery

The 2025-06-19 [anchor maintenance commit](https://github.com/mirichard/pm-tools-templates/commit/90774713116562e8a54387d3c52caff9e68d643d) added 767 explicit anchor occurrences across 46 READMEs. Inspection at main commit `02cf9683108125b41afc1a31e17d71043a469b26` confirmed the defect was widespread and predates the 2026 migration. The starter-kit fix is independently tracked in [PR #1736](https://github.com/mirichard/pm-tools-templates/pull/1736). The broader repair relocates verified targets, preserves valid destination IDs, resolves repeated IDs where the intended target can be established and removes literal code corruption. Removed files, removed headings and unmatched compatibility aliases are not blindly restored. The regression gate prevents new confident defects without blocking all changes on unrelated pre-existing debt.

