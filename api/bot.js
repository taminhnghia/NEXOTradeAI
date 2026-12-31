import { authenticateRequest, verifyCronSecret } from './_lib/auth.js';
import { APP_VERSION, LIVE_TRADING_ENABLED, PAPER_ONLY } from './_lib/constants.js';
import { getAction, readJsonBody, sendJson } from './_lib/http.js';
import { getRuntime } from './_lib/runtime.js';

export function createBotHandler(deps = {}) {
  return async function handler(req, res) {
    const runtime = deps.storage && deps.botEngine ? deps : getRuntime();
    const { storage, botEngine } = runtime;
    await storage.init();
    const action = (req._nexoAction || getAction(req, 'status')).toLowerCase();
    const body = await readJsonBody(req);
    const now = deps.now ? deps.now() : Date.now();
    const storageInfo = storage.getInfo();

    // GET /api/bot — Status & lock metadata (allowed after 48h)
    if (req.method === 'GET' && action !== 'tick') {
      const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
      if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);
      const bot = await storage.getBotLock();
      return sendJson(res, 200, {
        ok: true,
        version: APP_VERSION,
        bot,
        runtimeMode: storageInfo.runtimeMode,
        paperOnly: PAPER_ONLY,
        liveTradingEnabled: LIVE_TRADING_ENABLED,
        auth: authCheck.meta,
        serverNow: now,
      });
    }

    // POST/GET /api/bot?action=tick — Browser-independent tick (CRON_SECRET Bearer OR authenticated session)
    if (action === 'tick' && (req.method === 'POST' || req.method === 'GET')) {
      const cronOk = verifyCronSecret(req);
      if (!cronOk) {
        const authCheck = await authenticateRequest(req, storage, { allowExpired: true, now });
        if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);
      }
      const tickRes = await botEngine.runTick({ now, reason: cronOk ? 'EXTERNAL_CRON' : 'MANUAL_TICK' });
      return sendJson(res, tickRes.ok ? 200 : 503, tickRes);
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Phương thức không được hỗ trợ.' });
    }

    const mapped = action.toUpperCase();
    if (!['START', 'RESUME', 'PAUSE', 'STOP', 'HEARTBEAT', 'TAKEOVER'].includes(mapped)) {
      return sendJson(res, 400, { error: 'INVALID_ACTION', message: 'Thao tác BOT không hợp lệ.' });
    }

    // Opening/starting/resuming/taking over BOT requires fresh <48h authentication!
    // Pausing, stopping, and heartbeat remain allowed after 48h for safe shutdown/risk control.
    const allowExpired = mapped === 'PAUSE' || mapped === 'STOP' || mapped === 'HEARTBEAT';
    const authCheck = await authenticateRequest(req, storage, { allowExpired, now });
    if (!authCheck.ok) return sendJson(res, authCheck.status, authCheck);

    const actionId = body.actionId ? String(body.actionId).slice(0, 100) : null;
    const force = body.force === true;

    const result = await storage.applyBotAction({
      action: mapped,
      sessionId: authCheck.session.sessionId,
      deviceLabel: authCheck.session.deviceLabel,
      actionId,
      force,
      now,
    });

    if (!result.ok) {
      return sendJson(res, result.status || 409, {
        ok: false,
        error: result.error,
        message: result.message,
        bot: result.bot,
        serverNow: now,
      });
    }

    if (!result.idempotent && mapped !== 'HEARTBEAT') {
      const labelMap = {
        START: 'Bắt đầu BOT (ONE BOT – ONE SESSION)',
        RESUME: 'Tiếp tục BOT',
        PAUSE: 'Tạm dừng BOT',
        STOP: 'Dừng BOT & giải phóng khóa',
        TAKEOVER: force ? 'Tiếp quản khóa BOT bắt buộc' : 'Tiếp quản khóa BOT đã hết hạn',
      };
      await storage.appendLog(
        'LOCK',
        labelMap[mapped] || mapped,
        `${authCheck.session.deviceLabel}${force ? ' · force' : ''}`,
        mapped === 'STOP' || mapped === 'PAUSE' ? 'info' : 'good',
        now
      );
    }

    return sendJson(res, 200, {
      ok: true,
      idempotent: !!result.idempotent,
      bot: result.bot,
      runtimeMode: storageInfo.runtimeMode,
      paperOnly: PAPER_ONLY,
      liveTradingEnabled: LIVE_TRADING_ENABLED,
      serverNow: now,
    });
  };
}

export default createBotHandler();
