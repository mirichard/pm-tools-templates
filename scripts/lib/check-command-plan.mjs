// CI checks are deliberately limited to the exact command forms used by the
// coverage contract. Add a reviewed argv plan here when a new check is needed.
const COMMANDS = new Map([
  ['npm test', [['npm', 'test']]],
  ['npm run lint', [['npm', 'run', 'lint']]],
  ['npm run build', [['npm', 'run', 'build']]],
  ['npm run test:a11y', [['npm', 'run', 'test:a11y']]],
  ['npm run ci', [['npm', 'run', 'ci']]],
  ['npx playwright install --with-deps chromium', [['npx', 'playwright', 'install', '--with-deps', 'chromium']]],
  ['npm ci --prefix ../../demos/288-template-customization --no-audit --no-fund && npx playwright install --with-deps chromium',
    [['npm', 'ci', '--prefix', '../../demos/288-template-customization', '--no-audit', '--no-fund'],
      ['npx', 'playwright', 'install', '--with-deps', 'chromium']]],
  ['npm run test:a11y && npm run test:uat', [['npm', 'run', 'test:a11y'], ['npm', 'run', 'test:uat']]],
]);

export function commandPlan(command) {
  const plan = COMMANDS.get(command);
  if (!plan) throw new Error('Unsupported CI command; add a reviewed argv plan');
  return plan.map(argv => [...argv]);
}
