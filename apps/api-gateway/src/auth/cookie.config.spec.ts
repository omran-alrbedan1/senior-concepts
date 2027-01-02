import {
  AUTH_COOKIE_NAME,
  buildAuthCookieOptions,
  clearAuthCookie,
  extractTokenFromRequest,
  parseCookies,
  setAuthCookie,
} from './cookie.config';

describe('Auth cookie configuration (SameSite CSRF protection)', () => {
  it('defaults to HttpOnly + SameSite=Strict in development without Secure', () => {
    expect(buildAuthCookieOptions('development')).toEqual({
      httpOnly: true,
      sameSite: 'strict',
      secure: false,
      path: '/',
      maxAge: 3600000,
    });
  });

  it('defaults Secure to true in production', () => {
    expect(buildAuthCookieOptions('production').secure).toBe(true);
  });

  it('supports lax and none modes, normalizing case', () => {
    expect(buildAuthCookieOptions('development', 'Lax').sameSite).toBe('lax');
    expect(buildAuthCookieOptions('production', 'None', true).sameSite).toBe('none');
  });

  it('refuses SameSite=None without Secure (browsers reject it anyway)', () => {
    expect(() => buildAuthCookieOptions('development', 'none', false)).toThrow(
      /SameSite=None/,
    );
  });

  it('refuses unknown SameSite values', () => {
    expect(() => buildAuthCookieOptions('development', 'sometimes')).toThrow(
      /Invalid COOKIE_SAMESITE/,
    );
  });

  it('sets and clears cookies with matching security attributes and host-only scope', () => {
    const options = buildAuthCookieOptions('production', 'strict', undefined, 600000);
    const res = { cookie: jest.fn(), clearCookie: jest.fn() };

    setAuthCookie(res, 'tok123', options);
    expect(res.cookie).toHaveBeenCalledWith(AUTH_COOKIE_NAME, 'tok123', {
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      path: '/',
      maxAge: 600000,
      priority: 'high',
    });

    clearAuthCookie(res, options);
    expect(res.clearCookie).toHaveBeenCalledWith(AUTH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      path: '/',
    });
  });
});

describe('parseCookies & extractTokenFromRequest', () => {
  it('parses cookie headers safely without throwing on bad encoding or duplicates', () => {
    const parsed = parseCookies(
      'theme=dark; access_token=first%20token; access_token=second; broken; bad=%E0%A4%A; empty=',
    );
    expect(parsed).toEqual({
      theme: 'dark',
      access_token: 'first token',
      bad: '%E0%A4%A',
      empty: '',
    });
    expect(parseCookies(undefined)).toEqual({});
  });

  it('prefers cookie token, then Bearer header, then query token', () => {
    expect(
      extractTokenFromRequest({
        headers: { cookie: 'access_token=cookie-tok', authorization: 'Bearer header-tok' },
        query: { token: 'query-tok' },
      }),
    ).toBe('cookie-tok');

    expect(
      extractTokenFromRequest({
        headers: { authorization: 'Bearer header-tok' },
        query: { token: 'query-tok' },
      }),
    ).toBe('header-tok');

    expect(
      extractTokenFromRequest({ headers: {}, query: { token: 'query-tok' } }),
    ).toBe('query-tok');

    expect(extractTokenFromRequest({ headers: {} })).toBeUndefined();
  });
});
