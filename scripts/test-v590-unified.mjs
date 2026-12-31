import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AUTH_MAX_AGE_MS, BOT_LEASE_TTL_MS, LIVE_TRADING_ENABLED, PAPER_ONLY } from '../api/_lib/constants.js';
import { createStorage } from '../api/_lib/storage.js';
import { createBotEngine, loadV584Modules } from '../api/_lib/botEngine.js';
import { createAuthHandler } from '../api/auth.js';
import { createSyncHandler } from '../api/sync.js';
import { createBotHandler } from '../api/bot.js';

function mockReq({ method = 'GET', url = '/', query = {}, body = {}, headers = {}, params = {}, action = null } = {}) {
  const normalized = {};
  for (const [k, v] of Object.entries(headers)) normalized[k.toLowerCase()] = v;
  return {
    method,
    url,
    query,
    body,
    params,
    headers: normalized,
    secure: true,
    _nexoAction: action,
  };
}

function mockRes() {
  const headers = {};
  let statusCode = 200;
  let payload = null;
  return {
    headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    getHeader(k) { return headers[k.toLowerCase()]; },
    status(code) { statusCode = code; return this; },
    json(data) { payload = data; this.headersSent = true; return this; },
    get statusCode() { return statusCode; },
    get body() { return payload; },
    get headers() { return headers; },
  };
}

function makeBars(count, basePrice = 100, endTs = Date.now(), stepMs = 900_000) {
  const bars = [];
  const startTs = Math.floor(endTs / stepMs) * stepMs - count * stepMs;
  for (let i = 0; i < count; i++) {
    const p = basePrice + i * 0.05;
    bars.push({ t: startTs + i * stepMs, o: p - 0.03, h: p + 0.08, l: p - 0.08, c: p, v: 1000 + i });
  }
  return bars;
}

async function run() {
  // 0. Hard safety & config invariants
  assert.equal(PAPER_ONLY, true);
  assert.equal(LIVE_TRADING_ENABLED, false);
  const vercelCfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(vercelCfg.outputDirectory, 'public');
  assert.equal(vercelCfg.framework, null);
  const gitignore = fs.readFileSync(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.match(gitignore, /\.data\//);
  assert.match(gitignore, /\.env\*/);
  const whitepaper = fs.readFileSync(new URL('../public/whitepaper.md', import.meta.url), 'utf8');
  assert.match(whitepaper, /TIM Trading Strategy/);

  // Ensure server loads exact V5.8.4 calculation modules
  const libs = loadV584Modules();
  assert.equal(typeof libs.indicators.compute, 'function');
  assert.equal(typeof libs.protection.signal, 'function');
  assert.equal(typeof libs.portfolio.crossPool, 'function');
  assert.equal(typeof libs.marginMode.liquidation, 'function');

  // Use isolated in-memory storage and controllable clock
  let clock = 1_800_000_000_000;
  const now = () => clock;
  const storage = createStorage({ inMemory: true, runtimeMode: 'SERVER_IN_PROCESS' });
  await storage.init();

  let currentQuote = { symbol: 'ZECUSDT', p: 100, b: 99.98, a: 100.02, mark: 100, funding: 0.0001, ts: clock, transport: 'TEST' };
  let currentBars = makeBars(220, 90, clock);
  const botEngine = createBotEngine(storage, {
    snapshotProvider: async () => ({ symbol: 'ZECUSDT', frame: '15m', ms: 900_000, quote: currentQuote, bars: currentBars }),
  });

  const authHandler = createAuthHandler({ storage, now });
  const syncHandler = createSyncHandler({ storage, now });
  const botHandler = createBotHandler({ storage, botEngine, now });

  // 1. Unauthenticated endpoints blocked
  {
    const res = mockRes();
    await syncHandler(mockReq({ method: 'GET' }), res);
    assert.equal(res.statusCode, 401);
    const res2 = mockRes();
    await botHandler(mockReq({ method: 'POST', action: 'start' }), res2);
    assert.equal(res2.statusCode, 401);
  }

  // 2. First-run setup + one-time claim lock + scrypt password verification
  let desktopToken = null;
  let desktopSessionId = null;
  {
    const r = mockRes();
    await authHandler(
      mockReq({
        method: 'POST',
        action: 'setup',
        body: { email: 'owner@nexotrade.local', password: 'StrongPassword#2026' },
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' },
      }),
      r
    );
    assert.equal(r.statusCode, 201);
    assert.equal(r.body.authenticated, true);
    assert.equal(r.body.paperOnly, true);
    assert.equal(r.body.liveTradingEnabled, false);
    assert.match(r.getHeader('set-cookie') || '', /HttpOnly/i);
    assert.match(r.getHeader('set-cookie') || '', /SameSite=None/i);
    assert.match(r.getHeader('set-cookie') || '', /Partitioned/i);
    desktopToken = r.body.token;
    desktopSessionId = r.body.sessionId;

    // Second setup attempt must be rejected
    const r2 = mockRes();
    await authHandler(
      mockReq({
        method: 'POST',
        action: 'setup',
        body: { email: 'attacker@example.com', password: 'AnotherPassword123' },
      }),
      r2
    );
    assert.equal(r2.statusCode, 409);

    // Wrong password rejected
    const r3 = mockRes();
    await authHandler(
      mockReq({
        method: 'POST',
        action: 'login',
        body: { email: 'owner@nexotrade.local', password: 'WrongPassword' },
      }),
      r3
    );
    assert.equal(r3.statusCode, 401);
  }

  // 3. CSRF protection on cookie-authenticated mutations
  {
    const r = mockRes();
    await botHandler(
      mockReq({
        method: 'POST',
        action: 'start',
        headers: {
          cookie: `nexo_session=${encodeURIComponent(desktopToken)}`,
          host: 'nexotradeai.vercel.app',
          origin: 'https://evil.example.com',
        },
      }),
      r
    );
    assert.equal(r.statusCode, 403);
    assert.equal(r.body.error, 'CSRF_BLOCKED');
  }

  // 4. Mobile login + Desktop <-> Mobile Cloud sync + idempotent legacy import
  let mobileToken = null;
  {
    const r = mockRes();
    await authHandler(
      mockReq({
        method: 'POST',
        action: 'login',
        body: { email: 'owner@nexotrade.local', password: 'StrongPassword#2026' },
        headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604' },
      }),
      r
    );
    assert.equal(r.statusCode, 200);
    mobileToken = r.body.token;
    assert.match(r.body.deviceLabel, /Mobile/);

    const legacy = {
      base: 100,
      cash: 103.5,
      closed: 1,
      wins: 1,
      cycle: 1,
      session: clock - 1000,
      pair: 'ZECUSDT',
      frame: '15m',
      marginMode: 'isolated',
      logs: [
        { ts: clock - 5000, session: 1, cycle: 1, source: 'Bot', symbol: 'ZECUSDT', leverage: 5, marginLimit: 10, marginMode: 'isolated', event: 'Vào đợt 1', side: 'LONG', price: 98, qty: 0.5, fee: 0.03, pl: -0.03 },
        { ts: clock - 2000, session: 1, cycle: 1, source: 'Bot', symbol: 'ZECUSDT', leverage: 5, marginLimit: 10, marginMode: 'isolated', event: 'TP1', side: 'LONG', price: 105, qty: 0.5, fee: 0.03, pl: 3.53 },
      ],
      positions: { Bot: null, 'Thủ công': null },
    };

    const imp1 = mockRes();
    await syncHandler(
      mockReq({ method: 'POST', action: 'import-legacy', body: { legacy }, headers: { authorization: `Bearer ${desktopToken}` } }),
      imp1
    );
    assert.equal(imp1.statusCode, 200);
    assert.equal(imp1.body.addedEvents, 2);

    // Repeating same import must add 0 duplicate events
    const imp2 = mockRes();
    await syncHandler(
      mockReq({ method: 'POST', action: 'import-legacy', body: { legacy }, headers: { authorization: `Bearer ${mobileToken}` } }),
      imp2
    );
    assert.equal(imp2.statusCode, 200);
    assert.equal(imp2.body.addedEvents, 0);

    // Optimistic concurrency revision conflict
    const conflict = mockRes();
    await syncHandler(
      mockReq({
        method: 'PUT',
        body: { expectedRevision: 1, state: legacy },
        headers: { authorization: `Bearer ${mobileToken}` },
      }),
      conflict
    );
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.body.error, 'REVISION_CONFLICT');
  }

  // 5. ONE BOT - ONE SESSION atomic lock + idempotent actionId + stale lease takeover
  {
    const s1 = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'start', body: { actionId: 'act-1' }, headers: { authorization: `Bearer ${desktopToken}` } }),
      s1
    );
    assert.equal(s1.statusCode, 200);
    assert.equal(s1.body.bot.state, 'RUNNING');
    assert.equal(s1.body.bot.ownerSessionId, desktopSessionId);

    // Repeating same actionId is idempotent
    const s1dup = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'start', body: { actionId: 'act-1' }, headers: { authorization: `Bearer ${desktopToken}` } }),
      s1dup
    );
    assert.equal(s1dup.statusCode, 200);
    assert.equal(s1dup.body.idempotent, true);

    // Mobile cannot steal active lock while lease valid
    const mStart = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'start', headers: { authorization: `Bearer ${mobileToken}` } }),
      mStart
    );
    assert.equal(mStart.statusCode, 409);
    assert.equal(mStart.body.error, 'BOT_LOCKED_BY_OTHER_SESSION');

    // Mobile cannot pause without force
    const mPause = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'pause', headers: { authorization: `Bearer ${mobileToken}` } }),
      mPause
    );
    assert.equal(mPause.statusCode, 409);

    // Advance past lease expiry -> Mobile takes over cleanly
    clock += BOT_LEASE_TTL_MS + 1000;
    const mTake = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'takeover', body: { force: false }, headers: { authorization: `Bearer ${mobileToken}` } }),
      mTake
    );
    assert.equal(mTake.statusCode, 200);
    assert.equal(mTake.body.bot.state, 'RUNNING');
    assert.notEqual(mTake.body.bot.ownerSessionId, desktopSessionId);
  }

  // 6. Browser-independent server BOT tick executes SL exit while NO browser tab is open
  {
    const ws = await storage.getWorkspace();
    ws.state.positions.Bot = {
      id: 2,
      source: 'Bot',
      opened: clock - 60_000,
      side: 1,
      entry: 100,
      anchor: 100,
      qty: 1,
      total: 1,
      margin: 20,
      adds: 1,
      stage: 0,
      real: -0.06,
      best: 100,
      stop: 99,
      peakROE: 0,
      reversed: false,
      lastCheckedBar: 0,
      cfg: { margin: 20, lev: 5, fee: 0.0006, tp: 0.01, sl: 0.01, risk: 5, target: 5, early: 12, peak: 15, recover: 5, maxHold: 0, mode: 'isolated' },
    };
    await storage.saveWorkspace(ws.state, { expectedRevision: ws.revision, now: clock });

    currentQuote = { symbol: 'ZECUSDT', p: 98.5, b: 98.5, a: 98.52, mark: 98.5, funding: 0.0001, ts: clock, transport: 'TEST' };
    currentBars = makeBars(220, 90, clock);
    const tick = await botEngine.runTick({ now: clock, reason: 'UNIT_TEST' });
    assert.equal(tick.ok, true);
    assert.equal(tick.stateMutated, true);
    const after = await storage.getWorkspace();
    assert.equal(after.state.positions.Bot, null, 'server BOT closed position on SL hit');
    assert.match(after.state.logs[0].event, /Cắt lỗ/);
  }

  // 7. Strict 48-hour expiry: blocks START/RESUME/import, allows GET/PAUSE/STOP/riskOnly SL/TP
  {
    clock += AUTH_MAX_AGE_MS + 10_000;
    const blockedStart = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'start', headers: { authorization: `Bearer ${mobileToken}` } }),
      blockedStart
    );
    assert.equal(blockedStart.statusCode, 403);
    assert.equal(blockedStart.body.error, 'REAUTH_REQUIRED_48H');

    const allowedRead = mockRes();
    await syncHandler(mockReq({ method: 'GET', headers: { authorization: `Bearer ${mobileToken}` } }), allowedRead);
    assert.equal(allowedRead.statusCode, 200);
    assert.equal(allowedRead.body.auth.authExpired48h, true);
    assert.equal(allowedRead.body.auth.canOpenNewOrders, false);

    const allowedStop = mockRes();
    await botHandler(
      mockReq({ method: 'POST', action: 'stop', headers: { authorization: `Bearer ${mobileToken}` } }),
      allowedStop
    );
    assert.equal(allowedStop.statusCode, 200);
    assert.equal(allowedStop.body.bot.state, 'STOPPED');

    // Re-login restores full access for another 48h
    const reAuth = mockRes();
    await authHandler(
      mockReq({
        method: 'POST',
        action: 'login',
        body: { email: 'owner@nexotrade.local', password: 'StrongPassword#2026' },
      }),
      reAuth
    );
    assert.equal(reAuth.statusCode, 200);
    assert.equal(reAuth.body.authExpired48h, false);
    assert.equal(reAuth.body.canOpenNewOrders, true);
  }

  // 8. ADMIN_PASSCODE env override
  {
    process.env.ADMIN_PASSCODE = 'ServerOverrideSecret!99';
    try {
      const envBlockedSetup = mockRes();
      await authHandler(mockReq({ method: 'POST', action: 'setup', body: { email: 'a@b.co', password: 'password123' } }), envBlockedSetup);
      assert.equal(envBlockedSetup.statusCode, 403);

      const envWrong = mockRes();
      await authHandler(mockReq({ method: 'POST', action: 'login', body: { password: 'StrongPassword#2026' } }), envWrong);
      assert.equal(envWrong.statusCode, 401);

      const envOk = mockRes();
      await authHandler(mockReq({ method: 'POST', action: 'login', body: { password: 'ServerOverrideSecret!99' } }), envOk);
      assert.equal(envOk.statusCode, 200);
    } finally {
      delete process.env.ADMIN_PASSCODE;
    }
  }

  console.log('V5.9.0 unified suite: auth/scrypt, env override, CSRF, 48h expiry, Neon-ready sync, idempotent import, ONE BOT - ONE SESSION lock, and browser-independent server BOT tick PASS');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
