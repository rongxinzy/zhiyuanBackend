import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildLoginEmail, ResendError, sendWithResend } from '../src/email.ts';

describe('Resend integration', () => {
  it('sends both text and HTML with a stable idempotency key', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fetcher: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return Response.json({ id: 'email_123' });
    };

    const message = buildLoginEmail('知远 <login@example.com>', 'user@example.com', '012345');
    const result = await sendWithResend('secret', 'login-code/challenge', message, fetcher);

    assert.deepEqual(result, { id: 'email_123' });
    assert.equal(capturedUrl, 'https://api.resend.com/emails');
    const headers = new Headers(capturedInit?.headers);
    assert.equal(headers.get('authorization'), 'Bearer secret');
    assert.equal(headers.get('idempotency-key'), 'login-code/challenge');
    assert.match(String(capturedInit?.body), /012345/u);
  });

  it('builds Chinese OTP emails by default and for zh-CN', () => {
    const defaultEmail = buildLoginEmail('知远 <login@example.com>', 'user@example.com', '654321');
    const zhEmail = buildLoginEmail('知远 <login@example.com>', 'user@example.com', '654321', 'zh-CN');

    assert.deepEqual(defaultEmail, zhEmail);
    assert.equal(zhEmail.subject, '你的知远登录验证码');
    assert.match(zhEmail.text, /你的知远登录验证码是：654321/u);
    assert.match(zhEmail.html, /你的知远登录验证码是：/u);
    assert.match(zhEmail.html, /654321/u);
  });

  it('builds English OTP emails when locale is en', () => {
    const enEmail = buildLoginEmail('知远 <login@example.com>', 'user@example.com', '987654', 'en');

    assert.equal(enEmail.from, '知远 <login@example.com>');
    assert.equal(enEmail.to, 'user@example.com');
    assert.equal(enEmail.subject, 'Your Zhiyuan verification code');
    assert.match(enEmail.text, /Your Zhiyuan verification code is: 987654/u);
    assert.match(enEmail.text, /expires in 10 minutes/u);
    assert.match(enEmail.html, /Your Zhiyuan verification code is:/u);
    assert.match(enEmail.html, /987654/u);
    assert.match(enEmail.html, /expires in 10 minutes/u);
    assert.doesNotMatch(enEmail.subject + enEmail.text + enEmail.html, /知远/u);
  });

  it('marks transport failures as potentially delivered', async () => {
    const fetcher: typeof fetch = async () => {
      throw new Error('network unavailable');
    };

    await assert.rejects(
      sendWithResend('secret', 'login-code/challenge', buildLoginEmail('a@example.com', 'b@example.com', '123456'), fetcher),
      (error: unknown) => error instanceof ResendError && error.deliveryMayHaveSucceeded,
    );
  });

  it('marks explicit Resend rejections as not delivered', async () => {
    const fetcher: typeof fetch = async () => new Response('{"message":"invalid from"}', { status: 422 });

    await assert.rejects(
      sendWithResend('secret', 'login-code/challenge', buildLoginEmail('a@example.com', 'b@example.com', '123456'), fetcher),
      (error: unknown) => error instanceof ResendError && error.status === 422 && !error.deliveryMayHaveSucceeded,
    );
  });

  it('applies a cooldown after a retryable Resend rejection', async () => {
    const fetcher: typeof fetch = async () => new Response('{"message":"busy"}', { status: 503 });

    await assert.rejects(
      sendWithResend('secret', 'login-code/challenge', buildLoginEmail('a@example.com', 'b@example.com', '123456'), fetcher),
      (error: unknown) => error instanceof ResendError && error.status === 503 && error.deliveryMayHaveSucceeded,
    );
  });
});
