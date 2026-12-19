import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  AI_OWNER_EMAIL,
  hashAllowlistEmail,
  isAiOwnerUser,
  isValidEmailAddress,
  normalizeAllowlistEmail,
} from './aiClient.ts';

describe('aiClient access helpers', () => {
  it('normalizes and validates emails strictly', () => {
    assert.equal(normalizeAllowlistEmail('  ErnCobn@GMAIL.com '), 'erncobn@gmail.com');
    assert.equal(isValidEmailAddress('user@example.com'), true);
    assert.equal(isValidEmailAddress('not-an-email'), false);
    assert.equal(isValidEmailAddress(''), false);
  });

  it('requires verified email matching AI_OWNER_EMAIL for owner privileges', () => {
    assert.equal(
      isAiOwnerUser({ email: AI_OWNER_EMAIL, emailVerified: true }),
      true
    );
    assert.equal(
      isAiOwnerUser({ email: '  ERNCOBN@GMAIL.COM ', emailVerified: true }),
      true
    );
    assert.equal(
      isAiOwnerUser({ email: AI_OWNER_EMAIL, emailVerified: false }),
      false
    );
    assert.equal(
      isAiOwnerUser({ email: 'someone@gmail.com', emailVerified: true }),
      false
    );
    assert.equal(isAiOwnerUser(null), false);
  });

  it('produces lowercase 64-char SHA-256 hex matching Node crypto', async () => {
    const sample = '  Friend@Example.COM ';
    const expected = crypto
      .createHash('sha256')
      .update('friend@example.com')
      .digest('hex');
    const actual = await hashAllowlistEmail(sample);
    assert.equal(actual, expected);
    assert.match(actual, /^[a-f0-9]{64}$/);
  });
});
