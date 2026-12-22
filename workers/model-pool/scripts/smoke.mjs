import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const LogicalModel = {
  Free: 'zhiyuan-free',
};

const ApiPath = {
  ChatCompletions: '/v1/chat/completions',
  GuestAuth: '/v1/auth/guest',
  Health: '/health',
  Models: '/v1/models',
};

function argumentValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function errorMessage(error) {
  if (!(error instanceof Error)) return String(error);
  const code = typeof error.code === 'string' ? ` (${error.code})` : '';
  if (!(error.cause instanceof Error)) return `${error.name}${code}: ${error.message}`;
  const causeCode = typeof error.cause.code === 'string' ? ` (${error.cause.code})` : '';
  return `${error.name}${code}: ${error.message}; ${error.cause.name}${causeCode}: ${error.cause.message}`;
}

async function request(baseUrl, path, init = {}) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'zhiyuan-model-pool-smoke-'));
  const headerFile = join(temporaryDirectory, 'headers');
  const headers = Object.entries(init.headers ?? {}).map(([name, value]) => `${name}: ${value}`);
  await writeFile(headerFile, `${headers.join('\n')}\n`, { mode: 0o600 });

  try {
    const output = await new Promise((resolveRequest, rejectRequest) => {
      const curl = spawn(
        'curl',
        [
          '--silent',
          '--show-error',
          '--max-time',
          '60',
          '--request',
          init.method ?? 'GET',
          '--header',
          `@${headerFile}`,
          ...(init.body ? ['--data-binary', '@-'] : []),
          '--write-out',
          '\n%{http_code}',
          new URL(path, baseUrl).href,
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      const stdout = [];
      const stderr = [];
      curl.stdout.on('data', chunk => stdout.push(chunk));
      curl.stderr.on('data', chunk => stderr.push(chunk));
      curl.on('error', rejectRequest);
      curl.on('close', code => {
        if (code === 0) {
          resolveRequest(Buffer.concat(stdout).toString('utf8'));
          return;
        }
        rejectRequest(new Error(Buffer.concat(stderr).toString('utf8').trim() || `curl exited ${code}`));
      });
      curl.stdin.end(init.body);
    });
    const separator = output.lastIndexOf('\n');
    assert(separator !== -1, 'curl response did not include an HTTP status');
    const body = output.slice(0, separator);
    const status = Number.parseInt(output.slice(separator + 1), 10);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
    };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function parseJson(response, label) {
  const body = await response.text();
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`${label} returned invalid JSON (HTTP ${response.status}): ${body.slice(0, 200)}`);
  }
}

async function verifyHealth(baseUrl) {
  const response = await request(baseUrl, ApiPath.Health);
  assert(response.ok, `health check returned HTTP ${response.status}`);
  const body = await parseJson(response, 'health check');
  assert(body.status === 'ok', 'health check did not report ok');
  console.log(`PASS health (${body.environment})`);
}

async function verifyRetired(baseUrl, path, label, init = {}) {
  const response = await request(baseUrl, path, init);
  assert(response.status === 410, `${label} returned HTTP ${response.status}, expected 410`);
  const body = await parseJson(response, label);
  assert(body.error?.code === 'feature_retired', `${label} returned unexpected error code: ${body.error?.code}`);
  console.log(`PASS ${label} retired (410 feature_retired)`);
}

async function main() {
  const baseUrl = argumentValue(
    '--base-url',
    'https://zhiyuan-model-pool-staging.windflyme5.workers.dev',
  );
  const authBaseUrl = argumentValue('--auth-base-url', 'https://account.rongxzyai.com');

  await verifyHealth(baseUrl);
  await verifyRetired(authBaseUrl, ApiPath.GuestAuth, 'POST /v1/auth/guest', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installation_id: randomUUID() }),
  });
  await verifyRetired(baseUrl, ApiPath.Models, 'GET /v1/models');
  await verifyRetired(baseUrl, ApiPath.ChatCompletions, 'POST /v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: LogicalModel.Free,
      messages: [{ role: 'user', content: 'Reply with exactly OK.' }],
    }),
  });
  console.log(`Model Pool retirement smoke passed: ${new URL(baseUrl).origin}`);
}

main().catch(error => {
  console.error(`Model Pool smoke failed: ${errorMessage(error)}`);
  process.exitCode = 1;
});
