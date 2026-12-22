import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import worker from '../src/index.ts';
import { normalizeEmail } from '../src/validation.ts';

function throwingBindingsEnv(): Env {
  const fail = (binding: string) => () => {
    throw new Error(`Unexpected access to ${binding}`);
  };
  return {
    AUTH_DB: new Proxy({}, { get: fail('AUTH_DB') }),
    EMAIL_RATE_LIMITER: new Proxy({}, { get: fail('EMAIL_RATE_LIMITER') }),
    GUEST_TOKEN_RATE_LIMITER: new Proxy({}, { get: fail('GUEST_TOKEN_RATE_LIMITER') }),
    IP_RATE_LIMITER: new Proxy({}, { get: fail('IP_RATE_LIMITER') }),
    get SESSION_SIGNING_KEY() {
      throw new Error('Unexpected access to SESSION_SIGNING_KEY');
    },
  } as unknown as Env;
}

describe('community auth Worker', () => {
  it('normalizes valid email addresses and rejects malformed values', () => {
    assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
    assert.equal(normalizeEmail('invalid'), null);
    assert.equal(normalizeEmail(null), null);
  });

  it('serves a no-store health response without requiring bindings', async () => {
    const response = await worker.fetch(
      new Request('https://account.example/health'),
      {} as Env,
      {} as ExecutionContext,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, service: 'zhiyuan-community-auth' });
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });

  it('serves the same-origin login page with a strict page CSP', async () => {
    const response = await worker.fetch(
      new Request('https://account.example/login'),
      { TURNSTILE_SITEKEY: 'sitekey' } as Env,
      {} as ExecutionContext,
    );
    assert.equal(response.status, 200);
    assert.match(await response.text(), /cf-turnstile/u);
    assert.match(response.headers.get('content-security-policy') ?? '', /challenges\.cloudflare\.com/u);
  });

  it('does not expose unsupported routes', async () => {
    const response = await worker.fetch(
      new Request('https://account.example/v1/auth/email/challenges'),
      {} as Env,
      {} as ExecutionContext,
    );
    assert.equal(response.status, 404);
  });

  it('returns 410 Gone for POST /v1/auth/guest without touching bindings or issuing tokens', async () => {
    for (const body of [
      JSON.stringify({ installation_id: 'a3fa9f42-9720-4716-b85d-8e4d8ae07a82' }),
      JSON.stringify({ installation_id: 'invalid' }),
      'not-json',
    ]) {
      const response = await worker.fetch(
        new Request('https://account.example/v1/auth/guest', {
          method: 'POST',
          headers: {
            'cf-connecting-ip': '192.0.2.1',
            'content-type': 'application/json',
          },
          body,
        }),
        throwingBindingsEnv(),
        {} as ExecutionContext,
      );
      assert.equal(response.status, 410);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const payload = (await response.json()) as {
        access_token?: unknown;
        error?: { code?: unknown; message?: unknown };
      };
      assert.equal(payload.access_token, undefined);
      assert.equal(payload.error?.code, 'feature_retired');
      assert.equal(typeof payload.error?.message, 'string');
      assert.ok((payload.error?.message as string).length > 0);
    }
  });
});
