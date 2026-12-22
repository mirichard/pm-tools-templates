"""Validate SMTP configuration gates with synthetic credentials, never send mail."""

import itertools
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import re

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ("status-reporting.yml", "weekly-status-email.yml")
KEYS = ("EMAIL_USERNAME", "EMAIL_PASSWORD", "EMAIL_RECIPIENTS", "EMAIL_FROM")
SYNTHETIC = {
    "EMAIL_USERNAME": "fixture-user",
    "EMAIL_PASSWORD": "fixture-secret-password",
    "EMAIL_RECIPIENTS": 'one@example.test, "Döe, Jane" <two@example.test>',
    "EMAIL_FROM": 'Fixture sender <sender@example.test>',
}


class SmtpConfigurationTests(unittest.TestCase):
    def delivery(self, filename):
        workflow = (ROOT / ".github/workflows" / filename).read_text()
        job_name = "monday-email" if filename == "status-reporting.yml" else "send-email"
        job = workflow.split(f"  {job_name}:\n", 1)[1]
        before, validation_and_send = job.split("      - name: Validate configured SMTP envelope\n", 1)
        validation, sender = validation_and_send.split("      - name: " +
                                      ("📧 Send Status Email" if filename == "status-reporting.yml" else "Send Status Email") + "\n", 1)
        self.assertIn("uses: dawidd6/action-send-mail@", sender)
        self.assertNotIn("action-send-mail", before + validation)
        return workflow, job, validation, sender

    def script(self, validation):
        return "\n".join(line[10:] for line in validation.split("        run: |\n", 1)[1].splitlines())

    def test_all_four_secrets_required_before_validation_or_smtp(self):
        evaluator = r"""
        const fs = require('node:fs');
        const vm = require('node:vm');
        const {expression, cases} = JSON.parse(fs.readFileSync(0, 'utf8'));
        process.stdout.write(JSON.stringify(cases.map(secrets =>
          Boolean(vm.runInNewContext(expression, {secrets}, {timeout: 100})))));
        """
        matrix = [
            {key: SYNTHETIC[key] if present else "" for key, present in zip(KEYS, bits)}
            for bits in itertools.product((False, True), repeat=4)
        ]
        for filename in WORKFLOWS:
            workflow, job, validation, sender = self.delivery(filename)
            expression = re.search(r"^      EMAIL_CONFIGURED: \$\{\{ (.+) \}\}$", job, re.M).group(1)
            result = subprocess.run(["node", "-e", evaluator],
                                    input=json.dumps({"expression": expression, "cases": matrix}),
                                    text=True, capture_output=True, check=True)
            self.assertEqual(json.loads(result.stdout), [all(c.values()) for c in matrix], filename)
            self.assertEqual(re.search(r"^        if: (.+)$", validation, re.M).group(1),
                             re.search(r"^        if: (.+)$", sender, re.M).group(1))
            self.assertNotIn("continue-on-error", validation)
            self.assertNotRegex(workflow, r"(?m)^ +MAIL_(?:RECIPIENTS|FROM):")
            self.assertIn("to: ${{ secrets.EMAIL_RECIPIENTS }}", sender)
            self.assertIn("from: ${{ secrets.EMAIL_FROM }}", sender)
            self.assertIn("username: ${{ secrets.EMAIL_USERNAME }}", sender)
            self.assertIn("password: ${{ secrets.EMAIL_PASSWORD }}", sender)
            self.assertNotIn("env.MAIL_", sender)
            for key in KEYS:
                self.assertIn(key + ": ${{ secrets." + key + " }}", validation)

    def test_real_gate_accepts_mailbox_lists_and_surrounding_display_names(self):
        with tempfile.TemporaryDirectory() as directory:
            for filename in WORKFLOWS:
                _, _, validation, _ = self.delivery(filename)
                for to, sender in [
                    ("one@example.test", "sender@example.test"),
                    ('one@example.test, second@example.test', 'Fixture sender <sender@example.test>'),
                    ('"Döe, Jane" <one@example.test>, two@example.test', 'Fixture <sender@example.test>'),
                    ('"local,part"@example.test, équipe@example.test', 'sender@exämple.test'),
                ]:
                    result = subprocess.run(["bash", "-euo", "pipefail", "-c", self.script(validation)],
                                            cwd=directory, env={**os.environ, **SYNTHETIC,
                                                                 "EMAIL_RECIPIENTS": to, "EMAIL_FROM": sender},
                                            text=True, capture_output=True)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(result.stdout.strip(), "SMTP envelope configuration validated.")
                    self.assertNotIn(to, result.stdout + result.stderr)
                    self.assertNotIn(sender, result.stdout + result.stderr)

    def test_real_gate_rejects_incomplete_or_malformed_without_leaking_configuration(self):
        invalid = [{key: value} for key in KEYS for value in ("", "   ")]
        invalid += [{"EMAIL_RECIPIENTS": value} for value in (
            "not-a-mailbox", "one@example.test, missing", "one@@example.test",
            "one@example.test\r\nBcc: injected@example.test",
            "one@example.test\u2028Bcc: injected@example.test",
        )]
        invalid += [{"EMAIL_FROM": value} for value in (
            "not-a-valid-fixture-sender", "one@example.test, two@example.test", "sender@example.test\nCc: injected@example.test",
        )]
        with tempfile.TemporaryDirectory() as directory:
            for filename in WORKFLOWS:
                _, _, validation, _ = self.delivery(filename)
                for override in invalid:
                    env = {**SYNTHETIC, **override}
                    result = subprocess.run(["bash", "-euo", "pipefail", "-c", self.script(validation)],
                                            cwd=directory, env={**os.environ, **env},
                                            text=True, capture_output=True)
                    self.assertNotEqual(result.returncode, 0, (filename, override))
                    self.assertIn("no email attempted", result.stderr)
                    self.assertNotIn("Traceback", result.stderr)
                    for value in env.values():
                        if value.strip():
                            self.assertNotIn(value, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
