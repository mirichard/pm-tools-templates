import json
from pathlib import Path
import unittest

from scripts.pm_guidance_review_protocol import (
    IncompleteReview,
    MARKER,
    decide,
    replace_own_comment,
)


def model_response(findings=(), complete=True):
    return json.dumps({"complete": complete, "findings": list(findings)})


def stakeholder_finding():
    return {
        "title": "Influence and interest do not establish opposition",
        "path": "quick-start-kits/first-time-pm-starter/stakeholder-register-simple.md",
        "line": "29",
        "passage": "High Influence + Low Interest = Blockers",
        "consequence": (
            "A PM could treat an influential person as an opponent without evidence "
            "of their position and choose an unnecessarily adversarial engagement plan."
        ),
        "correction": "Record support or opposition separately and assess it from evidence.",
    }


class PMGuidanceReviewProtocolTests(unittest.TestCase):
    def test_workflow_source_has_scoped_trigger_and_advisory_permissions(self):
        source = (
            Path(__file__).resolve().parents[1]
            / ".github/workflows/review-pm-guidance.md"
        ).read_text(encoding="utf-8")
        frontmatter = source.split("---", 2)[1]
        self.assertRegex(frontmatter, r"types:\s*\[opened,\s*ready_for_review,\s*synchronize,\s*reopened\]")
        self.assertIn("if: github.event.pull_request.draft == false", frontmatter)
        self.assertIn("'quick-start-kits/**/*.md'", frontmatter)
        self.assertIn("'examples/**/*.md'", frontmatter)
        self.assertIn("'docs/**/*.md'", frontmatter)
        self.assertIn("contents: read", frontmatter)
        self.assertIn("pull-requests: read", frontmatter)
        self.assertIn("copilot-requests: write", frontmatter)
        self.assertNotRegex(frontmatter, r"(?m)^\s*(?:contents|pull-requests|issues):\s*write\s*$")
        self.assertIn("cancel-in-progress: true", frontmatter)
        self.assertIn(
            "group: pm-guidance-review-pr-${{ github.event.pull_request.number }}\n",
            frontmatter,
        )
        self.assertIn(
            "concurrency-group: pm-guidance-review-pr-${{ github.event.pull_request.number }}-publish\n",
            frontmatter,
        )
        self.assertIn("report-issues: false", frontmatter)
        self.assertIn("replace-older-comments: true", frontmatter)
        self.assertIn("max: 1", frontmatter)
        self.assertIn("untrusted material", source)

    def test_workflow_instructions_define_the_reviewer_contract(self):
        source = (
            Path(__file__).resolve().parents[1]
            / ".github/workflows/review-pm-guidance.md"
        ).read_text(encoding="utf-8")
        for requirement in (
            "<!-- pm-guidance-review:v1 -->",
            "current PR head differs from the event head",
            "introduces or materially worsens a consequential user-facing defect",
            "issues already covered by an automated check",
            "no more than three",
            "never a review, approval, requested change, label, issue, commit, or merge",
            "If there are no findings and no prior marked comment exists, publish nothing.",
            "clearly resolved message",
            "compare the PR's current head SHA again",
            "report the run incomplete",
            "The review is advisory.",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, source)
        self.assertIn(MARKER, source)

    def test_clean_and_style_only_change_publish_nothing(self):
        self.assertEqual(decide(model_response(), "abc", "abc").action, "none")
        self.assertEqual(decide(model_response(), "abc", "abc").action, "none")

    def test_actionable_stakeholder_finding_is_rendered(self):
        decision = decide(model_response([stakeholder_finding()]), "abc", "abc")
        self.assertEqual(decision.action, "replace")
        self.assertIn("stakeholder-register-simple.md:29", decision.body)
        self.assertIn("without evidence", decision.body)
        self.assertIn("Record support or opposition separately", decision.body)
        self.assertIn(MARKER, decision.body)

    def test_repeated_finding_replaces_own_comment_without_duplicate(self):
        old = {"author": "review-bot", "body": f"{MARKER}\nold", "created_at": "1"}
        other = {"author": "maintainer", "body": f"{MARKER}\nkeep", "created_at": "2"}
        response = model_response([stakeholder_finding()])
        first = decide(response, "abc", "abc", old)
        comments = replace_own_comment([old, other], first.body, "review-bot")
        second = decide(response, "abc", "abc", comments[0])
        comments = replace_own_comment(comments, second.body, "review-bot")
        self.assertEqual(len(comments), 2)
        self.assertEqual(comments[0]["author"], "review-bot")
        self.assertEqual(comments[1]["body"], other["body"])

    def test_resolved_finding_retires_prior_comment(self):
        old = {"author_is_workflow": True, "body": f"{MARKER}\nold finding"}
        decision = decide(model_response(), "abc", "abc", old)
        self.assertEqual(decision.action, "replace")
        self.assertIn("Resolved", decision.body)
        comments = replace_own_comment(
            [{"author": "review-bot", "body": old["body"], "created_at": "1"}],
            decision.body,
            "review-bot",
        )
        self.assertEqual(len(comments), 1)
        self.assertIn("Resolved", comments[0]["body"])

    def test_stale_event_cannot_replace_comment(self):
        old = {"author_is_workflow": True, "body": f"{MARKER}\nold finding"}
        decision = decide(model_response([stakeholder_finding()]), "old-sha", "new-sha", old)
        self.assertEqual(decision.action, "stale")

    def test_agent_failure_is_not_a_clean_review(self):
        for response in ("not json", model_response(complete=False), '{"complete":true}'):
            with self.subTest(response=response), self.assertRaises(IncompleteReview):
                decide(response, "abc", "abc")

    def test_response_is_capped_and_findings_require_evidence(self):
        with self.assertRaises(IncompleteReview):
            decide(model_response([stakeholder_finding()] * 4), "abc", "abc")
        with self.assertRaises(IncompleteReview):
            decide(model_response([{"path": "README.md"}]), "abc", "abc")


if __name__ == "__main__":
    unittest.main()
