import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LOGIN_JS, loginPage } from '../src/login-page.ts';

describe('bilingual login page', () => {
  it('renders Chinese HTML by default', () => {
    const html = loginPage('sitekey-123');
    assert.match(html, /<html lang="zh-CN">/u);
    assert.match(html, /data-locale="zh-CN"/u);
    assert.match(html, /<title>登录知远<\/title>/u);
    assert.match(html, />发送验证码<\/button>/u);
    assert.match(html, />60 秒后可重新发送<\/button>/u);
    assert.match(html, /aria-label="6 位验证码"/u);
    assert.match(html, /data-language="zh-cn"/u);
    assert.match(html, /href="\/login\?lang=zh" hreflang="zh-CN" aria-current="true">中文<\/a>/u);
    assert.match(html, /href="\/login\?lang=en" hreflang="en">EN<\/a>/u);
  });

  it('renders English HTML, aria labels, and language toggle preserving query params', () => {
    const requestUrl = new URL('https://account.rongxzyai.com/login?request=11111111-1111-1111-1111-111111111111&state=oauth-state&lang=en');
    const html = loginPage('sitekey-123', {
      locale: 'en',
      authorizationRequestId: '11111111-1111-1111-1111-111111111111',
      requestUrl,
    });

    assert.match(html, /<html lang="en">/u);
    assert.match(html, /data-locale="en"/u);
    assert.match(html, /<title>Sign in to Zhiyuan<\/title>/u);
    assert.match(html, /<h1 id="login-title">Sign in to Zhiyuan<\/h1>/u);
    assert.match(html, /<label for="email">Email<\/label>/u);
    assert.match(html, />Security verification<\/p>/u);
    assert.match(html, />Send verification code<\/button>/u);
    assert.match(html, />Enter verification code<\/h2>/u);
    assert.match(html, /aria-label="6-digit verification code"/u);
    assert.match(html, /aria-label="Verification code digit 1"/u);
    assert.match(html, />Verify and continue<\/button>/u);
    assert.match(html, />Resend code in 60s<\/button>/u);
    assert.match(html, /data-language="en"/u);
    assert.match(
      html,
      /href="\/login\?request=11111111-1111-1111-1111-111111111111&amp;state=oauth-state&amp;lang=zh" hreflang="zh-CN">中文<\/a>/u,
    );
    assert.match(
      html,
      /href="\/login\?request=11111111-1111-1111-1111-111111111111&amp;state=oauth-state&amp;lang=en" hreflang="en" aria-current="true">EN<\/a>/u,
    );
    assert.doesNotMatch(html, /20,000|100,000|free model|guest token/iu);
  });

  it('includes localized client-side status, error, and timer strings and sends locale in challenge body', () => {
    assert.match(LOGIN_JS, /document\.body\.dataset\.locale === 'en'/u);
    assert.match(LOGIN_JS, /turnstile_token: state\.token, locale/u);
    assert.match(LOGIN_JS, /Resend code in /u);
    assert.match(LOGIN_JS, /Resend verification code/u);
    assert.match(LOGIN_JS, /Too many requests\. Please try again later\./u);
    assert.match(LOGIN_JS, /Incorrect verification code\. Please try again\./u);
    assert.match(LOGIN_JS, /秒后可重新发送/u);
    assert.match(LOGIN_JS, /重新发送验证码/u);
  });
});
