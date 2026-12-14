import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('security.txt contains valid disclosure metadata', () => {
  const content = readFileSync(new URL('../public/.well-known/security.txt', import.meta.url), 'utf8');
  assert.match(content, /^Contact: mailto:security@no-te\.org$/m);
  assert.match(content, /^Canonical: https:\/\/no-te\.org\/\.well-known\/security\.txt$/m);
  const expiry = content.match(/^Expires: (.+)$/m)?.[1];
  assert.match(expiry ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(Date.parse(expiry) > Date.now(), 'Renew expired security.txt');
});
