const CHANNELS = new Set(['stable', 'beta']);
const PLATFORMS = new Set(['win32', 'darwin', 'linux']);
const ARCHITECTURES = new Set(['x64', 'arm64']);
// Legacy variants (default/deb/appimage/full) stay for releases before the
// lite/cpu/cuda inference editions; newer releases publish the edition names.
const VARIANTS = new Set([
  'lite', 'full', 'default', 'deb', 'appimage',
  'cpu', 'cuda', 'deb-cpu', 'deb-cuda', 'appimage-cpu', 'appimage-cuda',
]);
const DEFAULT_DOWNLOADS_ORIGIN = 'https://downloads.rongxzyai.com';

function resolveDownloadsOrigin(origin?: string): string {
  const candidate = typeof origin === 'string' ? origin.trim() : '';
  if (!candidate) return DEFAULT_DOWNLOADS_ORIGIN;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin;
  } catch {
    // Fall back to the production default when the configured origin is malformed.
  }
  return DEFAULT_DOWNLOADS_ORIGIN;
}
const VELOPACK_CHANNELS = new Set([
  'win-x64-lite-beta', 'win-x64-lite-stable',
  'win-x64-cuda-beta', 'win-x64-cuda-stable',
  'osx-arm64-lite-beta', 'osx-arm64-lite-stable',
  'osx-x64-lite-beta', 'osx-x64-lite-stable',
  'win-x64-lite-rehearsal-beta', 'win-x64-lite-rehearsal-stable',
  'win-x64-cuda-rehearsal-beta', 'win-x64-cuda-rehearsal-stable',
  'osx-arm64-lite-rehearsal-beta', 'osx-arm64-lite-rehearsal-stable',
  'osx-x64-lite-rehearsal-beta', 'osx-x64-lite-rehearsal-stable',
]);
const VELOPACK_EXTENSIONS = new Set(['json', 'nupkg', 'exe', 'pkg', 'txt']);
const TELEMETRY_EVENTS = new Set(['app_start', 'update_applied', 'update_failed']);
const TELEMETRY_MAX_BODY_BYTES = 2048;
const SAFE_TELEMETRY_TOKEN = /^[A-Za-z0-9._+-]{1,64}$/;
const ARTIFACT_EXTENSIONS = new Set(['appimage', 'blockmap', 'deb', 'dmg', 'exe', 'zip']);
const ELECTRON_TARGETS = new Map<string, ReadonlySet<string>>([
  ['win32:x64:lite', new Set(['latest.yml'])],
  ['win32:x64:cpu', new Set(['latest.yml'])],
  ['win32:x64:cuda', new Set(['latest.yml'])],
  ['darwin:arm64:default', new Set(['latest-mac.yml'])],
  ['darwin:arm64:cpu', new Set(['latest-mac.yml'])],
  ['darwin:x64:cpu', new Set(['latest-mac.yml'])],
  ['linux:x64:appimage', new Set(['latest-linux.yml'])],
  ['linux:x64:deb', new Set(['latest-linux.yml'])],
  ['linux:x64:appimage-cpu', new Set(['latest-linux.yml'])],
  ['linux:x64:deb-cpu', new Set(['latest-linux.yml'])],
  ['linux:x64:appimage-cuda', new Set(['latest-linux.yml'])],
  ['linux:x64:deb-cuda', new Set(['latest-linux.yml'])],
]);

type Artifact = {
  platform: string;
  arch: string;
  variant: string;
};

type SignedManifest = {
  schemaVersion: number;
  keyId: string;
  algorithm: string;
  payload: string;
  signature: string;
};

type ManifestCollection = {
  schemaVersion: number;
  manifests: SignedManifest[];
};

/** The single switch CI changes after a release generation has passed validation. */
type StablePointer = {
  schemaVersion: 1;
  generation: string;
};

type ActiveRelease = {
  pointer: StablePointer | null;
  legacyManifestKey: string;
};

const json = (body: Record<string, string>, status: number): Response =>
  Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  });

function isSignedManifest(value: unknown): value is SignedManifest {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SignedManifest>;
  return (
    candidate.schemaVersion === 1 &&
    typeof candidate.keyId === 'string' &&
    typeof candidate.algorithm === 'string' &&
    typeof candidate.payload === 'string' &&
    typeof candidate.signature === 'string'
  );
}

function isSafeGeneration(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

function isSafeReleaseVersion(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value);
}

function isStablePointer(value: unknown): value is StablePointer {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StablePointer>;
  return candidate.schemaVersion === 1 && isSafeGeneration(candidate.generation);
}

function decodePayload(encoded: string): Artifact | null {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const value: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), char => char.charCodeAt(0))));
    if (!value || typeof value !== 'object') return null;
    const artifact = (value as { artifact?: unknown }).artifact;
    if (!artifact || typeof artifact !== 'object') return null;
    const candidate = artifact as Partial<Artifact>;
    if (
      typeof candidate.platform !== 'string' ||
      typeof candidate.arch !== 'string' ||
      typeof candidate.variant !== 'string'
    ) {
      return null;
    }
    return candidate as Artifact;
  } catch {
    return null;
  }
}

function selectManifest(value: unknown, target: Artifact): SignedManifest | null {
  const manifests = isSignedManifest(value)
    ? [value]
    : value && typeof value === 'object' && (value as Partial<ManifestCollection>).schemaVersion === 1 && Array.isArray((value as Partial<ManifestCollection>).manifests)
      ? (value as ManifestCollection).manifests
      : [];

  for (const manifest of manifests) {
    if (!isSignedManifest(manifest)) continue;
    const artifact = decodePayload(manifest.payload);
    if (
      artifact?.platform === target.platform &&
      artifact.arch === target.arch &&
      artifact.variant === target.variant
    ) {
      return manifest;
    }
  }
  return null;
}

function isKnownTarget(target: Artifact): boolean {
  return (
    PLATFORMS.has(target.platform) &&
    ARCHITECTURES.has(target.arch) &&
    VARIANTS.has(target.variant)
  );
}

function isElectronTarget(target: Artifact): boolean {
  return ELECTRON_TARGETS.has(`${target.platform}:${target.arch}:${target.variant}`);
}

function isSafeArtifactFilename(value: string): boolean {
  if (!value || value.length > 240 || value === '.' || value === '..') return false;
  if (/[\\/\u0000-\u001f\u007f]/.test(value)) return false;
  const extension = value.split('.').at(-1)?.toLowerCase();
  return extension !== undefined && ARTIFACT_EXTENSIONS.has(extension);
}

function generationKey(pointer: StablePointer, suffix: string): string {
  return `generations/${pointer.generation}/${suffix}`;
}

function parsePathSegment(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return decoded.includes('%') ? null : decoded;
  } catch {
    return null;
  }
}

/** Each channel has its own pointer (channels/<channel>-pointer.json) and legacy manifest. */
async function activeRelease(env: Env, channel: string): Promise<ActiveRelease> {
  const pointerObject = await env.RELEASES.get(`channels/${channel}-pointer.json`);
  if (!pointerObject) return { pointer: null, legacyManifestKey: `channels/${channel}.json` };

  const pointer: unknown = JSON.parse(await pointerObject.text());
  if (!isStablePointer(pointer)) throw new Error('invalid_stable_pointer');
  return {
    pointer,
    legacyManifestKey: generationKey(pointer, `legacy/${channel}.json`),
  };
}

async function responseEtag(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const encoded = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `"${encoded}"`;
}

async function respondWithMetadata(request: Request, object: R2ObjectBody): Promise<Response> {
  const body = await object.text();
  const etag = await responseEtag(body);
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'no-store' } });
  }
  return new Response(body, {
    headers: {
      'content-type': 'application/yaml; charset=utf-8',
      etag,
      'cache-control': 'no-store',
    },
  });
}

async function handleLegacy(request: Request, env: Env, url: URL): Promise<Response> {
  const target: Artifact = {
    platform: url.searchParams.get('platform') ?? '',
    arch: url.searchParams.get('arch') ?? '',
    variant: url.searchParams.get('variant') ?? '',
  };
  const channel = url.searchParams.get('channel') ?? '';
  if (!CHANNELS.has(channel) || !isKnownTarget(target)) {
    return json({ error: 'invalid_request' }, 400);
  }

  try {
    const release = await activeRelease(env, channel);
    const object = await env.RELEASES.get(release.legacyManifestKey);
    if (!object) return json({ error: 'manifest_unavailable' }, 503);

    const collection: unknown = JSON.parse(await object.text());
    const manifest = selectManifest(collection, target);
    if (!manifest) return json({ error: 'artifact_not_found' }, 404);

    const body = JSON.stringify(manifest);
    const etag = await responseEtag(body);
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers: { etag, 'cache-control': 'no-store' } });
    }
    return new Response(body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        etag,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    console.error(JSON.stringify({ event: 'update.manifest_error', error: error instanceof Error ? error.name : 'unknown' }));
    return json({ error: 'manifest_unavailable' }, 503);
  }
}

async function handleElectronFeed(request: Request, env: Env, url: URL): Promise<Response> {
  const segments = url.pathname.split('/').filter(Boolean);
  // /v2/electron/<channel>/<platform>/<arch>/<variant>/<metadata>
  if (segments.length !== 7) return json({ error: 'not_found' }, 404);

  const [v2, electron, channel, encodedPlatform, encodedArch, encodedVariant, encodedFilename] = segments;
  const platform = parsePathSegment(encodedPlatform);
  const arch = parsePathSegment(encodedArch);
  const variant = parsePathSegment(encodedVariant);
  const filename = parsePathSegment(encodedFilename);
  if (
    v2 !== 'v2' ||
    electron !== 'electron' ||
    !CHANNELS.has(channel) ||
    !platform ||
    !arch ||
    !variant ||
    !filename ||
    !isElectronTarget({ platform, arch, variant })
  ) {
    return json({ error: 'invalid_request' }, 400);
  }

  try {
    const release = await activeRelease(env, channel);
    if (!release.pointer) return json({ error: 'metadata_unavailable' }, 503);

    const target = `${platform}-${arch}-${variant}`;
    const metadataNames = ELECTRON_TARGETS.get(`${platform}:${arch}:${variant}`)!;
    if (metadataNames.has(filename)) {
      const object = await env.RELEASES.get(generationKey(release.pointer, `electron/${target}/${filename}`));
      if (!object) return json({ error: 'metadata_not_found' }, 404);
      return respondWithMetadata(request, object);
    }

    return json({ error: 'metadata_not_found' }, 404);
  } catch (error) {
    console.error(JSON.stringify({ event: 'update.electron_feed_error', error: error instanceof Error ? error.name : 'unknown' }));
    return json({ error: 'metadata_unavailable' }, 503);
  }
}

function handleElectronArtifact(url: URL, env: Env): Response {
  const segments = url.pathname.split('/').filter(Boolean);
  // /v2/electron/releases/<version>/<platform>/<arch>/<variant>/<artifact>
  if (segments.length !== 8) return json({ error: 'not_found' }, 404);

  const [v2, electron, releases, encodedVersion, encodedPlatform, encodedArch, encodedVariant, encodedFilename] = segments;
  const version = parsePathSegment(encodedVersion);
  const platform = parsePathSegment(encodedPlatform);
  const arch = parsePathSegment(encodedArch);
  const variant = parsePathSegment(encodedVariant);
  const filename = parsePathSegment(encodedFilename);
  if (
    v2 !== 'v2' ||
    electron !== 'electron' ||
    releases !== 'releases' ||
    !version ||
    !platform ||
    !arch ||
    !variant ||
    !filename ||
    !isSafeReleaseVersion(version) ||
    !isElectronTarget({ platform, arch, variant }) ||
    !isSafeArtifactFilename(filename)
  ) {
    return json({ error: 'invalid_request' }, 400);
  }

  const target = `${platform}-${arch}-${variant}`;
  const location = new URL(
    `/releases/${encodeURIComponent(version)}/${encodeURIComponent(target)}/${encodeURIComponent(filename)}`,
    resolveDownloadsOrigin(env.DOWNLOADS_ORIGIN),
  );
  return new Response(null, {
    status: 307,
    headers: {
      location: location.toString(),
      'cache-control': 'no-store',
    },
  });
}

function isSafeVelopackFilename(value: string): boolean {
  if (!value || value.length > 240 || value === '.' || value === '..') return false;
  if (/[\\/\u0000-\u001f\u007f]/.test(value)) return false;
  const extension = value.split('.').at(-1)?.toLowerCase();
  return extension !== undefined && VELOPACK_EXTENSIONS.has(extension);
}

async function handleVelopackStatic(request: Request, env: Env, url: URL): Promise<Response> {
  const segments = url.pathname.split('/').filter(Boolean);
  const isFeed = segments.length === 4 && segments[0] === 'v2' && segments[1] === 'velopack';
  const isGeneration = segments.length === 5 && segments[0] === 'v2' && segments[1] === 'generations';
  if (!isFeed && !isGeneration) return json({ error: 'not_found' }, 404);

  const channel = parsePathSegment(isFeed ? segments[2] : segments[3]);
  const filename = parsePathSegment(isFeed ? segments[3] : segments[4]);
  const version = isGeneration ? parsePathSegment(segments[2]) : null;
  if (
    !channel || !VELOPACK_CHANNELS.has(channel) || !filename || !isSafeVelopackFilename(filename) ||
    (isGeneration && (!version || !isSafeReleaseVersion(version)))
  ) {
    return json({ error: 'invalid_request' }, 400);
  }

  const key = isGeneration
    ? `v2/generations/${version}/${channel}/${filename}`
    : `v2/velopack/${channel}/${filename}`;
  const object = await env.RELEASES.get(key);
  if (!object) return json({ error: 'not_found' }, 404);

  if (request.headers.get('if-none-match') === object.httpEtag) {
    return new Response(null, { status: 304, headers: { etag: object.httpEtag, 'cache-control': 'no-store' } });
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('content-type', object.httpMetadata?.contentType ?? 'application/octet-stream');
  headers.set('content-length', String(object.size));
  headers.set('etag', object.httpEtag);
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}

async function handleTelemetry(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405);
  }
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > TELEMETRY_MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, 413);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ error: 'invalid_request' }, 400);
  }
  if (rawBody.length > TELEMETRY_MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, 413);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return json({ error: 'invalid_request' }, 400);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return json({ error: 'invalid_request' }, 400);
  }

  const body = parsed as Record<string, unknown>;
  const event = typeof body.event === 'string' ? body.event : '';
  const installId = typeof body.installId === 'string' ? body.installId : '';
  const version = typeof body.version === 'string' ? body.version : '';
  const platform = typeof body.platform === 'string' ? body.platform : '';
  const arch = typeof body.arch === 'string' ? body.arch : '';
  const edition = typeof body.edition === 'string' ? body.edition : '';
  const channel = typeof body.channel === 'string' ? body.channel : '';
  const detail = typeof body.detail === 'string' ? body.detail.trim().slice(0, 64) : '';

  if (
    !TELEMETRY_EVENTS.has(event) ||
    !SAFE_TELEMETRY_TOKEN.test(installId) ||
    !SAFE_TELEMETRY_TOKEN.test(version) ||
    !PLATFORMS.has(platform) ||
    !ARCHITECTURES.has(arch) ||
    !VARIANTS.has(edition) ||
    !CHANNELS.has(channel) ||
    (detail && !SAFE_TELEMETRY_TOKEN.test(detail))
  ) {
    return json({ error: 'invalid_request' }, 400);
  }

  const country = typeof request.cf?.country === 'string' ? request.cf.country : 'unknown';
  env.TELEMETRY?.writeDataPoint({
    indexes: [installId],
    blobs: [event, version, platform, arch, edition, channel, detail, country],
    doubles: [1],
  });

  return new Response(null, {
    status: 204,
    headers: { 'cache-control': 'no-store' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/v1/telemetry') {
      return handleTelemetry(request, env);
    }
    if (url.pathname.startsWith('/v2/velopack/') || url.pathname.startsWith('/v2/generations/')) {
      return request.method === 'GET' || request.method === 'HEAD'
        ? handleVelopackStatic(request, env, url)
        : json({ error: 'not_found' }, 404);
    }
    if (url.pathname.startsWith('/v2/electron/releases/')) {
      return request.method === 'GET' || request.method === 'HEAD'
        ? handleElectronArtifact(url, env)
        : json({ error: 'not_found' }, 404);
    }
    if (request.method !== 'GET') return json({ error: 'not_found' }, 404);
    if (url.pathname === '/v1/updates/latest') return handleLegacy(request, env, url);
    if (url.pathname.startsWith('/v2/electron/')) return handleElectronFeed(request, env, url);
    return json({ error: 'not_found' }, 404);
  },
} satisfies ExportedHandler<Env>;
