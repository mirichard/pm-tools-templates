"""Deterministic policy harness for the PM-guidance review comment contract."""

from dataclasses import dataclass
import json


MARKER = "<!-- pm-guidance-review:v1 -->"


class IncompleteReview(ValueError):
    """Raised when a model result cannot safely be treated as a completed review."""


@dataclass(frozen=True)
class Decision:
    action: str
    body: str | None = None


def decide(response_json, event_head, current_head, prior_comment=None):
    """Map a simulated model response to a safe-output action."""
    try:
        response = json.loads(response_json)
    except (TypeError, json.JSONDecodeError) as error:
        raise IncompleteReview("model response is not valid JSON") from error

    if not isinstance(response, dict) or response.get("complete") is not True:
        raise IncompleteReview("model did not confirm a complete review")
    if event_head != current_head:
        return Decision("stale")

    findings = response.get("findings")
    if not isinstance(findings, list):
        raise IncompleteReview("completed response must contain a findings array")
    if len(findings) > 3:
        raise IncompleteReview("response exceeds the three-finding limit")
    for finding in findings:
        if not isinstance(finding, dict) or any(
            not isinstance(finding.get(key), str) or not finding[key].strip()
            for key in ("path", "line", "passage", "consequence", "correction")
        ):
            raise IncompleteReview("finding lacks required evidence or correction")

    owned_prior = bool(
        prior_comment
        and prior_comment.get("author_is_workflow")
        and MARKER in prior_comment.get("body", "")
    )
    if not findings:
        if not owned_prior:
            return Decision("none")
        return Decision(
            "replace",
            f"{MARKER}\n\n## Resolved\nThe current revision was reviewed; no findings remain.",
        )

    sections = [MARKER, "", "## Advisory PM guidance review"]
    for index, finding in enumerate(findings, start=1):
        sections.extend(
            [
                "",
                f"### Finding {index}: {finding.get('title', 'Guidance issue')}",
                f"**Location:** `{finding['path']}:{finding['line']}`",
                f"**Passage:** {finding['passage']}",
                f"**Practical consequence:** {finding['consequence']}",
                f"**Smallest correction:** {finding['correction']}",
            ]
        )
    sections.extend(["", "_Advisory only; maintainers retain all decisions._"])
    return Decision("replace", "\n".join(sections))


def replace_own_comment(comments, body, workflow_author):
    """Simulate the safe-output replacement boundary; never touch another author."""
    candidates = [
        comment
        for comment in comments
        if comment.get("author") == workflow_author and MARKER in comment.get("body", "")
    ]
    if not candidates:
        return comments + [{"author": workflow_author, "body": body}]
    newest = max(candidates, key=lambda comment: comment.get("created_at", ""))
    return [
        {**comment, "body": body} if comment is newest else comment
        for comment in comments
    ]
