import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePreviewPath } from '../server.js';

test('preview path boundary accepts only indexed repository paths', () => {
  const trustedPath = '/indexed/repository/docs/guide.md';
  const allowed = new Map([['docs/guide.md', trustedPath]]);
  assert.equal(resolvePreviewPath('docs/guide.md', allowed), trustedPath);
  assert.equal(resolvePreviewPath('../package.json', allowed), null);
  assert.equal(resolvePreviewPath('docs/guide.md/../../package.json', allowed), null);
  assert.equal(resolvePreviewPath('/etc/passwd', allowed), null);
});
