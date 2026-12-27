import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openCallback } from '../src/services/callback';

test('a fresh authorized callback opens only the matching dialer URI', async () => {
  const uris: string[] = [];
  await openCallback(
    async () => ({ phone_number: '+919000000009' }),
    () => true,
    async (uri) => uris.push(uri),
  );
  assert.deepEqual(uris, ['tel:+919000000009']);
});

test('revocation, session changes and malformed contacts never open a dialer', async () => {
  const never = async () => assert.fail('Unexpected dialer');
  await assert.rejects(
    openCallback(
      async () => {
        throw new Error('revoked');
      },
      () => true,
      never,
    ),
    /revoked/,
  );
  await openCallback(
    async () => ({ phone_number: '+919000000009' }),
    () => false,
    never,
  );
  await assert.rejects(
    openCallback(
      async () => ({ phone_number: '+919000000009#' }),
      () => true,
      never,
    ),
    /Invalid/,
  );
});
