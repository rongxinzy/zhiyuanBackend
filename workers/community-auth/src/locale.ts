export type Locale = 'zh-CN' | 'en';

export const DEFAULT_LOCALE: Locale = 'zh-CN';

export function normalizeLocale(value: unknown): Locale | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase().replaceAll('_', '-');
  if (!normalized) return null;
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN';
  return null;
}

interface LanguageCandidate {
  locale: Locale;
  quality: number;
  index: number;
}

export function parseAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const candidates: LanguageCandidate[] = [];
  const parts = header.split(',');

  for (let index = 0; index < parts.length; index += 1) {
    const raw = parts[index].trim();
    if (!raw) continue;

    const segments = raw.split(';').map((segment) => segment.trim());
    const locale = normalizeLocale(segments[0]);
    if (!locale) continue;

    let quality = 1;
    let validQuality = true;
    for (let i = 1; i < segments.length; i += 1) {
      const match = /^q\s*=\s*([0-9]+(?:\.[0-9]+)?)$/iu.exec(segments[i]);
      if (!match) continue;
      const parsed = Number(match[1]);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        validQuality = false;
        break;
      }
      quality = parsed;
    }

    if (!validQuality || quality <= 0) continue;
    candidates.push({ locale, quality, index });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.quality - a.quality || a.index - b.index);
  return candidates[0].locale;
}

export interface LocaleNegotiationInput {
  bodyLocale?: unknown;
  queryLang?: string | null;
  acceptLanguage?: string | null;
}

export function resolveLocale(input: LocaleNegotiationInput): Locale {
  return (
    normalizeLocale(input.bodyLocale) ??
    normalizeLocale(input.queryLang) ??
    parseAcceptLanguage(input.acceptLanguage) ??
    DEFAULT_LOCALE
  );
}

export function localeQueryValue(locale: Locale): 'en' | 'zh' {
  return locale === 'en' ? 'en' : 'zh';
}

export function buildLocaleHref(requestUrl: URL, targetLocale: Locale): string {
  const params = new URLSearchParams(requestUrl.searchParams);
  params.set('lang', localeQueryValue(targetLocale));
  const query = params.toString();
  return query ? `${requestUrl.pathname}?${query}` : requestUrl.pathname;
}
