/**
 * Full-hydration backfill for the `zhiyuan-model-catalog` D1 library.
 *
 * Discovers flagship seeds + top ModelScope GGUF repos across text-generation,
 * image-text-to-text, any-to-any, and untagged listings, hydrates immutable
 * 40-char commit SHA revisions + SHA-256 checksums + mmproj + split shards from
 * `repo/files`, and upserts verified rows + `model_files` into remote D1.
 *
 * Usage (from zhiyuanBackend):
 *   bun workers/model-catalog/scripts/backfill-d1.ts
 */
import { execFileSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  buildSearchUrl,
  CURATED_FLAGSHIP_SEEDS,
  extractModels,
  getModelScopeDetail,
  getModelScopeRepoFiles,
  isSpeculativeDraftFile,
  isVerifiedGgufModel,
  ModelScopeHttpError,
  normalizeModel,
  type ModelScopeSearchTask,
} from '../src/modelScope.ts';
import { computeDeviceFit } from '../src/deviceFit.ts';
import type { CatalogModel, ModelScopeModel } from '../src/types.ts';

const PAGE_SIZE = 50;
const BATCH_SIZE = Number(process.env.BACKFILL_BATCH_SIZE || 20);
const CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.BACKFILL_CONCURRENCY || 4)));
const MAX_MODELS = Number(process.env.BACKFILL_MAX_MODELS || 600);
const PAGE_SLEEP_MS = Number(process.env.BACKFILL_PAGE_SLEEP_MS || 400);
const DRY_RUN = process.env.BACKFILL_DRY_RUN === '1';
const CONFIG_PATH = path.resolve(import.meta.dirname, '../wrangler.jsonc');
const WRANGLER = process.env.BACKFILL_WRANGLER || 'wrangler';
const MODELSCOPE_TOKENS = (process.env.MODELSCOPE_TOKEN ?? '')
  .split(',')
  .map((token) => token.trim())
  .filter(Boolean);

const TASK_SCANS: ReadonlyArray<{ task: ModelScopeSearchTask; pages: number }> = [
  { task: 'all', pages: Number(process.env.BACKFILL_ALL_PAGES || 6) },
  { task: 'vision', pages: Number(process.env.BACKFILL_VISION_PAGES || 4) },
  { task: 'any-to-any', pages: Number(process.env.BACKFILL_ANY_PAGES || 2) },
  { task: 'unfiltered', pages: Number(process.env.BACKFILL_UNFILTERED_PAGES || 3) },
];

const FAMILY_QUERIES = [
  'Qwen4',
  'MiniCPM5',
  'gemma-4',
  'GLM-4.7',
  'gpt-oss-20b',
  'Qwen3.6',
  'Qwen3.5',
  'MiniCPM-V',
  'MiniCPM-o',
];

const SHA40_PATTERN = /^[a-f0-9]{40}$/i;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function sqlValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  return `'${value.replace(/'/g, "''")}'`;
}

function tokenFor(index: number): string | undefined {
  return MODELSCOPE_TOKENS.length ? MODELSCOPE_TOKENS[index % MODELSCOPE_TOKENS.length] : undefined;
}

const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(20_000) });

async function withRetry<T>(label: string, fn: (attempt: number) => Promise<T>): Promise<T | null> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      const status = error instanceof ModelScopeHttpError ? error.status : undefined;
      if (status === 404) return null;
      const retryAfter = error instanceof ModelScopeHttpError ? error.retryAfterSeconds : undefined;
      const isTransient =
        status === 403 ||
        status === 429 ||
        (status !== undefined && status >= 500) ||
        (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
      if (!isTransient || attempt === 3) {
        console.warn(`[backfill] ${label} skipped: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
      const waitMs = Math.min(30_000, Math.max(1500 * 2 ** attempt, (retryAfter ?? 0) * 1000));
      console.warn(`[backfill] ${label} retry ${attempt + 1} after ${waitMs}ms (status=${status ?? 'err'})`);
      await sleep(waitMs);
    }
  }
  return null;
}

async function fetchListingPage(
  query: string,
  page: number,
  pageSize: number,
  task: ModelScopeSearchTask,
  tokenIdx: number,
): Promise<ModelScopeModel[]> {
  const url = buildSearchUrl(query, page, pageSize, task);
  const result = await withRetry(`listing(${task},q=${query},p=${page})`, async (attempt) => {
    const token = tokenFor(tokenIdx + attempt);
    const response = await timedFetch(url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'ZhiYuan-Model-Catalog/1.0',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!response.ok) throw new ModelScopeHttpError(response.status);
    const payload = (await response.json()) as unknown;
    return extractModels(payload).models;
  });
  return result ?? [];
}

function repoIdOf(model: ModelScopeModel): string | null {
  const raw = typeof model.id === 'string' ? model.id : typeof model.model_id === 'string' ? model.model_id : null;
  return raw && raw.includes('/') ? raw : null;
}

export function buildUpsertBatchSql(models: CatalogModel[]): string {
  const now = new Date().toISOString();
  const statements: string[] = [];
  for (const model of models) {
    const deviceFit = computeDeviceFit(model);
    const parameterCount =
      typeof model.parameterCount === 'number' && Number.isFinite(model.parameterCount)
        ? model.parameterCount
        : null;
    const modelJson = JSON.stringify({ ...model, deviceFit });
    statements.push(
      `INSERT INTO models(id, repo_id, source, name, description, tags_json, sizes_json, capability_json, model_json, downloads, quality_score, trust_score, community_score, featured, featured_rank, updated_at, parameter_count, parameter_count_known, published_at, metadata_status, device_fit_base, device_fit_pro)
VALUES (${sqlValue(model.id)}, ${sqlValue(model.repoId)}, ${sqlValue(model.source)}, ${sqlValue(model.name)}, ${sqlValue(model.description)}, ${sqlValue(JSON.stringify(model.tags))}, ${sqlValue(JSON.stringify(model.sizes))}, ${sqlValue(JSON.stringify(model.capability))}, ${sqlValue(modelJson)}, ${sqlValue(model.downloads ?? null)}, ${sqlValue(model.qualityScore ?? null)}, ${sqlValue(model.trustScore ?? null)}, ${sqlValue(model.communityScore ?? null)}, ${model.isFeatured ? 1 : 0}, ${sqlValue(model.featuredRank ?? null)}, ${sqlValue(now)}, ${sqlValue(parameterCount)}, ${parameterCount === null ? 0 : 1}, ${sqlValue(model.publishedAt ?? null)}, 'verified', ${sqlValue(deviceFit.base)}, ${sqlValue(deviceFit.pro)})
ON CONFLICT(id) DO UPDATE SET
  repo_id = excluded.repo_id,
  source = excluded.source,
  name = excluded.name,
  description = excluded.description,
  tags_json = excluded.tags_json,
  sizes_json = excluded.sizes_json,
  capability_json = excluded.capability_json,
  model_json = excluded.model_json,
  downloads = excluded.downloads,
  quality_score = excluded.quality_score,
  trust_score = excluded.trust_score,
  community_score = excluded.community_score,
  parameter_count = excluded.parameter_count,
  parameter_count_known = excluded.parameter_count_known,
  published_at = COALESCE(excluded.published_at, published_at),
  metadata_status = 'verified',
  device_fit_base = excluded.device_fit_base,
  device_fit_pro = excluded.device_fit_pro,
  updated_at = excluded.updated_at;`,
    );
    statements.push(`DELETE FROM model_files WHERE model_id = ${sqlValue(model.id)};`);
    for (const file of model.files ?? []) {
      statements.push(
        `INSERT INTO model_files(model_id, path, size_bytes, sha256, quantization, is_recommended, download_url)
VALUES (${sqlValue(model.id)}, ${sqlValue(file.path)}, ${sqlValue(file.sizeBytes ?? null)}, ${sqlValue(file.sha256 ?? null)}, ${sqlValue(file.quantization ?? null)}, ${file.isRecommended ? 1 : 0}, ${sqlValue(file.downloadUrl ?? null)})
ON CONFLICT(model_id, path) DO UPDATE SET
  size_bytes = excluded.size_bytes,
  sha256 = excluded.sha256,
  quantization = excluded.quantization,
  is_recommended = excluded.is_recommended,
  download_url = excluded.download_url;`,
      );
    }
  }
  return statements.join('\n');
}

function executeD1SqlFile(sql: string, tag: string): void {
  if (DRY_RUN) return;
  const sqlFile = path.join(tmpdir(), `model-catalog-backfill-${process.pid}-${tag}.sql`);
  writeFileSync(sqlFile, sql, 'utf8');
  try {
    execFileSync(
      WRANGLER,
      ['d1', 'execute', 'zhiyuan-model-catalog', '--remote', '--config', CONFIG_PATH, '--file', sqlFile],
      { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, timeout: 120_000 },
    );
  } finally {
    try {
      unlinkSync(sqlFile);
    } catch {
      // ignore cleanup error
    }
  }
}

async function hydrateCandidate(
  repoId: string,
  summary: ModelScopeModel | undefined,
  index: number,
): Promise<CatalogModel | null> {
  const [owner, repo] = repoId.split('/');
  if (!owner || !repo || isSpeculativeDraftFile(repoId)) return null;
  return withRetry(`hydrate(${repoId})`, async (attempt) => {
    const token = tokenFor(index + attempt);
    if (summary) {
      const files = await getModelScopeRepoFiles(token, owner, repo, 'master', timedFetch);
      const normalized = normalizeModel({ ...summary, files });
      if (!normalized || !isVerifiedGgufModel(normalized)) return null;
      return normalized;
    }
    return await getModelScopeDetail(token, owner, repo, timedFetch);
  });
}

async function main(): Promise<void> {
  const candidates = new Map<string, { repoId: string; summary?: ModelScopeModel }>();
  for (const seed of CURATED_FLAGSHIP_SEEDS) {
    candidates.set(seed.toLowerCase(), { repoId: seed });
  }

  let reqCount = 0;
  for (const query of FAMILY_QUERIES) {
    for (const task of ['unfiltered', 'all'] as const) {
      const models = await fetchListingPage(query, 1, 25, task, reqCount++);
      for (const raw of models) {
        const repoId = repoIdOf(raw);
        if (!repoId || isSpeculativeDraftFile(repoId)) continue;
        const key = repoId.toLowerCase();
        if (!candidates.has(key) || !candidates.get(key)?.summary) {
          candidates.set(key, { repoId, summary: raw });
        }
      }
      await sleep(PAGE_SLEEP_MS);
    }
  }

  for (const { task, pages } of TASK_SCANS) {
    for (let page = 1; page <= pages; page += 1) {
      const models = await fetchListingPage('', page, PAGE_SIZE, task, reqCount++);
      if (!models.length) break;
      for (const raw of models) {
        const repoId = repoIdOf(raw);
        if (!repoId || isSpeculativeDraftFile(repoId)) continue;
        const key = repoId.toLowerCase();
        if (!candidates.has(key) || !candidates.get(key)?.summary) {
          candidates.set(key, { repoId, summary: raw });
        }
      }
      console.log(`[backfill] discovered task=${task} page=${page} unique=${candidates.size}`);
      await sleep(PAGE_SLEEP_MS);
    }
  }

  const ordered = [...candidates.values()].slice(0, MAX_MODELS);
  console.log(`[backfill] hydrating ${ordered.length} candidates (concurrency=${CONCURRENCY}, dryRun=${DRY_RUN})`);

  let cursor = 0;
  let hydratedCount = 0;
  let skippedCount = 0;
  let pinnedCount = 0;
  const ready: CatalogModel[] = [];

  const workers = Array.from({ length: Math.min(CONCURRENCY, ordered.length) }, async () => {
    while (cursor < ordered.length) {
      const idx = cursor++;
      const entry = ordered[idx];
      const model = await hydrateCandidate(entry.repoId, entry.summary, idx);
      if (model && model.runtime?.revision && SHA40_PATTERN.test(model.runtime.revision)) {
        ready.push(model);
        hydratedCount += 1;
        pinnedCount += 1;
      } else {
        skippedCount += 1;
      }
      if ((hydratedCount + skippedCount) % 25 === 0) {
        console.log(
          `[backfill] progress ${hydratedCount + skippedCount}/${ordered.length} hydrated=${hydratedCount} skipped=${skippedCount}`,
        );
      }
    }
  });
  await Promise.all(workers);

  console.log(`[backfill] writing ${ready.length} pinned verified models to D1 in batches of ${BATCH_SIZE}`);
  for (let offset = 0; offset < ready.length; offset += BATCH_SIZE) {
    const chunk = ready.slice(offset, offset + BATCH_SIZE);
    executeD1SqlFile(buildUpsertBatchSql(chunk), `batch-${offset}`);
    console.log(`[backfill] wrote ${Math.min(offset + chunk.length, ready.length)}/${ready.length}`);
  }

  // Purge cached search pages so live /v1/catalog/search immediately reflects fresh rows.
  executeD1SqlFile('DELETE FROM catalog_pages;', 'clear-cache');
  console.log(
    `[backfill] complete: hydrated=${hydratedCount}, pinned40=${pinnedCount}, skipped=${skippedCount}`,
  );
}

main().catch((error) => {
  console.error('[backfill] failed:', error);
  process.exit(1);
});
