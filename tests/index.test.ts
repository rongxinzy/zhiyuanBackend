import assert from "node:assert/strict";
import { describe, it } from "node:test";

import worker, { type AuthIdentity, type Env } from "../src/index.ts";

const TEST_POOL_KEY_B64 = Buffer.alloc(32, 7).toString("base64");

async function encryptTestKey(rawKey: string, keyId: string): Promise<{ ciphertext: string; iv: string }> {
  const material = Uint8Array.from(Buffer.from(TEST_POOL_KEY_B64, "base64"));
  const cryptoKey = await crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt"]);
  const iv = Uint8Array.from({ length: 12 }, (_, index) => index + 1);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`anysearch-key:${keyId}:v1`) },
    cryptoKey,
    new TextEncoder().encode(rawKey),
  );
  return {
    ciphertext: Buffer.from(encrypted).toString("base64"),
    iv: Buffer.from(iv).toString("base64"),
  };
}

function createMockDb(keyRow: Record<string, unknown> | null): D1Database {
  return {
    prepare(sql: string) {
      return {
        bind(..._args: unknown[]) {
          return {
            async first<T>() {
              if (sql.startsWith("SELECT k.* FROM anysearch_keys")) return keyRow as T;
              if (sql.startsWith("UPDATE anysearch_key_slots")) return { slot_no: 1 } as T;
              return null as T;
            },
            async run() {
              return { success: true };
            },
            async all<T>() {
              return { results: [] as T[] };
            },
          };
        },
      };
    },
    async batch(statements: unknown[]) {
      return statements.map(() => ({ success: true }));
    },
  } as unknown as D1Database;
}

async function createSearchEnv(options: {
  agentToken?: string;
  previousToken?: string;
  authenticate?: (token: string) => Promise<AuthIdentity | null>;
  rateLimitSuccess?: boolean;
  rateLimitKeys?: string[];
  withKey?: boolean;
} = {}): Promise<Env> {
  const keyId = "key-1";
  const keyRow = options.withKey
    ? {
        id: keyId,
        label: "pool-a",
        ...(await (async () => {
          const encrypted = await encryptTestKey("secret-anysearch-api-key", keyId);
          return { key_ciphertext: encrypted.ciphertext, key_iv: encrypted.iv };
        })()),
        status: "active",
        max_concurrency: 2,
        cooldown_until: null,
        last_selected_at: null,
        last_success_at: null,
        consecutive_failures: 0,
        total_requests: 0,
        total_failures: 0,
        created_at: 1,
        updated_at: 1,
      }
    : null;

  return {
    DB: createMockDb(keyRow),
    ADMIN_TOKEN: "admin-secret",
    AGENT_GATEWAY_TOKEN: options.agentToken,
    AGENT_GATEWAY_TOKEN_PREVIOUS: options.previousToken,
    POOL_ENCRYPTION_KEY: TEST_POOL_KEY_B64,
    AUTH_SERVICE: options.authenticate ? { authenticate: options.authenticate } : undefined,
    SEARCH_RATE_LIMITER: {
      async limit({ key }: { key: string }) {
        options.rateLimitKeys?.push(key);
        return { success: options.rateLimitSuccess ?? true };
      },
    },
  };
}

function searchRequest(headers: HeadersInit = {}, body: unknown = { query: "zhiyuan agent" }): Request {
  return new Request("https://search.example/v1/search", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("AnySearch Gateway /v1/search authentication and rate limiting", () => {
  it("allows valid AUTH_SERVICE bearer tokens and rate-limits by userId", async () => {
    const rateLimitKeys: string[] = [];
    let seenToken: string | null = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({ results: [{ title: "ok" }] }, { status: 200 })) as typeof fetch;

    try {
      const env = await createSearchEnv({
        agentToken: "legacy-current",
        authenticate: async (token) => {
          seenToken = token;
          return { userId: "user-123", expiresAt: 1_900_000_000, kind: "user" };
        },
        rateLimitKeys,
        withKey: true,
      });

      const res = await worker.fetch(
        searchRequest({ authorization: "Bearer user-jwt-token", "cf-connecting-ip": "203.0.113.10" }),
        env,
      );

      assert.equal(res.status, 200);
      assert.equal(seenToken, "user-jwt-token");
      assert.deepEqual(rateLimitKeys, ["user:user-123"]);
      const payload = (await res.json()) as { results: Array<{ title: string }>; gateway_request_id: string };
      assert.deepEqual(payload.results, [{ title: "ok" }]);
      assert.equal(typeof payload.gateway_request_id, "string");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("allows legacy AGENT_GATEWAY_TOKEN and rate-limits by CF-Connecting-IP", async () => {
    const rateLimitKeys: string[] = [];
    let authServiceCalled = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({ results: [{ title: "legacy" }] }, { status: 200 })) as typeof fetch;

    try {
      const env = await createSearchEnv({
        agentToken: "legacy-current",
        authenticate: async () => {
          authServiceCalled = true;
          return null;
        },
        rateLimitKeys,
        withKey: true,
      });

      const res = await worker.fetch(
        searchRequest({ authorization: "Bearer legacy-current", "cf-connecting-ip": "198.51.100.42" }),
        env,
      );

      assert.equal(res.status, 200);
      assert.equal(authServiceCalled, false);
      assert.deepEqual(rateLimitKeys, ["ip:198.51.100.42"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("allows AGENT_GATEWAY_TOKEN_PREVIOUS for zero-downtime rotation and falls back to ip:unknown", async () => {
    const rateLimitKeys: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({ results: [{ title: "rotated" }] }, { status: 200 })) as typeof fetch;

    try {
      const env = await createSearchEnv({
        agentToken: "legacy-current",
        previousToken: "legacy-previous",
        rateLimitKeys,
        withKey: true,
      });

      const res = await worker.fetch(
        searchRequest({ authorization: "Bearer legacy-previous" }),
        env,
      );

      assert.equal(res.status, 200);
      assert.deepEqual(rateLimitKeys, ["ip:unknown"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("returns 401 for missing, empty, or invalid bearer tokens without calling rate limiter", async () => {
    const rateLimitKeys: string[] = [];
    const env = await createSearchEnv({
      agentToken: "legacy-current",
      authenticate: async () => null,
      rateLimitKeys,
    });

    for (const headers of [
      {},
      { authorization: "Bearer " },
      { authorization: "Basic abc" },
      { authorization: "Bearer wrong-token" },
    ]) {
      const res = await worker.fetch(searchRequest(headers), env);
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, "unauthorized");
    }
    assert.deepEqual(rateLimitKeys, []);
  });

  it("handles AUTH_SERVICE errors gracefully without leaking internal details or raw tokens", async () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (entry?: unknown) => {
      logs.push(String(entry));
    };

    try {
      const env = await createSearchEnv({
        agentToken: "legacy-current",
        authenticate: async () => {
          throw new Error("internal-secret-db-stack");
        },
      });

      const res = await worker.fetch(
        searchRequest({ authorization: "Bearer super-secret-jwt-value" }),
        env,
      );

      assert.equal(res.status, 503);
      const text = await res.text();
      assert.ok(!text.includes("internal-secret-db-stack"));
      assert.ok(!text.includes("super-secret-jwt-value"));
      const parsed = JSON.parse(text) as { error: { code: string } };
      assert.equal(parsed.error.code, "auth_unavailable");
      assert.ok(logs.every((entry) => !entry.includes("super-secret-jwt-value")));
    } finally {
      console.log = originalLog;
    }
  });

  it("returns 429 when SEARCH_RATE_LIMITER rejects userId and IP paths", async () => {
    const userKeys: string[] = [];
    const userEnv = await createSearchEnv({
      authenticate: async () => ({ userId: "user-999", expiresAt: 1_900_000_000, kind: "user" }),
      rateLimitSuccess: false,
      rateLimitKeys: userKeys,
    });

    const userRes = await worker.fetch(
      searchRequest({ authorization: "Bearer valid-user-token" }),
      userEnv,
    );
    assert.equal(userRes.status, 429);
    assert.equal(userRes.headers.get("retry-after"), "60");
    assert.deepEqual(userKeys, ["user:user-999"]);

    const ipKeys: string[] = [];
    const ipEnv = await createSearchEnv({
      agentToken: "legacy-current",
      rateLimitSuccess: false,
      rateLimitKeys: ipKeys,
    });

    const ipRes = await worker.fetch(
      searchRequest({ authorization: "Bearer legacy-current", "cf-connecting-ip": "192.0.2.55" }),
      ipEnv,
    );
    assert.equal(ipRes.status, 429);
    assert.equal(ipRes.headers.get("retry-after"), "60");
    assert.deepEqual(ipKeys, ["ip:192.0.2.55"]);
  });
});
