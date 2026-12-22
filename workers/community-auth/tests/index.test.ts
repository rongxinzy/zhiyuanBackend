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
    const html = await response.text();
    assert.match(html, /cf-turnstile/u);
    assert.match(html, /<html lang="zh-CN">/u);
    assert.match(response.headers.get('content-security-policy') ?? '', /challenges\.cloudflare\.com/u);
    assert.equal(response.headers.get('vary'), 'Accept-Language');
  });

  it('serves the English login page for ?lang=en and Accept-Language: en-US,en;q=0.9', async () => {
    const queryResponse = await worker.fetch(
      new Request('https://account.example/login?lang=en&state=keepme', {
        headers: { 'accept-language': 'zh-CN,zh;q=0.9' },
      }),
      { TURNSTILE_SITEKEY: 'sitekey' } as Env,
      {} as ExecutionContext,
    );
    assert.equal(queryResponse.status, 200);
    const queryHtml = await queryResponse.text();
    assert.match(queryHtml, /<html lang="en">/u);
    assert.match(queryHtml, /Sign in to Zhiyuan/u);
    assert.match(queryHtml, /href="\/login\?lang=zh&amp;state=keepme"/u);
    assert.match(queryHtml, /href="\/login\?lang=en&amp;state=keepme"/u);

    const headerResponse = await worker.fetch(
      new Request('https://account.example/login', {
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      }),
      { TURNSTILE_SITEKEY: 'sitekey' } as Env,
      {} as ExecutionContext,
    );
    assert.equal(headerResponse.status, 200);
    const headerHtml = await headerResponse.text();
    assert.match(headerHtml, /<html lang="en">/u);
    assert.match(headerHtml, /Send verification code/u);

    const zhHeaderResponse = await worker.fetch(
      new Request('https://account.example/login', {
        headers: { 'accept-language': 'zh-CN' },
      }),
      { TURNSTILE_SITEKEY: 'sitekey' } as Env,
      {} as ExecutionContext,
    );
    assert.equal(zhHeaderResponse.status, 200);
    const zhHtml = await zhHeaderResponse.text();
    assert.match(zhHtml, /<html lang="zh-CN">/u);
    assert.match(zhHtml, /发送验证码/u);
  });

  it('renders localized expired authorization request message on /login', async () => {
    const expiredDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => null,
        }),
      }),
    } as unknown as D1Database;

    const response = await worker.fetch(
      new Request('https://account.example/login?request=11111111-1111-1111-1111-111111111111&lang=en'),
      { AUTH_DB: expiredDb, TURNSTILE_SITEKEY: 'sitekey' } as Env,
      {} as ExecutionContext,
    );
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<html lang="en">/u);
    assert.match(html, /This sign-in request has expired\./u);
  });

  it('sends localized English or Chinese OTP emails based on body locale or Accept-Language', async () => {
    const capturedEmails: Array<{ subject: string; text: string; html: string }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = String(input);
      if (target === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        return Response.json({
          success: true,
          hostname: 'account.example',
          action: 'login-email-challenge',
        });
      }
      if (target === 'https://api.resend.com/emails') {
        capturedEmails.push(JSON.parse(String(init?.body)) as { subject: string; text: string; html: string });
        return Response.json({ id: 'resend_msg_1' });
      }
      throw new Error(`Unexpected fetch to ${target}`);
    }) as typeof fetch;

    const mockEnv = {
      AUTH_DB: {
        prepare: () => ({
          bind: () => ({
            first: async () => ({ id: 'challenge-1' }),
            run: async () => ({ success: true }),
          }),
        }),
      },
      IP_RATE_LIMITER: { limit: async () => ({ success: true }) },
      EMAIL_RATE_LIMITER: { limit: async () => ({ success: true }) },
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      TURNSTILE_EXPECTED_HOSTNAME: 'account.example',
      TURNSTILE_EXPECTED_ACTION: 'login-email-challenge',
      OTP_PEPPER: 'pepper-secret',
      RESEND_API_KEY: 'resend-key',
      LOGIN_EMAIL_FROM: '知远 <login@auth.rongxzyai.com>',
    } as unknown as Env;

    try {
      const enResponse = await worker.fetch(
        new Request('https://account.example/v1/auth/email/challenges', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'accept-language': 'zh-CN',
          },
          body: JSON.stringify({
            email: 'user@example.com',
            turnstile_token: 'valid-token',
            locale: 'en',
          }),
        }),
        mockEnv,
        {} as ExecutionContext,
      );
      assert.equal(enResponse.status, 202);
      assert.equal(capturedEmails.length, 1);
      assert.equal(capturedEmails[0].subject, 'Your Zhiyuan verification code');
      assert.match(capturedEmails[0].text, /Your Zhiyuan verification code is:/u);

      const zhResponse = await worker.fetch(
        new Request('https://account.example/v1/auth/email/challenges', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'accept-language': 'zh-CN',
          },
          body: JSON.stringify({
            email: 'user@example.com',
            turnstile_token: 'valid-token',
          }),
        }),
        mockEnv,
        {} as ExecutionContext,
      );
      assert.equal(zhResponse.status, 202);
      assert.equal(capturedEmails.length, 2);
      assert.equal(capturedEmails[1].subject, '你的知远登录验证码');
      assert.match(capturedEmails[1].text, /你的知远登录验证码是：/u);
    } finally {
      globalThis.fetch = originalFetch;
    }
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

  it('uses AUTH_PUBLIC_ORIGIN for POST /v1/auth/authorize login_url and falls back to production default', async () => {
    const authDb = {
      prepare: () => ({
        bind: () => ({
          run: async () => ({ success: true }),
        }),
      }),
    } as unknown as D1Database;
    const body = JSON.stringify({
      redirect_uri: 'zhiyuan://auth/callback',
      state: 'x'.repeat(43),
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
    });

    const customResponse = await worker.fetch(
      new Request('https://auth.selfhosted.example/v1/auth/authorize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
      {
        AUTH_DB: authDb,
        AUTH_PUBLIC_ORIGIN: 'https://auth.selfhosted.example/',
      } as unknown as Env,
      {} as ExecutionContext,
    );
    assert.equal(customResponse.status, 201);
    const customPayload = (await customResponse.json()) as { login_url: string };
    assert.match(customPayload.login_url, /^https:\/\/auth\.selfhosted\.example\/login\?request=/u);

    const defaultResponse = await worker.fetch(
      new Request('https://account.rongxzyai.com/v1/auth/authorize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
      { AUTH_DB: authDb } as unknown as Env,
      {} as ExecutionContext,
    );
    assert.equal(defaultResponse.status, 201);
    const defaultPayload = (await defaultResponse.json()) as { login_url: string };
    assert.match(defaultPayload.login_url, /^https:\/\/account\.rongxzyai\.com\/login\?request=/u);
  });
});
