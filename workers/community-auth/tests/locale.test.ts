import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildLocaleHref, normalizeLocale, parseAcceptLanguage, resolveLocale } from '../src/locale.ts';

describe('locale negotiation', () => {
  it('normalizes English and Chinese locale prefixes cleanly', () => {
    assert.equal(normalizeLocale('en'), 'en');
    assert.equal(normalizeLocale('en-US'), 'en');
    assert.equal(normalizeLocale('EN_gb'), 'en');
    assert.equal(normalizeLocale('  en-AU  '), 'en');
    assert.equal(normalizeLocale('zh'), 'zh-CN');
    assert.equal(normalizeLocale('zh-CN'), 'zh-CN');
    assert.equal(normalizeLocale('zh_Hans'), 'zh-CN');
    assert.equal(normalizeLocale('zh-TW'), 'zh-CN');
    assert.equal(normalizeLocale('fr-FR'), null);
    assert.equal(normalizeLocale(''), null);
    assert.equal(normalizeLocale(null), null);
    assert.equal(normalizeLocale(123), null);
  });

  it('parses Accept-Language headers using quality weights and preference order', () => {
    assert.equal(parseAcceptLanguage('en-US,en;q=0.9'), 'en');
    assert.equal(parseAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8'), 'zh-CN');
    assert.equal(parseAcceptLanguage('fr-FR,en;q=0.8'), 'en');
    assert.equal(parseAcceptLanguage('zh-CN;q=0.5, en;q=0.9'), 'en');
    assert.equal(parseAcceptLanguage('en;q=0, zh-CN;q=0.5'), 'zh-CN');
    assert.equal(parseAcceptLanguage('fr-FR,de-DE;q=0.8'), null);
    assert.equal(parseAcceptLanguage(null), null);
  });

  it('resolves locale with precedence: body > query > Accept-Language > zh-CN default', () => {
    assert.equal(
      resolveLocale({
        bodyLocale: 'en-US',
        queryLang: 'zh-CN',
        acceptLanguage: 'zh-CN',
      }),
      'en',
    );
    assert.equal(
      resolveLocale({
        bodyLocale: 'zh',
        queryLang: 'en',
        acceptLanguage: 'en-US,en;q=0.9',
      }),
      'zh-CN',
    );
    assert.equal(
      resolveLocale({
        queryLang: 'en',
        acceptLanguage: 'zh-CN,zh;q=0.9',
      }),
      'en',
    );
    assert.equal(
      resolveLocale({
        queryLang: 'zh',
        acceptLanguage: 'en-US,en;q=0.9',
      }),
      'zh-CN',
    );
    assert.equal(
      resolveLocale({
        acceptLanguage: 'en-US,en;q=0.9',
      }),
      'en',
    );
    assert.equal(
      resolveLocale({
        acceptLanguage: 'zh-CN',
      }),
      'zh-CN',
    );
    assert.equal(resolveLocale({}), 'zh-CN');
    assert.equal(
      resolveLocale({
        bodyLocale: 'invalid',
        queryLang: 'es',
        acceptLanguage: 'fr-FR',
      }),
      'zh-CN',
    );
  });

  it('preserves existing query parameters when building language toggle links', () => {
    const url = new URL('https://account.rongxzyai.com/login?request=req-123&state=abc&code_challenge=xyz&lang=zh');
    assert.equal(
      buildLocaleHref(url, 'en'),
      '/login?request=req-123&state=abc&code_challenge=xyz&lang=en',
    );
    assert.equal(
      buildLocaleHref(url, 'zh-CN'),
      '/login?request=req-123&state=abc&code_challenge=xyz&lang=zh',
    );

    const rootUrl = new URL('https://account.rongxzyai.com/');
    assert.equal(buildLocaleHref(rootUrl, 'en'), '/?lang=en');
    assert.equal(buildLocaleHref(rootUrl, 'zh-CN'), '/?lang=zh');
  });
});
