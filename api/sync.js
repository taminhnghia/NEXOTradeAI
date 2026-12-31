import { authenticateRequest } from './_lib/auth.js';
import { APP_VERSION, LIVE_TRADING_ENABLED, PAPER_ONLY } from './_lib/constants.js';
import { getAction, readJsonBody, sendJson } from './_lib/http.js';
import { getRuntime } from './_lib/runtime.js';

export function createSyncHandler(deps = {}) {
  return async function handler(req, res) {
    const { storage } = deps.storage ? deps : getRuntime();
    await storage.init();
    const action = req._nexoAction || getAction(req, 'state');
    const body = await readJsonBody(req);
    const now = deps.now ? deps.now() : Date.now();

    // GET /api/sync — Read synced Desktop/Mobile workspace (allowed even after 48h for risk monitoring)
    if (req.method === 'GET') {
      const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
      if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);

      const [workspace, bot, logs, sessions] = await Promise.all([
        storage.getWorkspace(),
        storage.getBotLock(),
        storage.listLogs(40),
        storage.listSessions(true),
      ]);
      return sendJson(res, 200, {
        ok: true,
        version: APP_VERSION,
        paperOnly: PAPER_ONLY,
        liveTradingEnabled: LIVE_TRADING_ENABLED,
        storage: storage.getInfo(),
        auth: authCheck.meta,
        workspace,
        bot,
        logs,
        sessions,
        serverNow: now,
      });
    }

    // POST /api/sync?action=import-legacy — Non-destructive idempotent import of V5.8.4 localStorage journal
    if (req.method === 'POST' && action === 'import-legacy') {
      const authCheck = await authenticateRequest(req, storage, { allowExpired: false, now });
      if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);
      const legacy = body.legacy || body.state || null;
      if (!legacy || typeof legacy !== 'object') {
        return sendJson(res, 400, { error: 'INVALID_LEGACY_PAYLOAD', message: 'Thiếu dữ liệu nhật ký cục bộ cần nhập.' });
      }
      const result = await storage.importLegacyWorkspace(legacy, { now });
      if (!result.ok) {
        return sendJson(res, result.status || 409, result);
      }
      return sendJson(res, 200, {
        ok: true,
        addedEvents: result.addedEvents,
        preservedCloud: result.preservedCloud,
        workspace: result.workspace,
        serverNow: now,
      });
    }

    // PUT /api/sync — Save synced state with optimistic concurrency revision check
    if (req.method === 'PUT') {
      const isRiskOnly = body.riskOnly === true;
      const authCheck = await authenticateRequest(req, storage, { allowExpired: isRiskOnly, now });
      if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);
      if (!body.state || typeof body.state !== 'object') {
        return sendJson(res, 400, { error: 'INVALID_STATE', message: 'Thiếu dữ liệu trạng thái cần đồng bộ.' });
      }
      const expectedRevision =
        body.expectedRevision !== undefined && body.expectedRevision !== null
          ? Number(body.expectedRevision)
          : null;
      if (expectedRevision !== null && !Number.isFinite(expectedRevision)) {
        return sendJson(res, 400, { error: 'INVALID_REVISION', message: 'Revision không hợp lệ.' });
      }

      // After 48h, only allow closing or tightening SL/TP on existing positions (block opening new positions / changing strategy).
      if (authCheck.meta.authExpired48h && isRiskOnly) {
        const current = await storage.getWorkspace();
        const nextPos = body.state.positions || {};
        if (
          (nextPos.Bot && !current.state.positions.Bot) ||
          (nextPos['Thủ công'] && !current.state.positions['Thủ công'])
        ) {
          return sendJson(res, 403, {
            error: 'REAUTH_REQUIRED_48H',
            message: 'Phiên xác thực đã quá 48 giờ — không thể mở vị thế mới.',
          });
        }
      }

      const saved = await storage.saveWorkspace(body.state, { expectedRevision, now });
      if (!saved.ok) {
        return sendJson(res, saved.status || 409, saved);
      }
      return sendJson(res, 200, {
        ok: true,
        workspace: saved.workspace,
        serverNow: now,
      });
    }

    res.setHeader('Allow', 'GET, PUT, POST');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Phương thức không được hỗ trợ.' });
  };
}

export default createSyncHandler();
