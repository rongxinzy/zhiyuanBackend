import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { handleFetch, RETIRED_MODEL_ERROR } from '../src/handler.ts';

function throwingEnv(): Env {
  const fail = (binding: string) => () => {
    throw new Error(`Unexpected access to ${binding}`);
  };
  return {
    ENVIRONMENT: 'production',
    AI: new Proxy({}, { get: fail('AI') }),
    AUTH_SERVICE: new Proxy({}, { get: fail('AUTH_SERVICE') }),
    DB: new Proxy({}, { get: fail('DB') }),
    MODEL_CONFIG: new Proxy({}, { get: fail('MODEL_CONFIG') }),
    PROVIDER_POOL: new Proxy({}, { get: fail('PROVIDER_POOL') }),
    USER_QUOTA: new Proxy({}, { get: fail('USER_QUOTA') }),
  } as unknown as Env;
}

async function withForbiddenFetch<T>(run: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('Unexpected upstream fetch call');
  }) as typeof fetch;
  try {
    const result = await run();
    assert.equal(fetchCalls, 0);
    return result;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('model-pool zhiyuan-free retirement', () => {
  it('keeps GET /health operational', async () => {
    const response = await handleFetch(
      new Request('https://model.example/health'),
      { ENVIRONMENT: 'production' } as Env,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      service: 'zhiyuan-model-pool',
      environment: 'production',
      status: 'ok',
    });
  });

  it('returns 410 Gone on GET /v1/models and /v1/models/zhiyuan-free without touching bindings or upstream', async () => {
    await withForbiddenFetch(async () => {
      for (const path of ['/v1/models', '/v1/models/zhiyuan-free']) {
        const response = await handleFetch(
          new Request(`https://model.example${path}`, {
            method: 'GET',
            headers: { authorization: 'Bearer test-token' },
          }),
          throwingEnv(),
        );
        assert.equal(response.status, 410);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), RETIRED_MODEL_ERROR);
      }
    });
  });

  it('returns 410 Gone on POST /v1/chat/completions, /v1/completions, and /v1/responses with zero upstream calls', async () => {
    await withForbiddenFetch(async () => {
      const cases = [
        {
          path: '/v1/chat/completions',
          headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
          body: JSON.stringify({
            model: 'zhiyuan-free',
            messages: [{ role: 'user', content: 'hello' }],
          }),
        },
        {
          path: '/v1/chat/completions',
          headers: {
            authorization: 'Bearer guest-token',
            'content-type': 'application/json',
            'x-zhiyuan-workload': 'work',
          },
          body: JSON.stringify({
            model: 'zhiyuan-free',
            stream: true,
            messages: [{ role: 'user', content: 'hello' }],
          }),
        },
        {
          path: '/v1/chat/completions',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'zhiyuan-free', messages: [] }),
        },
        {
          path: '/v1/completions',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'zhiyuan-free', prompt: 'hello' }),
        },
        {
          path: '/v1/responses',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'zhiyuan-free', input: 'hello' }),
        },
      ];

      for (const testCase of cases) {
        const response = await handleFetch(
          new Request(`https://model.example${testCase.path}`, {
            method: 'POST',
            headers: testCase.headers,
            body: testCase.body,
          }),
          throwingEnv(),
        );
        assert.equal(response.status, 410);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const payload = (await response.json()) as {
          error?: { code?: unknown; type?: unknown; param?: unknown; message?: unknown };
        };
        assert.equal(payload.error?.code, 'feature_retired');
        assert.equal(payload.error?.type, 'invalid_request_error');
        assert.equal(payload.error?.param, null);
        assert.equal(typeof payload.error?.message, 'string');
        assert.ok((payload.error?.message as string).includes('zhiyuan-free'));
      }
    });
  });

  it('returns 501 for unsupported routes', async () => {
    const response = await handleFetch(
      new Request('https://model.example/unknown'),
      throwingEnv(),
    );
    assert.equal(response.status, 501);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'not_implemented',
        message: 'The ZhiYuan Model Pool API is not implemented yet.',
      },
    });
  });
});
