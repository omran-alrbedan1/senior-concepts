export const AUTH_COOKIE_NAME = 'access_token';

export type SameSiteMode = 'strict' | 'lax' | 'none';

export interface AuthCookieOptions {
  httpOnly: boolean;
  sameSite: SameSiteMode;
  secure: boolean;
  path: string;
  maxAge: number;
}

export interface CookieResponse {
  cookie(name: string, value: string, options?: Record<string, unknown>): unknown;
  clearCookie(name: string, options?: Record<string, unknown>): unknown;
}

export interface CookieRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  protocol?: string;
  user?: unknown;
  authToken?: string;
}

export function buildAuthCookieOptions(
  nodeEnv = 'development',
  sameSiteRaw?: string,
  secureRaw?: string | boolean,
  maxAgeMs = 3600000,
): AuthCookieOptions {
  const sameSite = (sameSiteRaw ?? 'strict').toLowerCase() as SameSiteMode;
  if (sameSite !== 'strict' && sameSite !== 'lax' && sameSite !== 'none') {
    throw new Error(
      `Invalid COOKIE_SAMESITE "${sameSiteRaw}". Expected strict, lax or none.`,
    );
  }

  const secure =
    secureRaw === undefined || secureRaw === ''
      ? nodeEnv === 'production'
      : secureRaw === true || String(secureRaw).toLowerCase() === 'true';

  if (sameSite === 'none' && !secure) {
    throw new Error(
      'COOKIE_SAMESITE=none requires COOKIE_SECURE=true: browsers reject SameSite=None cookies without the Secure attribute.',
    );
  }

  return {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setAuthCookie(
  res: CookieResponse,
  token: string,
  options: AuthCookieOptions,
): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: options.httpOnly,
    sameSite: options.sameSite,
    secure: options.secure,
    path: options.path,
    maxAge: options.maxAge,
    priority: 'high',
  });
}

export function clearAuthCookie(
  res: CookieResponse,
  options: AuthCookieOptions,
): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: options.httpOnly,
    sameSite: options.sameSite,
    secure: options.secure,
    path: options.path,
  });
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key || key in cookies) {
      continue;
    }
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

export function extractTokenFromRequest(req: CookieRequest): string | undefined {
  const cookieHeader = Array.isArray(req.headers?.cookie)
    ? req.headers.cookie[0]
    : req.headers?.cookie;
  const fromCookie = parseCookies(cookieHeader)[AUTH_COOKIE_NAME];
  if (fromCookie) {
    return fromCookie;
  }

  const authHeader = Array.isArray(req.headers?.authorization)
    ? req.headers.authorization[0]
    : req.headers?.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      return bearer;
    }
  }

  const queryToken = req.query?.token;
  return typeof queryToken === 'string' && queryToken ? queryToken : undefined;
}
