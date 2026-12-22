import { buildLocaleHref, DEFAULT_LOCALE, type Locale } from './locale.ts';
import { LOGIN_COPY } from './login-copy.ts';

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export interface LoginPageOptions {
  initialStatus?: string;
  authorizationRequestId?: string;
  locale?: Locale;
  requestUrl?: URL;
}

export function loginPage(sitekey: string, options: LoginPageOptions = {}): string {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const initialStatus = options.initialStatus ?? '';
  const authorizationRequestId = options.authorizationRequestId ?? '';
  const requestUrl = options.requestUrl ?? new URL('https://account.rongxzyai.com/login');
  const copy = LOGIN_COPY[locale];
  const zhHref = buildLocaleHref(requestUrl, 'zh-CN');
  const enHref = buildLocaleHref(requestUrl, 'en');
  const brandHref = locale === 'en' ? '/login?lang=en' : '/login';
  const turnstileLanguage = locale === 'en' ? 'en' : 'zh-cn';

  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <title>${copy.title}</title>
    <link rel="stylesheet" href="/assets/login.css?v=3">
    <script src="/assets/login.js?v=3" defer></script>
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" defer></script>
  </head>
  <body data-locale="${locale}" data-turnstile-sitekey="${escapeHtmlAttribute(sitekey)}" data-authorization-request-id="${escapeHtmlAttribute(authorizationRequestId)}">
    <main class="shell" aria-labelledby="login-title">
      <section class="login-panel">
        <nav class="lang-switch" aria-label="${escapeHtmlAttribute(copy.languageSwitchAriaLabel)}">
          <a class="lang-link" href="${escapeHtmlAttribute(zhHref)}" hreflang="zh-CN"${locale === 'zh-CN' ? ' aria-current="true"' : ''}>中文</a>
          <span class="lang-sep" aria-hidden="true">/</span>
          <a class="lang-link" href="${escapeHtmlAttribute(enHref)}" hreflang="en"${locale === 'en' ? ' aria-current="true"' : ''}>EN</a>
        </nav>
        <a class="brand" href="${escapeHtmlAttribute(brandHref)}" aria-label="${escapeHtmlAttribute(copy.brandAriaLabel)}">
          <img class="brand-wordmark" src="/assets/zhiyuan-wordmark-light.svg" alt="${escapeHtmlAttribute(copy.brandAlt)}">
        </a>
        <header>
          <h1 id="login-title">${copy.heading}</h1>
        </header>

        <form id="email-form" novalidate>
          <label for="email">${copy.emailLabel}</label>
          <input id="email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="${escapeHtmlAttribute(copy.emailPlaceholder)}" required>
          <p class="security-label">${copy.securityLabel}</p>
          <div class="cf-turnstile turnstile" data-sitekey="${escapeHtmlAttribute(sitekey)}" data-language="${turnstileLanguage}" data-action="login-email-challenge" data-callback="onTurnstileSuccess" data-expired-callback="onTurnstileExpired" data-error-callback="onTurnstileError" aria-label="${escapeHtmlAttribute(copy.securityAriaLabel)}"></div>
          <button id="send-code" type="submit">${copy.sendCode}</button>
        </form>

        <button id="offline" class="text-button" type="button"${authorizationRequestId ? ' hidden' : ''}>${copy.continueOffline}</button>

        <section id="code-panel" class="code-panel" hidden aria-labelledby="code-title">
          <h2 id="code-title">${copy.codeHeading}</h2>
          <p id="sent-to">${copy.sentToDefault}</p>
          <form id="code-form" novalidate>
            <div class="code-inputs" aria-label="${escapeHtmlAttribute(copy.codeInputsAriaLabel)}">
              <input inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[0])}">
              <input inputmode="numeric" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[1])}">
              <input inputmode="numeric" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[2])}">
              <input inputmode="numeric" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[3])}">
              <input inputmode="numeric" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[4])}">
              <input inputmode="numeric" pattern="[0-9]*" maxlength="1" aria-label="${escapeHtmlAttribute(copy.codeDigitAriaLabels[5])}">
            </div>
            <button id="verify-code" type="submit">${copy.verifyAndContinue}</button>
          </form>
          <button id="resend-code" class="text-button resend-button" type="button" disabled>${copy.resendInitial}</button>
        </section>

        <p id="status" class="status" role="status" aria-live="polite">${escapeHtmlAttribute(initialStatus)}</p>
        <p class="privacy">${copy.privacyNotice}</p>
      </section>
    </main>
  </body>
</html>`;
}

export const LOGIN_CSS = `
:root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #172033; background: #fff; }
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; background: radial-gradient(circle at -5% 68%, #eef4ff 0 11rem, transparent 11.1rem), radial-gradient(circle at 105% 34%, #eef4ff 0 13rem, transparent 13.1rem), #fff; }
.shell { min-height: 100vh; display: grid; place-items: center; padding: 48px 24px; }
.login-panel { width: min(100%, 390px); }
.lang-switch { display: flex; align-items: center; justify-content: flex-end; gap: 6px; margin-bottom: 18px; font-size: 13px; }
.lang-link { color: #64748b; text-decoration: none; padding: 2px 4px; border-radius: 4px; transition: color .16s ease; }
.lang-link:hover { color: #172033; }
.lang-link[aria-current="true"] { color: #172033; font-weight: 650; }
.lang-sep { color: #cbd5e1; user-select: none; }
.brand { display: flex; align-items: center; justify-content: center; color: #172033; text-decoration: none; }
.brand-wordmark { display: block; width: 172px; height: auto; }
header { margin: 36px 0 30px; }
h1, header { text-align: center; }
h1, h2, p { margin: 0; }
h1 { font-size: clamp(26px, 4vw, 30px); letter-spacing: -0.055em; line-height: 1.12; }
header p { margin-top: 12px; color: #64748b; font-size: 15px; line-height: 1.65; }
label, h2 { display: block; color: #253047; font-size: 14px; font-weight: 680; }
input { width: 100%; height: 48px; margin-top: 9px; padding: 0 13px; color: #172033; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 15px; outline: none; transition: border-color .16s ease, box-shadow .16s ease; }
input::placeholder { color: #94a3b8; }
input:focus { border-color: #2457e6; box-shadow: 0 0 0 3px #dbe7ff; }
.security-label { margin-top: 19px; color: #253047; font-size: 14px; font-weight: 680; }
.turnstile { min-height: 65px; margin: 9px 0 18px; }
button { width: 100%; min-height: 48px; border: 0; border-radius: 8px; color: #fff; background: #2457e6; font: 650 15px/1 inherit; cursor: pointer; transition: background .16s ease, transform .16s ease; }
button:hover { background: #1d49c7; }
button:active { transform: translateY(1px); }
button:disabled { cursor: wait; opacity: .62; }
.text-button { margin-top: 18px; min-height: auto; color: #2457e6; background: transparent; }
.text-button:hover { color: #1d49c7; background: transparent; }
.code-panel { margin-top: 30px; }
.code-panel > p { margin-top: 8px; color: #64748b; font-size: 14px; line-height: 1.5; }
.code-inputs { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin: 20px 0; }
.code-inputs input { min-width: 0; height: 50px; margin: 0; padding: 0; text-align: center; font-size: 22px; font-variant-numeric: tabular-nums; }
.resend-button { margin-top: 18px; }
.resend-button:disabled { cursor: default; color: #94a3b8; opacity: 1; }
.status { min-height: 22px; margin-top: 18px; color: #64748b; font-size: 14px; line-height: 1.5; text-align: center; }
.status[data-state="error"] { color: #b42318; }
.status[data-state="success"] { color: #087443; }
.privacy { margin-top: 32px; color: #64748b; font-size: 12px; line-height: 1.65; text-align: center; }
@media (max-width: 520px) { body { background: #fff; } .shell { align-items: start; padding: 36px 24px 48px; } header { margin-top: 38px; } .login-panel { width: 100%; } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; } }
`;

export const LOGIN_JS = `
(() => {
  const MESSAGES = {
    'zh-CN': {
      resendWait: (n) => n + ' 秒后可重新发送',
      resendReady: '重新发送验证码',
      turnstileExpired: '安全验证已过期，请重新完成验证。',
      turnstileError: '安全验证暂不可用，请稍后重试。',
      turnstileRequired: '请先完成安全验证。',
      sending: '正在发送…',
      sendCode: '发送验证码',
      sentTo: (addr) => '验证码已发送至 ' + addr + '。',
      sentStatus: '验证码已发送，请在 10 分钟内完成验证。',
      sendErrors: {
        rate_limited: '发送过于频繁，请稍后再试。',
        turnstile_failed: '安全验证失败，请重新完成验证。',
        email_delivery_unavailable: '邮件服务暂不可用，请稍后重试。',
        login_request_expired: '登录请求已过期，请回到知远桌面端重新发起登录。',
      },
      sendFallback: '验证码发送失败，请稍后重试。',
      resendPrompt: '请完成安全验证后重新发送验证码。',
      codeRequired: '请输入 6 位验证码。',
      verifying: '正在验证…',
      verifyCode: '验证并继续',
      verifiedRedirect: '邮箱验证成功，正在返回知远桌面端…',
      verifiedStandalone: '邮箱验证成功。此版本不会改变任何本地功能。',
      verifyErrors: {
        code_expired: '验证码已过期，请重新发送。',
        code_locked: '尝试次数过多，请重新发送验证码。',
        invalid_code: '验证码不正确，请重新输入。',
      },
      verifyFallback: '验证失败，请稍后重试。',
      offlineStatus: '你可以关闭此页面并继续离线使用。',
    },
    en: {
      resendWait: (n) => 'Resend code in ' + n + 's',
      resendReady: 'Resend verification code',
      turnstileExpired: 'Security verification expired. Please complete it again.',
      turnstileError: 'Security verification is temporarily unavailable. Please try again later.',
      turnstileRequired: 'Please complete the security verification first.',
      sending: 'Sending…',
      sendCode: 'Send verification code',
      sentTo: (addr) => 'Verification code sent to ' + addr + '.',
      sentStatus: 'Verification code sent. Please complete verification within 10 minutes.',
      sendErrors: {
        rate_limited: 'Too many requests. Please try again later.',
        turnstile_failed: 'Security verification failed. Please complete it again.',
        email_delivery_unavailable: 'Email delivery is temporarily unavailable. Please try again later.',
        login_request_expired: 'This sign-in request has expired. Please restart sign-in from the Zhiyuan desktop app.',
      },
      sendFallback: 'Failed to send verification code. Please try again later.',
      resendPrompt: 'Complete the security verification to resend the code.',
      codeRequired: 'Please enter the 6-digit verification code.',
      verifying: 'Verifying…',
      verifyCode: 'Verify and continue',
      verifiedRedirect: 'Email verified. Returning to Zhiyuan desktop app…',
      verifiedStandalone: 'Email verified. Local features remain unchanged.',
      verifyErrors: {
        code_expired: 'Verification code expired. Please request a new one.',
        code_locked: 'Too many attempts. Please request a new verification code.',
        invalid_code: 'Incorrect verification code. Please try again.',
      },
      verifyFallback: 'Verification failed. Please try again later.',
      offlineStatus: 'You can close this page and continue using the app offline.',
    },
  };

  const locale = document.body.dataset.locale === 'en' ? 'en' : 'zh-CN';
  const copy = MESSAGES[locale];
  const state = { challengeId: '', token: '', resendTimer: null };
  const emailForm = document.querySelector('#email-form');
  const codeForm = document.querySelector('#code-form');
  const email = document.querySelector('#email');
  const securityLabel = document.querySelector('.security-label');
  const turnstileContainer = document.querySelector('.turnstile');
  const sendButton = document.querySelector('#send-code');
  const verifyButton = document.querySelector('#verify-code');
  const resendButton = document.querySelector('#resend-code');
  const codePanel = document.querySelector('#code-panel');
  const sentTo = document.querySelector('#sent-to');
  const status = document.querySelector('#status');
  const codeInputs = Array.from(document.querySelectorAll('.code-inputs input'));
  const authorizationRequestId = document.body.dataset.authorizationRequestId || '';

  const setStatus = (message, type = '') => { status.textContent = message; status.dataset.state = type; };
  const setBusy = (button, busy, label) => { button.disabled = busy; if (label) button.textContent = label; };
  const codeValue = () => codeInputs.map((input) => input.value).join('');
  const resetHumanCheck = () => { state.token = ''; if (window.turnstile && window.turnstile.reset) window.turnstile.reset(); };
  const startResendCountdown = (seconds) => {
    if (state.resendTimer) window.clearInterval(state.resendTimer);
    let remaining = Math.max(0, Math.ceil(Number(seconds) || 0));
    const update = () => {
      resendButton.disabled = remaining > 0;
      resendButton.textContent = remaining > 0 ? copy.resendWait(remaining) : copy.resendReady;
    };
    update();
    if (remaining > 0) state.resendTimer = window.setInterval(() => { remaining -= 1; update(); if (remaining <= 0) { window.clearInterval(state.resendTimer); state.resendTimer = null; } }, 1000);
  };

  window.onTurnstileSuccess = (token) => { state.token = token; setStatus(''); };
  window.onTurnstileExpired = () => { state.token = ''; setStatus(copy.turnstileExpired, 'error'); };
  window.onTurnstileError = () => { state.token = ''; setStatus(copy.turnstileError, 'error'); };

  emailForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!email.validity.valid) { email.reportValidity(); return; }
    if (!state.token) { setStatus(copy.turnstileRequired, 'error'); return; }
    setBusy(sendButton, true, copy.sending);
    setStatus('');
    try {
      const body = { email: email.value, turnstile_token: state.token, locale };
      if (authorizationRequestId) body.authorization_request_id = authorizationRequestId;
      const response = await fetch('/v1/auth/email/challenges', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'send_failed');
      state.challengeId = payload.challenge_id;
      emailForm.hidden = true;
      codePanel.hidden = false;
      sentTo.textContent = copy.sentTo(email.value.trim().toLowerCase());
      setStatus(copy.sentStatus, 'success');
      codeInputs[0].focus();
      startResendCountdown(payload.resend_after_seconds ?? 60);
    } catch (error) {
      setStatus(copy.sendErrors[error.message] || copy.sendFallback, 'error');
      resetHumanCheck();
    } finally { setBusy(sendButton, false, copy.sendCode); }
  });

  resendButton.addEventListener('click', () => {
    if (resendButton.disabled) return;
    codePanel.hidden = true;
    emailForm.hidden = false;
    securityLabel.hidden = false;
    turnstileContainer.hidden = false;
    resetHumanCheck();
    setStatus(copy.resendPrompt);
    email.focus();
  });

  codeInputs.forEach((input, index) => {
    input.addEventListener('input', () => { input.value = input.value.replace(/\\D/g, '').slice(-1); if (input.value && codeInputs[index + 1]) codeInputs[index + 1].focus(); });
    input.addEventListener('keydown', (event) => { if (event.key === 'Backspace' && !input.value && codeInputs[index - 1]) codeInputs[index - 1].focus(); });
    input.addEventListener('paste', (event) => { const digits = (event.clipboardData?.getData('text') || '').replace(/\\D/g, '').slice(0, 6); if (!digits) return; event.preventDefault(); digits.split('').forEach((digit, digitIndex) => { if (codeInputs[digitIndex]) codeInputs[digitIndex].value = digit; }); codeInputs[Math.min(digits.length, 6) - 1].focus(); });
  });

  codeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = codeValue();
    if (!state.challengeId || code.length !== 6) { setStatus(copy.codeRequired, 'error'); return; }
    setBusy(verifyButton, true, copy.verifying);
    try {
      const response = await fetch('/v1/auth/email/challenges/' + encodeURIComponent(state.challengeId) + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'verification_failed');
      codePanel.hidden = true;
      emailForm.hidden = true;
      document.querySelector('#offline').hidden = true;
      setStatus(copy.verifiedRedirect, 'success');
      if (payload.redirect_to) window.location.assign(payload.redirect_to);
      else setStatus(copy.verifiedStandalone, 'success');
    } catch (error) {
      setStatus(copy.verifyErrors[error.message] || copy.verifyFallback, 'error');
    } finally { setBusy(verifyButton, false, copy.verifyCode); }
  });

  document.querySelector('#offline').addEventListener('click', () => { setStatus(copy.offlineStatus); });
})();
`;
