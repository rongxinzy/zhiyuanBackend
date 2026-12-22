import { handleFetch } from './handler.ts';
import { ProviderPool } from './provider-pool.ts';
import { UserQuota } from './user-quota.ts';

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleFetch(request, env);
  },
} satisfies ExportedHandler<Env>;

export { ProviderPool, UserQuota };
