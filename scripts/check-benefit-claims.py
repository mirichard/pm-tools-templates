"""Check published guidance for recurring claims and inconsistent scorecards."""
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
SELECTOR = 'docs/getting-started/methodology-selector.md'

# Match a number AND its asserted meaning, including wrapped or styled text.
# New claims still need the independent editorial review in CONTRIBUTING.md.
PHRASES = {
    'delivery promise': r'25\s*-\s*50\s*%.{0,40}(?:time to market|faster delivery)',
    'defect promise': r'30\s*-\s*60\s*%.{0,40}defect',
    'engagement promise': r'20\s*-\s*40\s*%.{0,40}engagement',
    'planning ratio': r'\b(?:one|1) hour of planning saves? (?:ten|10) hours?\b',
    'financial promise': r'typical .{0,15}% improvement in budget accuracy',
    'project outcomes': r'\d+% of projects using these templates report improved outcomes',
    'rollout outcomes': r'\d+% of integrations deployed successfully within',
    'framework outcomes': r'\d+% of organizations using these frameworks achieve',
    'automation promise': r'\d+% (?:less time spent on data entry|reduction in manual timesheet compilation)',
}


def unsupported(text):
    text = re.sub(r'[*_`]', '', text.casefold())
    text = ' '.join(text.replace('–', '-').replace('—', '-').split())
    text = re.sub(r'\s+percent\b', '%', text)
    return [name for name, pattern in PHRASES.items() if re.search(pattern, text)]


def score_errors(text):
    """Recompute from the displayed weights and each complete example."""
    groups = text.split('### Scenario ')[1:]
    weights = re.findall(r'^\| ([^|]+)\|\s*(\d+)\s*\|\s*___', text, re.M)
    factors = {key.strip(): int(value) for key, value in weights}
    if len(weights) != 10 or len(factors) != 10 or sum(factors.values()) != 30 or len(groups) < 3:
        return ['missing weights or examples']
    errors = []
    for number, group in enumerate(groups, 1):
        rows = re.findall(r'^\| ([^|]+)\|\s*([1-5])\s*\|', group.split('**Recommendation:**')[0], re.M)
        scores = {key.strip(): int(value) for key, value in rows}
        if len(rows) != len(factors) or scores.keys() != factors.keys():
            errors.append(f'scenario {number} needs one score per factor')
            continue
        total = sum(weight * scores[key] for key, weight in factors.items())
        method = ('Agile' if total <= 60 else 'Hybrid' if total <= 90
                  else 'Traditional' if total <= 120 else 'Highly Traditional')
        if f'| **Total Weighted Score** | **{total}** | **→ {method} Methodology** |' not in group:
            errors.append(f'scenario {number} expected {total} and {method}')
    return errors


def check(root, pages):
    errors = []
    for name in pages:
        text = (root / name).read_text(encoding='utf-8')
        findings = unsupported(text)
        if name == SELECTOR:
            findings.extend(score_errors(text))
        errors.extend(f'{name}: {message}' for message in findings)
    return errors


if __name__ == '__main__':
    sources = runpy.run_path(str(ROOT / 'scripts/check-public-journeys.py'))['source_pages']()
    if SELECTOR not in sources:
        raise SystemExit('Missing selector in public navigation')
    issues = check(ROOT, sources)
    print(f'Checked {len(sources)} public sources and selector calculations')
    if issues:
        raise SystemExit('\n'.join(issues))
