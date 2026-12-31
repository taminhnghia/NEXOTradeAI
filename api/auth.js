import {
  authenticateRequest,
  buildAuthStatusPayload,
  clearSessionCookie,
  createSessionToken,
  getEnvPasscode,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  parseDeviceLabel,
  setSessionCookie,
  verifyCookieCsrf,
  verifyEnvPasscode,
  verifyPassword,
} from './_lib/auth.js';
import { getAction, readJsonBody, sendJson } from './_lib/http.js';
import { getRuntime } from './_lib/runtime.js';

export function createAuthHandler(deps = {}) {
  return async function handler(req, res) {
    const { storage } = deps.storage ? deps : getRuntime();
    await storage.init();
    const action = req._nexoAction || getAction(req, req.method === 'DELETE' ? 'revoke' : 'status');
    const body = await readJsonBody(req);
    const now = deps.now ? deps.now() : Date.now();
    const storageInfo = storage.getInfo();

    // GET /api/auth?action=status|sessions
    if (req.method === 'GET') {
      const authConfig = await storage.getAuthConfig();
      const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
      const payload = buildAuthStatusPayload({
        authConfig,
        session: authCheck.ok ? authCheck.session : null,
        storageInfo,
        runtimeMode: storageInfo.runtimeMode,
        now,
      });
      if (authCheck.ok) {
        payload.sessions = await storage.listSessions(true);
      } else {
        payload.sessions = [];
      }
      return sendJson(res, 200, payload);
    }

    // POST /api/auth?action=setup
    if (req.method === 'POST' && action === 'setup') {
      if (getEnvPasscode()) {
        return sendJson(res, 403, {
          error: 'SETUP_LOCKED_BY_ENV',
          message: 'Biến môi trường ADMIN_PASSCODE đang được cấu hình. Hãy đăng nhập trực tiếp bằng passcode máy chủ.',
        });
      }
      const existing = await storage.getAuthConfig();
      if (existing) {
        return sendJson(res, 409, {
          error: 'ALREADY_CLAIMED',
          message: 'Tài khoản quản trị đã được thiết lập trước đó. Vui lòng đăng nhập.',
        });
      }
      const email = normalizeEmail(body.email);
      const password = String(body.password || '');
      if (!isValidEmail(email)) {
        return sendJson(res, 400, { error: 'INVALID_EMAIL', message: 'Email không hợp lệ.' });
      }
      if (password.length < 8 || password.length > 128) {
        return sendJson(res, 400, { error: 'INVALID_PASSWORD', message: 'Mật khẩu cần tối thiểu 8 ký tự.' });
      }
      const { hash, salt } = hashPassword(password);
      const claimed = await storage.claimAuthConfig({ email, passwordHash: hash, salt, claimedAt: now });
      if (!claimed.ok) {
        return sendJson(res, 409, { error: 'ALREADY_CLAIMED', message: 'Tài khoản đã được thiết lập trên thiết bị khác.' });
      }
      const { token, tokenHash, sessionId } = createSessionToken();
      const deviceLabel = parseDeviceLabel(req);
      const session = await storage.createSession({ tokenHash, sessionId, email, deviceLabel, now });
      setSessionCookie(res, req, token);
      await storage.appendLog('AUTH', 'Thiết lập tài khoản bảo mật V5.9.0', `${email} · ${deviceLabel}`, 'good', now);
      return sendJson(res, 201, {
        ok: true,
        token,
        ...buildAuthStatusPayload({
          authConfig: claimed.config,
          session,
          storageInfo,
          runtimeMode: storageInfo.runtimeMode,
          now,
        }),
        sessions: await storage.listSessions(true),
      });
    }

    // POST /api/auth?action=login
    if (req.method === 'POST' && action === 'login') {
      const email = normalizeEmail(body.email || 'owner@local');
      const password = String(body.password || '');
      if (!password) {
        return sendJson(res, 400, { error: 'MISSING_PASSWORD', message: 'Vui lòng nhập mật khẩu hoặc passcode.' });
      }

      const authConfig = await storage.getAuthConfig();
      const hasEnv = !!getEnvPasscode();
      if (!hasEnv && !authConfig) {
        return sendJson(res, 409, {
          error: 'SETUP_REQUIRED',
          message: 'Chưa có mật khẩu quản trị. Hãy hoàn tất thiết lập lần đầu.',
        });
      }

      // ADMIN_PASSCODE env var always overrides any claimed fallback hash.
      let verified = false;
      let resolvedEmail = email;
      if (hasEnv) {
        verified = verifyEnvPasscode(password);
        resolvedEmail = isValidEmail(email) ? email : authConfig?.email || 'admin@nexotrade.local';
      } else if (authConfig) {
        const emailMatch = !body.email || email === normalizeEmail(authConfig.email);
        verified = emailMatch && verifyPassword(password, authConfig.passwordHash, authConfig.salt);
        resolvedEmail = authConfig.email;
      }

      if (!verified) {
        return sendJson(res, 401, { error: 'INVALID_CREDENTIALS', message: 'Email hoặc mật khẩu không chính xác.' });
      }

      const { token, tokenHash, sessionId } = createSessionToken();
      const deviceLabel = parseDeviceLabel(req);
      const session = await storage.createSession({ tokenHash, sessionId, email: resolvedEmail, deviceLabel, now });
      setSessionCookie(res, req, token);
      await storage.appendLog('AUTH', 'Đăng nhập xác thực 48h mới', `${resolvedEmail} · ${deviceLabel}`, 'good', now);
      return sendJson(res, 200, {
        ok: true,
        token,
        ...buildAuthStatusPayload({
          authConfig,
          session,
          storageInfo,
          runtimeMode: storageInfo.runtimeMode,
          now,
        }),
        sessions: await storage.listSessions(true),
      });
    }

    // POST /api/auth?action=logout
    if (req.method === 'POST' && action === 'logout') {
      const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
      if (authCheck.ok) {
        await storage.revokeSessionByTokenHash(authCheck.tokenHash, now);
        await storage.appendLog('AUTH', 'Đăng xuất phiên', authCheck.session.deviceLabel, 'info', now);
      } else if (authCheck.via === 'cookie' && !verifyCookieCsrf(req)) {
        return sendJson(res, 403, { error: 'CSRF_BLOCKED', message: 'Yêu cầu không hợp lệ.' });
      }
      clearSessionCookie(res, req);
      return sendJson(res, 200, { ok: true, authenticated: false });
    }

    // DELETE /api/auth?sessionId=... OR POST /api/auth?action=revoke
    if ((req.method === 'DELETE' || (req.method === 'POST' && action === 'revoke'))) {
      const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
      if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);
      const targetId = String(req.params?.sessionId || req.query?.sessionId || body.sessionId || '').trim();
      if (!targetId) {
        return sendJson(res, 400, { error: 'MISSING_SESSION_ID', message: 'Thiếu mã phiên cần thu hồi.' });
      }
      const revoked = await storage.revokeSessionById(targetId, now);
      if (!revoked) {
        return sendJson(res, 404, { error: 'SESSION_NOT_FOUND', message: 'Không tìm thấy phiên đang hoạt động.' });
      }
      await storage.appendLog('AUTH', 'Thu hồi phiên thiết bị', targetId.slice(0, 8), 'info', now);
      // If the revoked session held the BOT lock, stop/release the lock safely.
      const bot = await storage.getBotLock();
      if (bot.ownerSessionId === targetId && bot.state === 'RUNNING') {
        await storage.applyBotAction({
          action: 'PAUSE',
          sessionId: authCheck.session.sessionId,
          deviceLabel: authCheck.session.deviceLabel,
          force: true,
          now,
        });
      }
      return sendJson(res, 200, { ok: true, revokedSessionId: targetId, sessions: await storage.listSessions(true) });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Phương thức không được hỗ trợ.' });
  };
}

export default createAuthHandler();
