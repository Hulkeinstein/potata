import { describe, expect, it } from 'vitest';
import { getCommerceMessages, removeCartLabel } from './commerce-messages';
import { getShellMessages } from './shell-messages';
describe('commerce and fallback message contracts', () => {
  it('has complete nonempty English and Korean commerce keys', () => {
    const english = getCommerceMessages('en');
    const korean = getCommerceMessages('ko');
    expect(Object.keys(english).sort()).toEqual(Object.keys(korean).sort());
    for (const value of [...Object.values(english), ...Object.values(korean)]) expect(value.trim()).not.toBe('');
  });
  it('preserves product names in localized remove labels', () => {
    expect(removeCartLabel('ko', 'Original Product')).toBe('Original Product 삭제');
    expect(removeCartLabel('en', 'Original Product')).toBe('Remove Original Product');
  });
  it.each(['ko', 'en'] as const)('%s로 로그인과 두 전화번호 표기를 안내한다', locale => {
    const text = getCommerceMessages(locale);
    expect(text.phoneHint).toMatch(/0501234567.*\+971501234567/);
    expect(text.login).toBe(locale === 'ko' ? '로그인' : 'Log in');
    expect(text.loginHint).toMatch(locale === 'ko' ? /로그인.*배송/ : /log in.*delivery/i);
  });
  it('has complete nonempty fallback keys', () => {
    expect(Object.keys(getShellMessages('en')).sort()).toEqual(Object.keys(getShellMessages('ko')).sort());
    for (const value of Object.values(getShellMessages('ko'))) expect(value.trim()).not.toBe('');
  });
});
