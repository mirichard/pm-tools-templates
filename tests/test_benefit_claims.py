from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
checks = runpy.run_path(str(ROOT / 'scripts/check-benefit-claims.py'))


class BenefitClaims(unittest.TestCase):
    def test_unsupported_outcomes(self):
        for text, issue in [
            ('**Faster delivery:** 25-50% reduction in time to market', 'delivery promise'),
            ('Higher quality: 30–60% reduction in defects', 'defect promise'),
            ('20 – 40 percent improvement in team\nengagement', 'engagement promise'),
            ('1 hour of planning saves 10 hours of execution', 'planning ratio'),
            ('One hour of planning saves ten hours of execution', 'planning ratio'),
            ('Typical 15-25% improvement in budget accuracy', 'financial promise'),
            ('95% of projects using these templates report improved outcomes', 'project outcomes'),
            ('94% of integrations deployed successfully within 30 days', 'rollout outcomes'),
            ('78% of organizations using these frameworks achieve goals', 'framework outcomes'),
            ('80% less time spent on data entry', 'automation promise')
        ]:
            with self.subTest(text=text):
                self.assertIn(issue, checks['unsupported'](text))

    def test_targets_and_estimates(self):
        self.assertEqual(checks['unsupported'](
            'Fictional budget: $1,500 per person. Target: cut processing time from 4 hours to 3 (25%).'), [])

    def test_scenarios(self):
        text = (ROOT / checks['SELECTOR']).read_text(encoding='utf-8')
        self.assertEqual(checks['score_errors'](text), [])
        for before, after, reason in [
            ('**87**', '**83**', 'expected 87'),
            ('**55**', '**75**', 'expected 55'),
            ('**130**', '**127**', 'expected 130'),
            ('| Time Constraints | 4 | Narrow', '| Time Constraints | 8 | Narrow', 'one score')
        ]:
            with self.subTest(before=before):
                self.assertIn(reason, ' '.join(checks['score_errors'](text.replace(before, after))))
