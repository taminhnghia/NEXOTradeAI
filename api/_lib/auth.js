import crypto from 'node:crypto';
import {
  APP_VERSION,
  AUTH_MAX_AGE_MS,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  SESSION_COOKIE_NAME,
} from './constants.js';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), String(salt), 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, storedHash, salt) {
  if (!password || !storedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(String(password), String(salt), 64);
    const expected = Buffer.from(String(storedHash), 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function getEnvPasscode() {
  const raw = (process.env.ADMIN_PASSCODE || '').trim();
  return raw.length > 0 ? raw : null;
}

export function verifyEnvPasscode(candidate) {
  const envPass = getEnvPasscode();
  if (!envPass || !candidate) return false;
  const a = crypto.createHash('sha256').update(String(candidate)).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const sessionId = crypto.randomUUID();
  return { token, tokenHash, sessionId };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function parseDeviceLabel(req) {
  const explicit = String(req?.body?.deviceLabel || req?.headers?.['x-device-label'] || '').trim();
  if (explicit) return explicit.slice(0, 80);
  const ua = String(req?.headers?.['user-agent'] || '');
  const isMobile = /iPhone|iPad|Android|Mobile/i.test(ua);
  const os = /iPhone|iPad/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac OS X/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Thiết bị';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /CriOS|Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Web';
  return `${isMobile ? 'Mobile' : 'Desktop'} · ${os} / ${browser}`.slice(0, 80);
}

export function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractAuth(req) {
  const authHeader = String(req?.headers?.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, via: 'bearer' };
  }
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], via: 'cookie' };
  }
  return { token: null, via: null };
}

export function isHttpsRequest(req) {
  if (req?.secure) return true;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function setSessionCookie(res, req, token) {
  const maxAge = Math.floor(AUTH_MAX_AGE_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, req) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function verifyCookieCsrf(req) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  const customHeader = String(req?.headers?.[CSRF_HEADER_NAME] || '').trim();
  if (customHeader === CSRF_HEADER_VALUE) return true;
  const origin = String(req?.headers?.origin || '').trim();
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
    return !!host && parsed.host === host;
  } catch {
    return false;
  }
}

export function computeAuthMeta(session, now = Date.now()) {
  if (!session || session.revokedAt) {
    return {
      authenticated: false,
      email: null,
      sessionId: null,
      deviceLabel: null,
      lastVerifiedLoginAt: null,
      reauthDeadlineAt: null,
      authExpired48h: false,
      canOpenNewOrders: false,
    };
  }
  const lastVerifiedLoginAt = Number(session.lastVerifiedLoginAt || 0);
  const reauthDeadlineAt = lastVerifiedLoginAt + AUTH_MAX_AGE_MS;
  const authExpired48h = now >= reauthDeadlineAt;
  return {
    authenticated: true,
    email: session.email,
    sessionId: session.sessionId,
    deviceLabel: session.deviceLabel,
    lastVerifiedLoginAt,
    reauthDeadlineAt,
    remainingMs: Math.max(0, reauthDeadlineAt - now),
    authExpired48h,
    canOpenNewOrders: !authExpired48h,
  };
}

export function buildAuthStatusPayload({ authConfig, session, storageInfo, runtimeMode, now = Date.now() }) {
  const hasEnvPasscode = !!getEnvPasscode();
  const needsSetup = !hasEnvPasscode && !authConfig;
  const meta = computeAuthMeta(session, now);
  return {
    needsSetup,
    hasEnvPasscode,
    ...meta,
    appVersion: APP_VERSION,
    storageBackend: storageInfo.backend,
    storageConnected: storageInfo.connected,
    storageLabel: storageInfo.label,
    runtimeMode,
    paperOnly: true,
    liveTradingEnabled: false,
    serverNow: now,
  };
}

export function verifyCronSecret(req) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return false;
  const authHeader = String(req?.headers?.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  if (!provided) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function authenticateRequest(req, storage, { allowExpired = false, now = Date.now() } = {}) {
  const { token, via } = extractAuth(req);
  if (!token) {
    return { ok: false, status: 401, error: 'UNAUTHENTICATED', message: 'Cần đăng nhập để thực hiện thao tác này.' };
  }
  if (via === 'cookie' && !verifyCookieCsrf(req)) {
    return { ok: false, status: 403, error: 'CSRF_BLOCKED', message: 'Yêu cầu không hợp lệ (kiểm tra nguồn Origin).' };
  }
  const tokenHash = hashToken(token);
  const session = await storage.getSessionByTokenHash(tokenHash);
  if (!session || session.revokedAt) {
    return { ok: false, status: 401, error: 'SESSION_INVALID', message: 'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi.' };
  }
  const meta = computeAuthMeta(session, now);
  if (!allowExpired && meta.authExpired48h) {
    return {
      ok: false,
      status: 403,
      error: 'REAUTH_REQUIRED_48H',
      message: 'Phiên xác thực đã quá giới hạn 48 giờ. Vui lòng đăng nhập lại để mở lệnh mới hoặc chạy BOT (chỉnh SL/TP và đóng lệnh vẫn được phép).',
      auth: meta,
    };
  }
  await storage.touchSession(tokenHash, now);
  return { ok: true, session, meta, via, tokenHash };
}

export function isValidEmail(email) {
  const v = String(email || '').trim().toLowerCase();
  return v.length >= 5 && v.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}
