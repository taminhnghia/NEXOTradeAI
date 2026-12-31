import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  AUTH_MAX_AGE_MS,
  FRAME_MS,
  LIVE_TRADING_ENABLED,
  PAPER_ONLY,
  QUOTE_FRESH_MS,
} from './constants.js';
import { fetchPublicSnapshot } from './market.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../../public');

let cachedEngineLibs = null;

// Reuse the EXACT V5.8.4 calculation modules inside Node so browser & server math are identical.
export function loadV584Modules() {
  if (cachedEngineLibs) return cachedEngineLibs;
  const ctx = vm.createContext({ Math, Number, Date, Array, Map, Set, Object, isFinite });
  ctx.window = ctx;
  ctx.globalThis = ctx;
  for (const file of ['indicators.js', 'margin-mode.js', 'portfolio.js', 'manual-protection.js', 'protection.js']) {
    const code = fs.readFileSync(path.join(publicDir, file), 'utf-8');
    vm.runInContext(code, ctx, { filename: file });
  }
  cachedEngineLibs = {
    indicators: ctx.NexoIndicators,
    marginMode: ctx.NexoMarginMode,
    portfolio: ctx.NexoPortfolio,
    manual: ctx.NexoManual,
    protection: ctx.NexoProtection,
  };
  return cachedEngineLibs;
}

export function createBotEngine(storage, options = {}) {
  const snapshotProvider = options.snapshotProvider || fetchPublicSnapshot;
  let ticking = false;

  async function runTick({ now = Date.now(), reason = 'SCHEDULED_TICK' } = {}) {
    // Hard safety guard — never execute real orders.
    if (!PAPER_ONLY || LIVE_TRADING_ENABLED) {
      throw new Error('LIVE_TRADING_DISABLED');
    }
    if (ticking) {
      return { ok: true, skipped: true, reason: 'TICK_ALREADY_IN_PROGRESS' };
    }
    ticking = true;
    try {
      const bot = await storage.getBotLock();
      const workspace = await storage.getWorkspace();
      const state = structuredClone(workspace.state);
      const hasOpenPositions = !!(state.positions.Bot || state.positions['Thủ công']);

      // When BOT is stopped and there are no open positions, skip market network calls.
      if (bot.state !== 'RUNNING' && !hasOpenPositions) {
        return { ok: true, skipped: true, reason: `BOT_${bot.state}`, bot };
      }

      // Check 48h session expiry on the BOT owner (still runs risk exits, blocks opening NEW positions).
      let ownerExpired48h = false;
      if (bot.ownerSessionId) {
        const ownerSession = await storage.getSessionById(bot.ownerSessionId);
        if (!ownerSession || ownerSession.revokedAt) {
          ownerExpired48h = true;
        } else {
          ownerExpired48h = now >= ownerSession.lastVerifiedLoginAt + AUTH_MAX_AGE_MS;
        }
      } else if (bot.state === 'RUNNING') {
        ownerExpired48h = true;
      }

      const libs = loadV584Modules();
      const P = libs.portfolio;
      const frame = state.frame || state.strategy?.frame || '15m';
      const ms = FRAME_MS[frame] || FRAME_MS['15m'];

      let snap;
      try {
        snap = await snapshotProvider(state.pair, frame, 220);
      } catch (err) {
        const msg = `Lỗi dữ liệu Bitget: ${err instanceof Error ? err.message : 'không rõ'}`;
        await storage.recordBotTick({ now, lastError: msg, renewLease: bot.state === 'RUNNING' });
        return { ok: false, error: 'MARKET_DATA_UNAVAILABLE', message: msg };
      }

      const { quote, bars } = snap;
      const quoteFresh =
        quote &&
        quote.symbol === state.pair &&
        Number.isFinite(quote.mark) &&
        quote.mark > 0 &&
        Math.abs(now - quote.ts) <= QUOTE_FRESH_MS;

      if (!quoteFresh) {
        await storage.recordBotTick({
          now,
          lastError: 'Giá thị trường quá hạn; tạm ngừng khớp lệnh ảo.',
          renewLease: bot.state === 'RUNNING',
        });
        return { ok: false, error: 'QUOTE_STALE', message: 'Giá thị trường quá hạn.' };
      }

      const active = () => [state.positions.Bot, state.positions['Thủ công']].filter(Boolean);
      const botCash = () =>
        state.base +
        state.logs
          .filter((x) => x.session === state.session && x.source === 'Bot' && Number.isFinite(x.pl))
          .reduce((sum, x) => sum + x.pl, 0);

      let stateMutated = false;
      const actionsTaken = [];

      const pushLog = (p, event, price, pl, qty, fee) => {
        state.logs.unshift({
          ts: quote.ts,
          session: state.session,
          cycle: p.id,
          source: p.source,
          symbol: state.pair,
          leverage: p.cfg.lev,
          marginLimit: p.cfg.margin,
          marginMode: libs.marginMode.normalize(p.cfg.mode),
          event,
          side: p.side === 1 ? 'LONG' : 'SHORT',
          price,
          qty,
          fee,
          pl,
        });
        if (state.logs.length > 5000) state.logs.length = 5000;
        actionsTaken.push(`${p.source}: ${event}`);
        stateMutated = true;
      };

      const closePartial = (p, q, event) => {
        if (!p || state.positions[p.source] !== p) return;
        const price = p.side === 1 ? quote.b : quote.a;
        const qty = Math.min(q, p.qty);
        if (!(qty > 0)) return;
        const fee = price * qty * p.cfg.fee;
        const pl = (price - p.entry) * qty * p.side - fee;
        state.cash += pl;
        p.real += pl;
        p.margin *= 1 - qty / p.qty;
        p.qty -= qty;
        pushLog(p, event, price, pl, qty, fee);
        if (p.qty < 1e-9) {
          state.closed += 1;
          if (p.real > 0) state.wins += 1;
          state.positions[p.source] = null;
          if (p.source === 'Bot') {
            state.botMeta.coolUntil = state.botMeta.lastBar + ms;
            state.botMeta.pending = 0;
            const bs = libs.protection.stats(state.logs, state.session, 'Bot');
            if (bs.streak >= 2) {
              state.locked = true;
              state.botMeta.signalReason = 'Bảo vệ vốn: BOT thua liên tiếp 2 vị thế; đã khóa.';
            }
          }
          if (p.source === 'Bot' && botCash() >= state.base * (1 + p.cfg.target / 100) && !state.targetHit) {
            state.targetHit = true;
          }
          if (p.source === 'Bot' && botCash() <= state.base * (1 - p.cfg.risk / 100)) {
            state.locked = true;
          }
        }
      };

      // 1. Evaluate Cross pool & Isolated liquidation checks (always runs for risk management).
      const crossPool = P.crossPool(state.cash, active(), quote.mark);
      if (crossPool.breached) {
        for (const p of active().filter((x) => x.cfg.mode === 'cross')) {
          closePartial(p, p.qty, 'Thanh lý Cross ước tính (server)');
        }
        state.locked = true;
      }
      for (const p of active().filter((x) => x.cfg.mode !== 'cross')) {
        const liq = libs.marginMode.liquidation({
          entry: p.entry,
          qty: p.qty,
          side: p.side,
          mode: p.cfg.mode,
          cash: state.cash,
          margin: p.margin,
        });
        if (liq > 0 && p.side * (quote.mark - liq) <= 0) {
          closePartial(p, p.qty, 'Thanh lý Isolated ước tính (server)');
          state.locked = true;
        }
      }

      // 2. Evaluate signals if candles are valid & fresh.
      const validHistory =
        Array.isArray(bars) &&
        bars.length >= 80 &&
        now - bars.at(-1).t <= 2 * ms + 15_000;

      if (validHistory) {
        const d = libs.indicators.compute(bars);
        const sig = libs.protection.signal(bars, d);
        state.botMeta.lastBar = bars.at(-1).t;
        state.botMeta.signalSide = sig.side;
        state.botMeta.signalReason = sig.reason;
        if (bot.state === 'RUNNING' && state.botMeta.lastSignal !== state.botMeta.lastBar) {
          state.botMeta.lastSignal = state.botMeta.lastBar;
          state.botMeta.pending = sig.side;
        }
      }

      state.botMeta.lastPrice = quote.p;
      state.botMeta.lastQuoteAt = quote.ts;

      // 3. Manage existing open positions (SL/TP/ROE recovery/maxHold/early exit/trailing).
      for (const p of active()) {
        const ep = p.side === 1 ? quote.b : quote.a;
        if (p.cfg.manualProtection) {
          const alarm = libs.manual.trigger(p.side, ep, p.stop, p.cfg.manualProtection.target);
          if (alarm) closePartial(p, p.qty, `${alarm} (server)`);
          continue;
        }
        const roe = ((ep - p.entry) * p.qty * p.side) / p.margin * 100;
        if (roe > p.peakROE) {
          p.peakROE = roe;
          stateMutated = true;
        }
        if (p.peakROE >= p.cfg.peak && roe < 0 && !p.reversed) {
          p.reversed = true;
          stateMutated = true;
        }
        if (p.side * (ep - p.stop) <= 0) {
          closePartial(p, p.qty, 'Cắt lỗ / dừng động (server)');
        } else if (p.reversed && roe >= p.cfg.recover) {
          closePartial(p, p.qty, 'Chốt hồi phục ROE (server)');
        } else if (p.cfg.maxHold > 0 && quote.ts - p.opened >= p.cfg.maxHold * 60_000) {
          closePartial(p, p.qty, 'Hết thời hạn giữ (server)');
        } else if (validHistory && state.botMeta.lastBar > p.lastCheckedBar) {
          p.lastCheckedBar = state.botMeta.lastBar;
          stateMutated = true;
          if (roe >= p.cfg.early && state.botMeta.signalSide !== p.side) {
            closePartial(p, p.qty, 'Chốt sớm · động lượng suy yếu (server)');
          }
        }
        while (
          state.positions[p.source] === p &&
          p.stage < 3 &&
          p.side * (ep / p.entry - 1) >= p.cfg.tp * [1, 1.5, 2][p.stage]
        ) {
          const k = p.stage++;
          closePartial(p, p.total * [0.3, 0.3, 0.25][k], `TP${k + 1} (server)`);
          if (state.positions[p.source] === p) {
            p.stop = p.entry * (1 + p.side * (p.stage >= 2 ? p.cfg.tp : 0));
            p.best = ep;
            stateMutated = true;
          }
        }
        if (state.positions[p.source] === p && p.stage >= 3) {
          const best = p.side === 1 ? Math.max(p.best, ep) : Math.min(p.best, ep);
          const trail = best * (1 - p.side * p.cfg.sl);
          const nextStop = p.side === 1 ? Math.max(p.stop, trail) : Math.min(p.stop, trail);
          if (best !== p.best || nextStop !== p.stop) {
            p.best = best;
            p.stop = nextStop;
            stateMutated = true;
          }
        }
      }

      // 4. Enforce BOT session loss limit.
      if (state.positions.Bot) {
        const bp = state.positions.Bot;
        if (botCash() + P.pnl(bp, quote.mark) <= state.base * (1 - bp.cfg.risk / 100)) {
          closePartial(bp, bp.qty, 'Hạn mức lỗ phiên BOT (server)');
          state.locked = true;
        }
      }

      // 5. Open new BOT position ONLY when RUNNING, unlocked, valid history, and owner session < 48h!
      let nextBotState = null;
      let tickNote = null;
      if (state.locked && bot.state === 'RUNNING') {
        nextBotState = 'PAUSED';
        tickNote = 'BOT đã tự tạm dừng do chạm giới hạn bảo vệ vốn.';
      } else if (
        bot.state === 'RUNNING' &&
        validHistory &&
        !state.positions.Bot &&
        !state.locked &&
        state.botMeta.pending &&
        state.botMeta.lastBar >= state.botMeta.coolUntil
      ) {
        if (ownerExpired48h) {
          nextBotState = 'PAUSED';
          tickNote = 'Phiên chủ sở hữu quá 48 giờ — BOT ngừng mở lệnh mới (vẫn bảo vệ SL/TP).';
          state.botMeta.pending = 0;
          stateMutated = true;
        } else {
          const bs = libs.protection.stats(state.logs, state.session, 'Bot');
          if (bs.streak >= 2) {
            state.locked = true;
            nextBotState = 'PAUSED';
            tickNote = 'Bảo vệ vốn: hai vị thế BOT thua liên tiếp.';
            state.botMeta.pending = 0;
            stateMutated = true;
          } else {
            const strat = state.strategy;
            const effectiveCash = botCash() - P.riskReserve(active().filter((x) => x.source === 'Bot'));
            const sized = libs.protection.size({
              base: state.base,
              cash: effectiveCash,
              margin: strat.margin,
              lev: strat.lev,
              sl: strat.sl,
              fee: strat.fee,
              risk: strat.risk,
              bid: quote.b,
              ask: quote.a,
            });
            const margin = Math.min(sized.margin, P.free(state.cash, active(), quote.mark) / (1 + strat.lev * strat.fee));
            if (margin >= 1) {
              const side = state.botMeta.pending;
              const entry = side === 1 ? quote.a : quote.b;
              const notional = margin * strat.lev;
              const qty = notional / entry;
              const fee = notional * strat.fee;
              const pos = {
                id: ++state.cycle,
                source: 'Bot',
                opened: quote.ts,
                side,
                entry,
                anchor: entry,
                qty,
                total: qty,
                margin,
                adds: 1,
                stage: 0,
                real: -fee,
                best: entry,
                stop: entry * (1 - side * strat.sl),
                peakROE: 0,
                reversed: false,
                lastCheckedBar: state.botMeta.lastBar,
                cfg: {
                  ...strat,
                  margin,
                  mode: libs.marginMode.normalize(state.marginMode),
                  protected: true,
                },
              };
              if (P.riskReserve([pos]) + fee <= botCash() - state.base * (1 - strat.risk / 100) + 1e-8) {
                state.positions.Bot = pos;
                state.cash -= fee;
                state.botMeta.pending = 0;
                pushLog(pos, 'Vào đợt 1 (server)', entry, -fee, qty, fee);
              }
            } else {
              state.botMeta.pending = 0;
              tickNote = sized.reason || 'Vốn khả dụng chung không đủ.';
            }
          }
        }
      }

      if (stateMutated) {
        await storage.saveWorkspace(state, { expectedRevision: workspace.revision, now });
      }
      const updatedBot = await storage.recordBotTick({
        now,
        lastError: tickNote,
        nextState: nextBotState,
        renewLease: (nextBotState || bot.state) === 'RUNNING',
      });
      if (actionsTaken.length > 0 || tickNote) {
        await storage.appendLog(
          'BOT',
          `Nhịp server (${reason})`,
          [...actionsTaken, tickNote].filter(Boolean).join(' · '),
          tickNote ? 'bad' : 'info',
          now
        );
      }
      return {
        ok: true,
        skipped: false,
        stateMutated,
        actionsTaken,
        tickNote,
        bot: updatedBot,
        paperOnly: true,
        liveTradingEnabled: false,
      };
    } finally {
      ticking = false;
    }
  }

  return { runTick };
}
