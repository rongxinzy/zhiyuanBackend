import { WorkerEntrypoint } from 'cloudflare:workers';

import handler from './index.ts';
import { resolveAuthPublicOrigin, validateAccessToken } from './oauth.ts';

export default handler;

export class AuthService extends WorkerEntrypoint<Env> {
  async authenticate(
    accessToken: string,
  ): Promise<{ userId: string; expiresAt: number; kind: 'guest' | 'user' } | null> {
    const identity = await validateAccessToken(
      this.env.SESSION_SIGNING_KEY,
      accessToken,
      Math.floor(Date.now() / 1000),
      resolveAuthPublicOrigin(this.env.AUTH_PUBLIC_ORIGIN),
    );
    return identity
      ? { userId: identity.userId, expiresAt: identity.expiresAt, kind: identity.kind }
      : null;
  }
}
