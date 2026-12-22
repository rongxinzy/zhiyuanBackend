import type { Locale } from './locale.ts';

export interface LoginCopy {
  title: string;
  brandAriaLabel: string;
  brandAlt: string;
  languageSwitchAriaLabel: string;
  heading: string;
  emailLabel: string;
  emailPlaceholder: string;
  securityLabel: string;
  securityAriaLabel: string;
  sendCode: string;
  continueOffline: string;
  codeHeading: string;
  sentToDefault: string;
  codeInputsAriaLabel: string;
  codeDigitAriaLabels: readonly [string, string, string, string, string, string];
  verifyAndContinue: string;
  resendInitial: string;
  privacyNotice: string;
  expiredAuthorizationRequest: string;
}

export const LOGIN_COPY: Record<Locale, LoginCopy> = {
  'zh-CN': {
    title: '登录知远',
    brandAriaLabel: '知远登录页',
    brandAlt: '知远',
    languageSwitchAriaLabel: '语言切换',
    heading: '登录知远',
    emailLabel: '邮箱',
    emailPlaceholder: 'name@example.com',
    securityLabel: '安全验证',
    securityAriaLabel: '安全验证',
    sendCode: '发送验证码',
    continueOffline: '继续离线使用',
    codeHeading: '输入验证码',
    sentToDefault: '验证码已发送至你的邮箱。',
    codeInputsAriaLabel: '6 位验证码',
    codeDigitAriaLabels: [
      '第 1 位验证码',
      '第 2 位验证码',
      '第 3 位验证码',
      '第 4 位验证码',
      '第 5 位验证码',
      '第 6 位验证码',
    ],
    verifyAndContinue: '验证并继续',
    resendInitial: '60 秒后可重新发送',
    privacyNotice: '你的邮箱仅用于账号与登录安全，不影响任何本地功能。',
    expiredAuthorizationRequest: '登录请求已过期，请从知远桌面端重新发起登录。',
  },
  en: {
    title: 'Sign in to Zhiyuan',
    brandAriaLabel: 'Zhiyuan sign-in page',
    brandAlt: 'Zhiyuan',
    languageSwitchAriaLabel: 'Language',
    heading: 'Sign in to Zhiyuan',
    emailLabel: 'Email',
    emailPlaceholder: 'name@example.com',
    securityLabel: 'Security verification',
    securityAriaLabel: 'Security verification',
    sendCode: 'Send verification code',
    continueOffline: 'Continue offline',
    codeHeading: 'Enter verification code',
    sentToDefault: 'A verification code has been sent to your email.',
    codeInputsAriaLabel: '6-digit verification code',
    codeDigitAriaLabels: [
      'Verification code digit 1',
      'Verification code digit 2',
      'Verification code digit 3',
      'Verification code digit 4',
      'Verification code digit 5',
      'Verification code digit 6',
    ],
    verifyAndContinue: 'Verify and continue',
    resendInitial: 'Resend code in 60s',
    privacyNotice: 'Your email is only used for account sign-in and security. Local features work without signing in.',
    expiredAuthorizationRequest: 'This sign-in request has expired. Please start sign-in again from the Zhiyuan desktop app.',
  },
};
