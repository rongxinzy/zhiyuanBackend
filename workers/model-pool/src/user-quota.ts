import { DurableObject } from 'cloudflare:workers';

import { SessionAffinityStore, type SessionBinding } from './session-affinity.ts';
import type { TokenUsage } from './usage.ts';

export interface QuotaLimits {
  dailyRequests: number | null;
  dailyTokens: number | null;
  monthlyTokens: number | null;
}

export const QuotaDenialReason = {
  DailyRequests: 'daily_requests',
  DailyTokens: 'daily_tokens',
  MonthlyTokens: 'monthly_tokens',
} as const;

export interface RequestQuotaResult {
  allowed: boolean;
  reason?: (typeof QuotaDenialReason)[keyof typeof QuotaDenialReason];
  remainingRequests: number | null;
  remainingTokens: number | null;
}

export class UserQuota extends DurableObject<Env> {
  private readonly sessions: SessionAffinityStore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sessions = new SessionAffinityStore(ctx.storage.sql);
  }

  beginSession(key: string) {
    return this.sessions.begin(key);
  }

  finishSession(key: string, token: string, binding: SessionBinding) {
    return this.sessions.finish(key, token, binding);
  }

  releaseSession(key: string, token: string) {
    this.sessions.release(key, token);
  }

  async reserveRequest(limits: QuotaLimits, date: string): Promise<RequestQuotaResult> {
    const month = date.slice(0, 7);
    const requestKey = `requests:${date}`;
    const dailyTokenKey = `tokens:${date}`;
    const monthlyTokenKey = `tokens:${month}`;
    const [currentRequests, currentDailyTokens, currentMonthlyTokens] = await Promise.all([
      this.ctx.storage.get<number>(requestKey),
      this.ctx.storage.get<number>(dailyTokenKey),
      this.ctx.storage.get<number>(monthlyTokenKey),
    ]);
    const requests = currentRequests ?? 0;
    const dailyTokens = currentDailyTokens ?? 0;
    const monthlyTokens = currentMonthlyTokens ?? 0;
    const remainingTokens = Math.min(
      limits.dailyTokens === null ? Number.POSITIVE_INFINITY : limits.dailyTokens - dailyTokens,
      limits.monthlyTokens === null
        ? Number.POSITIVE_INFINITY
        : limits.monthlyTokens - monthlyTokens,
    );
    const normalizedRemainingTokens = Number.isFinite(remainingTokens)
      ? Math.max(0, remainingTokens)
      : null;

    if (limits.dailyRequests !== null && requests >= limits.dailyRequests) {
      return {
        allowed: false,
        reason: QuotaDenialReason.DailyRequests,
        remainingRequests: 0,
        remainingTokens: normalizedRemainingTokens,
      };
    }
    if (limits.dailyTokens !== null && dailyTokens >= limits.dailyTokens) {
      return {
        allowed: false,
        reason: QuotaDenialReason.DailyTokens,
        remainingRequests:
          limits.dailyRequests === null ? null : Math.max(0, limits.dailyRequests - requests),
        remainingTokens: 0,
      };
    }
    if (limits.monthlyTokens !== null && monthlyTokens >= limits.monthlyTokens) {
      return {
        allowed: false,
        reason: QuotaDenialReason.MonthlyTokens,
        remainingRequests:
          limits.dailyRequests === null ? null : Math.max(0, limits.dailyRequests - requests),
        remainingTokens: 0,
      };
    }

    const next = requests + 1;
    await this.ctx.storage.put(requestKey, next);
    return {
      allowed: true,
      remainingRequests:
        limits.dailyRequests === null ? null : Math.max(0, limits.dailyRequests - next),
      remainingTokens: normalizedRemainingTokens,
    };
  }

  async recordTokens(usage: TokenUsage, date: string): Promise<void> {
    const totalTokens = usage.inputTokens + usage.outputTokens;
    if (totalTokens === 0) return;
    const month = date.slice(0, 7);
    const dailyTokenKey = `tokens:${date}`;
    const monthlyTokenKey = `tokens:${month}`;
    const [dailyTokens, monthlyTokens] = await Promise.all([
      this.ctx.storage.get<number>(dailyTokenKey),
      this.ctx.storage.get<number>(monthlyTokenKey),
    ]);
    await this.ctx.storage.put({
      [dailyTokenKey]: (dailyTokens ?? 0) + totalTokens,
      [monthlyTokenKey]: (monthlyTokens ?? 0) + totalTokens,
    });
  }
}
