<p align="center">
  <strong>ZhiYuan Backend Services</strong> — Backend infrastructure for <a href="https://github.com/rongxinzy/RongxinAI"><strong>知远智能体 / ZhiYuan Agent (Seriya)</strong></a>
</p>

<p align="center">
  <a href="https://github.com/rongxinzy/RongxinAI/stargazers"><img src="https://img.shields.io/github/stars/rongxinzy/RongxinAI?style=flat&logo=github&label=RongxinAI%20Stars" alt="RongxinAI GitHub Stars"></a>
  <a href="https://github.com/rongxinzy/RongxinAI"><img src="https://img.shields.io/badge/Main%20App-rongxinzy%2FRongxinAI-181717?logo=github" alt="RongxinAI Desktop App"></a>
  <a href="https://www.rongxzyai.com"><img src="https://img.shields.io/badge/Website-rongxzyai.com-0A66C2" alt="Official Website"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue" alt="AGPL-3.0 License"></a>
</p>

> **Looking for the open-source desktop AI agent?**
> Visit the main repository: **[`rongxinzy/RongxinAI`](https://github.com/rongxinzy/RongxinAI)** (知远智能体 / ZhiYuan Agent / Seriya) · Official site: **[rongxzyai.com](https://www.rongxzyai.com)**

---

# zhiyuanBackend

Cloudflare Workers and Vercel relay services powering the [**ZhiYuan Agent (`rongxinzy/RongxinAI`)**](https://github.com/rongxinzy/RongxinAI) ecosystem.

## Architecture Overview

`zhiyuanBackend` provides the optional cloud services that support the local-first ZhiYuan desktop client without gating local functionality:

- **Cloudflare Workers** handle public API boundaries, D1-backed state, KV hot routing configs, R2 release distribution, Durable Object quota/provider scheduling, Queues for asynchronous catalog sync, and private Service Bindings between Workers (`zhiyuan-model-pool` validates desktop tokens against `zhiyuan-community-auth` via the internal `AuthService` entrypoint).
- **Vercel Node.js Relays** provide fixed-egress, authenticated HTTP/SSE relays called exclusively by the `model-pool` Worker for specific upstream model providers, while keeping authentication, quotas, affinity, and failover inside Cloudflare.

## Services

### Cloudflare Workers (5)

| Service | Path / Config | Custom Domain | Purpose | Documentation | Check / Test / Deploy Scripts |
| --- | --- | --- | --- | --- | --- |
| **AnySearch Gateway** (`zhiyuan-anysearch-gateway`) | [`wrangler.jsonc`](wrangler.jsonc) · [`src/`](src/) | `search.rongxzyai.com` | Authenticated web-search gateway with `AuthService` + legacy dual-auth, Cloudflare rate limiting, and AES-GCM encrypted D1 key pool | [AnySearch Gateway](#anysearch-gateway) (below) | `npm run types`, `npm run check`, `npm run test:anysearch`, `npm run deploy` |
| **Community Auth** (`zhiyuan-community-auth`) | [`workers/community-auth/`](workers/community-auth/) | `account.rongxzyai.com` | Passwordless email OTP + Turnstile + PKCE desktop login and internal `AuthService` binding (`POST /v1/auth/guest` retired, `410 Gone`) | [`workers/community-auth/README.md`](workers/community-auth/README.md) | `npm run types:community-auth`, `npm run check:community-auth`, `npm run test:community-auth`, `npm run deploy:community-auth` |
| **Model Catalog** (`zhiyuan-model-catalog`) | [`workers/model-catalog/`](workers/model-catalog/) | `models.rongxzyai.com` | Read-oriented ModelScope GGUF catalog, device-fit metadata, D1/Queue sync, and static catalog release feed | [`workers/model-catalog/README.md`](workers/model-catalog/README.md) | `npm run types:catalog`, `npm run check:catalog`, `npm run deploy:catalog` |
| **Model Pool** (`zhiyuan-model-pool`) | [`workers/model-pool/`](workers/model-pool/) | `model.rongxzyai.com` | **Retired** built-in `zhiyuan-free` gateway (`410 Gone`, `feature_retired` on `/v1/models` and `/v1/chat/completions`); `GET /health` remains active | [`workers/model-pool/README.md`](workers/model-pool/README.md) | `npm run types:model-pool`, `npm run check:model-pool`, `npm run test:model-pool`, `npm run migrate:model-pool`, `npm run deploy:model-pool` |
| **Update Service** (`zhiyuan-update-service`) | [`workers/update/`](workers/update/) | `updates.rongxzyai.com` | Desktop installer & auto-update manifest delivery (R2 `zhiyuan-releases`) and update telemetry (Analytics Engine) | [`workers/update/wrangler.jsonc`](workers/update/wrangler.jsonc) | `npm run types:update`, `npm run check:update`, `npm run test:update`, `npm run deploy:update` |

### Vercel Relays (2)

| Service | Path | Upstream Role | Documentation | Test / Deploy |
| --- | --- | --- | --- | --- |
| **Agens Relay** | [`services/agens-relay/`](services/agens-relay/) | Authenticated Vercel Node.js SSE/JSON relay for Model Pool `agens` nodes | [`services/agens-relay/README.md`](services/agens-relay/README.md) | `npm run test:agens-relay` · `node services/agens-relay/deploy.mjs` |
| **Kimi Relay** | [`services/kimi-relay/`](services/kimi-relay/) | Authenticated Vercel Node.js SSE/JSON relay for Model Pool `kimi` nodes | [`services/kimi-relay/README.md`](services/kimi-relay/README.md) | `npm run test:kimi-relay` · `node services/kimi-relay/deploy.mjs` |

## Common Commands

Run from the repository root (`package.json`) after installing dependencies with `npm ci`:

```bash
# Generate Cloudflare Worker binding types
npm run types
npm run types:update
npm run types:catalog
npm run types:model-pool
npm run types:community-auth

# Type-check all 5 Cloudflare Workers
npm run check
npm run check:update
npm run check:catalog
npm run check:model-pool
npm run check:community-auth

# Run unit and contract tests
npm run test:anysearch
npm run test:update
npm run test:model-pool
npm run test:community-auth
npm run test:agens-relay
npm run test:kimi-relay

# Deploy Workers (production / staging)
npm run deploy
npm run deploy:update
npm run deploy:catalog
npm run deploy:community-auth
npm run deploy:model-pool:staging
npm run deploy:model-pool

# Apply Model Pool D1 migrations & run staging smoke tests
npm run migrate:model-pool:staging
npm run migrate:model-pool
npm run smoke:model-pool:staging
```

## Self-Hosting

To deploy `zhiyuanBackend` to your own Cloudflare account:

1. Copy the template Wrangler configurations and fill in your own D1, KV, R2, Turnstile, and custom domain values:
   - `wrangler.example.jsonc` → `wrangler.jsonc`
   - `workers/community-auth/wrangler.example.jsonc` → `workers/community-auth/wrangler.jsonc`
   - `workers/model-pool/wrangler.example.jsonc` → `workers/model-pool/wrangler.jsonc`
   - `workers/model-catalog/wrangler.example.jsonc` → `workers/model-catalog/wrangler.jsonc`
   - `workers/model-catalog/wrangler.feed.example.jsonc` → `workers/model-catalog/wrangler.feed.jsonc`
   - `workers/update/wrangler.example.jsonc` → `workers/update/wrangler.jsonc`
2. Review [`.env.example`](.env.example) for the complete list of Worker secrets, `vars` (`AUTH_PUBLIC_ORIGIN`, `DOWNLOADS_ORIGIN`, etc.), and relay deployment variables, and configure Worker secrets with `wrangler secret put`.
3. For GitHub Actions deployments (`.github/workflows/deploy-workers.yml`), configure the `CLOUDFLARE` API token secret and optionally `CLOUDFLARE_ACCOUNT_ID` as a repository secret or variable (optional when the API token is scoped to a single account).

## AnySearch Gateway

The root Worker (`wrangler.jsonc` / `src/`) exposes an authenticated, rate-limited AnySearch endpoint to ZhiYuan Agents. Each stored AnySearch key is one independent account and one flat pool member. Raw keys are AES-GCM encrypted before entering D1; neither raw bearer tokens, decrypted keys, nor search queries are written to logs.

### Endpoints

- `GET /health`
- `POST /v1/search` — `Authorization: Bearer <token>`; accepts a valid `zhiyuan-community-auth` access token verified via the `AUTH_SERVICE` service binding (rate-limited per `userId` via `SEARCH_RATE_LIMITER`) or a legacy `AGENT_GATEWAY_TOKEN` / `AGENT_GATEWAY_TOKEN_PREVIOUS` static token (rate-limited per client IP for backward compatibility).
- `POST /admin/keys` — `Authorization: Bearer $ADMIN_TOKEN`; JSON: `{ "label": "account-a", "key": "<YOUR_ANYSEARCH_KEY>", "max_concurrency": 2 }`
- `GET /admin/keys` — returns metadata only
- `PATCH /admin/keys/:id` — JSON: `{ "status": "active|cooldown|exhausted|disabled", "max_concurrency": 20 }`; concurrency can be increased to 50 per key.

Search accepts `query`, `max_results` (1-20), `tag`, `zone`, `language`, and `params`. It returns AnySearch's JSON response plus `gateway_request_id`.

### Production Setup

1. Copy `wrangler.example.jsonc` (for self-hosting) or use `wrangler.jsonc`, create the D1 database, and configure its `database_id` (replacing `REPLACE_WITH_D1_DATABASE_ID`), `AUTH_SERVICE` service binding, and `SEARCH_RATE_LIMITER` binding.
2. Set the required secrets using `wrangler secret put`: `POOL_ENCRYPTION_KEY` (base64-encoded 32 random bytes), `ADMIN_TOKEN`, and `AGENT_GATEWAY_TOKEN` (plus optional `AGENT_GATEWAY_TOKEN_PREVIOUS` during zero-downtime token rotation).
3. Apply migrations and deploy (`npm run deploy`). The production custom domain is `search.rongxzyai.com`.
4. Add each AnySearch key through `/admin/keys`; never commit real secrets, tokens, or API keys to this repository or any config file.

`/v1/search` leases a key slot from D1, retries once only for an upstream 5xx/network failure, and marks keys disabled (401/403), exhausted (402), or temporarily cooled down (429). The Chat/Agent integration should invoke this endpoint only from the Electron main process or a server-side component—not from a renderer/browser bundle.

## License

This repository is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [`LICENSE`](LICENSE) for details, matching [`rongxinzy/RongxinAI`](https://github.com/rongxinzy/RongxinAI/blob/main/LICENSE).
