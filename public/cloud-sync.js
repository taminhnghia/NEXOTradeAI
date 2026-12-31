'use strict';
(() => {
  // NEXO Trade AI V5.9.0 — Non-invasive Cloud Sync, 48h Auth & ONE BOT - ONE SESSION overlay.
  // Preserves 100% of V5.8.4 UI, layout, calculations, whitepaper, and localStorage compatibility.
  // Session token is kept strictly in JS memory (never written to localStorage/sessionStorage).
  const LEGACY_KEY = 'nexo-futures-v4';
  const CSRF_HEADER = { 'X-Requested-With': 'NEXOTradeAI' };

  let bearerToken = null;
  let state = {
    open: false,
    loading: false,
    message: '',
    messageKind: 'info',
    auth: null,
    sync: null,
    bot: null,
    logs: [],
    sessions: [],
    storage: null,
    lastPulledAt: null,
  };
  let heartbeatTimer = null;
  let pollTimer = null;

  const fmtTime = (ts) =>
    Number.isFinite(Number(ts)) && Number(ts) > 0
      ? new Date(Number(ts)).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
      : '—';

  const fmtRemaining = (ms) => {
    const s = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h >= 1) return `${h}g ${m}p`;
    if (m >= 1) return `${m}p ${s % 60}s`;
    return `${s}s`;
  };

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'style') node.style.cssText = String(v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const ch of Array.isArray(children) ? children : [children]) {
      if (ch == null || ch === false) continue;
      node.append(typeof ch === 'string' ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  function makeActionId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function readLegacyLocal() {
    try {
      const raw = localStorage.getItem(LEGACY_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function applyWorkspaceToLegacyLocal(wsState) {
    if (!wsState || typeof wsState !== 'object') return false;
    try {
      const merged = {
        base: wsState.base,
        cash: wsState.cash,
        closed: wsState.closed,
        wins: wsState.wins,
        locked: !!wsState.locked,
        targetHit: !!wsState.targetHit,
        logs: Array.isArray(wsState.logs) ? wsState.logs : [],
        positions: wsState.positions || { Bot: null, 'Thủ công': null },
        cycle: wsState.cycle || 0,
        session: wsState.session || Date.now(),
        pair: wsState.pair || 'ZECUSDT',
        frame: wsState.frame || '15m',
        marginMode: wsState.marginMode === 'cross' ? 'cross' : 'isolated',
      };
      localStorage.setItem(LEGACY_KEY, JSON.stringify(merged));
      return true;
    } catch {
      return false;
    }
  }

  function collectCurrentStrategyFromDom() {
    const val = (id, fallback) => {
      const n = Number(document.getElementById(id)?.value);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      pair: document.getElementById('fPair')?.value || 'ZECUSDT',
      frame: document.getElementById('fFrame')?.value || '15m',
      marginMode: document.getElementById('fMode')?.value === 'cross' ? 'cross' : 'isolated',
      margin: val('fMargin', 10),
      lev: val('fLev', 5),
      fee: val('fFee', 0.06) / 100,
      tp: val('fTp', 0.5) / 100,
      sl: val('fSl', 0.4) / 100,
      risk: val('fRisk', 2),
      target: val('fTarget', 5),
      early: val('fEarly', 12),
      peak: val('fPeak', 15),
      recover: val('fRecover', 5),
      maxHold: val('fMaxHold', 0),
    };
  }

  async function api(url, opts = {}) {
    const headers = {
      ...CSRF_HEADER,
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(url, {
      ...opts,
      credentials: 'same-origin',
      headers,
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {}
    return { ok: res.ok, status: res.status, data };
  }

  function setMsg(message, kind = 'info') {
    state.message = message || '';
    state.messageKind = kind;
    render();
  }

  function injectStyles() {
    if (document.getElementById('nexoCloudStyles')) return;
    const style = el('style', { id: 'nexoCloudStyles' });
    style.textContent = `
#cloudSyncBtn{background:#182b39;border:1px solid #385264;color:#d5e8f2;border-radius:6px;padding:7px 10px;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
#cloudSyncBtn:hover{border-color:#6be0c6;color:#8af0cd}
#cloudSyncDot{width:8px;height:8px;border-radius:50%;background:#6e8394;display:inline-block;flex-shrink:0}
#cloudSyncDot.ok{background:#6be0c6}
#cloudSyncDot.warn{background:#e9be72}
#cloudSyncDot.bad{background:#ff909e}
#cloudSyncPanel[hidden]{display:none!important}
#cloudSyncPanel{position:fixed;right:14px;top:52px;z-index:1350;width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 68px);display:flex;flex-direction:column;background:#101d2a;border:1px solid #3e596a;border-radius:12px;box-shadow:0 14px 40px #000b;color:#dceaf3;font-size:13px;overflow:hidden}
.nexo-cs-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 13px;background:#142332;border-bottom:1px solid #2b3f4e;flex-shrink:0}
.nexo-cs-head strong{font-size:14px;color:#edf7fb}
.nexo-cs-body{padding:12px 13px;overflow-y:auto;display:flex;flex-direction:column;gap:11px}
.nexo-cs-card{background:#0d1722;border:1px solid #293c4a;border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:7px}
.nexo-cs-card h4{margin:0;font-size:12px;letter-spacing:.03em;text-transform:uppercase;color:#8eb0c3;display:flex;justify-content:space-between;align-items:center}
.nexo-cs-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.nexo-cs-kv{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:#b8cbd8}
.nexo-cs-kv b{color:#edf7fb;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.nexo-cs-btn{background:#182b39;border:1px solid #3b5668;color:#dceaf3;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;min-height:32px}
.nexo-cs-btn:hover:not(:disabled){border-color:#6be0c6;color:#8af0cd}
.nexo-cs-btn:disabled{opacity:.48;cursor:not-allowed}
.nexo-cs-btn.primary{background:#174746;border-color:#4aa997;color:#c9fff0;font-weight:600}
.nexo-cs-btn.danger{background:#3a1d26;border-color:#8a4353;color:#ffc1ca}
.nexo-cs-input{width:100%;background:#09121b;border:1px solid #334a5a;color:#edf7fb;border-radius:6px;padding:7px 9px;font-size:13px}
.nexo-cs-msg{padding:8px 10px;border-radius:6px;font-size:12px;line-height:1.4;border:1px solid #355062;background:#122434;color:#d6e9f5}
.nexo-cs-msg.good{border-color:#3a8979;background:#10302b;color:#9ef2db}
.nexo-cs-msg.bad{border-color:#8a3d4d;background:#321720;color:#ffb4c0}
.nexo-cs-badge{font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;background:#1e3342;color:#b7d1df;letter-spacing:.03em}
.nexo-cs-badge.good{background:#13443c;color:#7ef0d2}
.nexo-cs-badge.warn{background:#473818;color:#f3cb78}
.nexo-cs-badge.bad{background:#4b1f2a;color:#ffa3b0}
.nexo-cs-list{display:flex;flex-direction:column;gap:5px;max-height:140px;overflow-y:auto}
.nexo-cs-item{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;padding:5px 6px;background:#101e2b;border-radius:5px;border:1px solid #223544}
@media(max-width:650px){#cloudSyncBtn{font-size:11px;padding:5px 7px;gap:4px}#cloudSyncPanel{top:46px;right:8px;width:calc(100vw - 16px)}}
    `;
    document.head.append(style);
  }

  function updateButton() {
    const btn = document.getElementById('cloudSyncBtn');
    const dot = document.getElementById('cloudSyncDot');
    const label = document.getElementById('cloudSyncLabel');
    if (!btn || !dot || !label) return;
    dot.className = '';
    if (!state.auth) {
      label.textContent = 'Cloud V5.9';
      return;
    }
    if (!state.auth.authenticated) {
      dot.className = 'warn';
      label.textContent = state.auth.needsSetup ? 'Thiết lập Cloud' : 'Đăng nhập Cloud';
      return;
    }
    if (state.auth.authExpired48h) {
      dot.className = 'bad';
      label.textContent = 'Hết hạn 48h';
      return;
    }
    if (state.bot?.state === 'RUNNING') {
      dot.className = 'ok';
      label.textContent = 'Cloud · BOT ON';
      return;
    }
    dot.className = state.auth.storageBackend === 'neon-postgres' ? 'ok' : 'warn';
    label.textContent = state.auth.storageBackend === 'neon-postgres' ? 'Neon Sync' : 'Cloud Preview';
  }

  async function refreshStatus() {
    const r = await api('/api/auth/status');
    if (!r.ok) {
      setMsg('Không kết nối được server API V5.9.0.', 'bad');
      return;
    }
    state.auth = r.data;
    state.sessions = Array.isArray(r.data.sessions) ? r.data.sessions : [];
    state.storage = {
      backend: r.data.storageBackend,
      label: r.data.storageLabel,
      connected: r.data.storageConnected,
    };
    if (r.data.authenticated) {
      await pullSync(true);
    } else {
      state.sync = null;
      state.bot = null;
      state.logs = [];
    }
    updateButton();
    render();
  }

  async function pullSync(silent = false) {
    const r = await api('/api/sync');
    if (!r.ok) {
      if (r.status === 401) {
        bearerToken = null;
        if (state.auth) state.auth.authenticated = false;
      }
      if (!silent) setMsg(r.data?.message || 'Không tải được trạng thái Cloud.', 'bad');
      updateButton();
      render();
      return null;
    }
    state.sync = r.data.workspace;
    state.bot = r.data.bot;
    state.logs = Array.isArray(r.data.logs) ? r.data.logs : [];
    state.sessions = Array.isArray(r.data.sessions) ? r.data.sessions : [];
    state.storage = r.data.storage || state.storage;
    if (r.data.auth && state.auth) {
      state.auth = { ...state.auth, ...r.data.auth };
    }
    state.lastPulledAt = r.data.serverNow || Date.now();
    manageHeartbeat();
    if (!silent) setMsg(`Đã tải dữ liệu Cloud (rev ${state.sync.revision}).`, 'good');
    updateButton();
    render();
    return r.data;
  }

  async function importLocalToCloud() {
    const legacy = readLegacyLocal();
    if (!legacy) {
      setMsg('Không tìm thấy nhật ký cục bộ nexo-futures-v4 trên thiết bị này.', 'bad');
      return;
    }
    state.loading = true;
    render();
    const strategy = collectCurrentStrategyFromDom();
    const r = await api('/api/sync/import-legacy', {
      method: 'POST',
      body: { legacy: { ...legacy, strategy } },
    });
    state.loading = false;
    if (!r.ok) {
      setMsg(r.data?.message || 'Không thể nhập dữ liệu cục bộ lên Cloud.', 'bad');
      return;
    }
    state.sync = r.data.workspace;
    setMsg(
      `Đã đồng bộ an toàn lên Cloud (+${r.data.addedEvents} sự kiện mới, ${r.data.preservedCloud ? 'giữ nguyên dữ liệu Cloud hiện có' : 'khởi tạo từ thiết bị'}).`,
      'good'
    );
    await pullSync(true);
  }

  async function pushLocalToCloud() {
    const local = readLegacyLocal();
    if (!local) {
      setMsg('Chưa có dữ liệu nexo-futures-v4 trên trình duyệt để đẩy lên.', 'bad');
      return;
    }
    state.loading = true;
    render();
    const r = await api('/api/sync', {
      method: 'PUT',
      body: {
        expectedRevision: state.sync?.revision ?? null,
        state: { ...local, strategy: collectCurrentStrategyFromDom() },
      },
    });
    state.loading = false;
    if (!r.ok) {
      if (r.status === 409 && r.data?.workspace) {
        state.sync = r.data.workspace;
      }
      setMsg(r.data?.message || 'Không thể lưu trạng thái lên Cloud.', 'bad');
      return;
    }
    state.sync = r.data.workspace;
    setMsg(`Đã lưu lên Cloud (rev ${state.sync.revision}).`, 'good');
    await pullSync(true);
  }

  function restoreCloudToBrowser() {
    if (!state.sync?.state) return;
    const local = readLegacyLocal();
    const hasLocal = local && ((local.logs && local.logs.length > 0) || local.positions?.Bot || local.positions?.['Thủ công']);
    if (
      hasLocal &&
      !confirm('Áp dụng bản Cloud (rev ' + state.sync.revision + ') xuống trình duyệt này và tải lại giao diện? Hãy đảm bảo bạn đã nhập nhật ký cục bộ lên Cloud trước đó nếu cần.')
    ) {
      return;
    }
    if (applyWorkspaceToLegacyLocal(state.sync.state)) {
      location.reload();
    } else {
      setMsg('Không ghi được dữ liệu xuống localStorage trình duyệt.', 'bad');
    }
  }

  async function sendBotAction(action, extra = {}) {
    state.loading = true;
    render();
    const r = await api(`/api/bot/${action}`, {
      method: 'POST',
      body: { actionId: makeActionId(action), ...extra },
    });
    state.loading = false;
    if (!r.ok) {
      if (r.data?.bot) state.bot = r.data.bot;
      setMsg(r.data?.message || `Thao tác ${action.toUpperCase()} không thành công.`, 'bad');
      updateButton();
      return;
    }
    state.bot = r.data.bot;
    setMsg(`Trạng thái BOT: ${state.bot.state}${r.data.idempotent ? ' (idempotent)' : ''}.`, 'good');
    manageHeartbeat();
    await pullSync(true);
  }

  async function runServerTick() {
    state.loading = true;
    render();
    const r = await api('/api/bot/tick', { method: 'POST' });
    state.loading = false;
    if (!r.ok) {
      setMsg(r.data?.message || 'Nhịp server chưa thực thi được.', 'bad');
      await pullSync(true);
      return;
    }
    const detail = r.data.skipped
      ? `Bỏ qua nhịp (${r.data.reason}).`
      : `Đã chạy nhịp server · ${r.data.actionsTaken?.length || 0} thao tác.`;
    setMsg(detail, 'good');
    await pullSync(true);
  }

  async function revokeSession(sessionId) {
    const r = await api(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    if (!r.ok) {
      setMsg(r.data?.message || 'Không thu hồi được phiên.', 'bad');
      return;
    }
    setMsg('Đã thu hồi phiên thiết bị.', 'good');
    if (sessionId === state.auth?.sessionId) {
      bearerToken = null;
      await refreshStatus();
    } else {
      await pullSync(true);
    }
  }

  function manageHeartbeat() {
    const shouldBeat =
      state.auth?.authenticated &&
      state.bot?.state === 'RUNNING' &&
      state.bot?.ownerSessionId === state.auth?.sessionId;
    if (shouldBeat && !heartbeatTimer) {
      heartbeatTimer = setInterval(() => {
        api('/api/bot/heartbeat', { method: 'POST', body: { actionId: makeActionId('hb') } })
          .then((r) => {
            if (r.ok && r.data?.bot) {
              state.bot = r.data.bot;
              updateButton();
            }
          })
          .catch(() => {});
      }, 15_000);
    } else if (!shouldBeat && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function renderAuthSection(container) {
    const auth = state.auth;
    if (!auth) {
      container.append(el('div', { class: 'nexo-cs-card' }, [el('p', { text: 'Đang kiểm tra trạng thái server V5.9.0…' })]));
      return;
    }

    if (!auth.authenticated) {
      const emailInput = el('input', {
        class: 'nexo-cs-input',
        type: 'email',
        placeholder: 'email@example.com',
        autocomplete: 'email',
      });
      const passInput = el('input', {
        class: 'nexo-cs-input',
        type: 'password',
        placeholder: auth.needsSetup ? 'Tạo mật khẩu quản trị (≥ 8 ký tự)' : auth.hasEnvPasscode ? 'Nhập ADMIN_PASSCODE máy chủ' : 'Nhập mật khẩu',
        autocomplete: auth.needsSetup ? 'new-password' : 'current-password',
      });
      const submit = async () => {
        const endpoint = auth.needsSetup ? '/api/auth/setup' : '/api/auth/login';
        state.loading = true;
        render();
        const r = await api(endpoint, {
          method: 'POST',
          body: { email: emailInput.value.trim(), password: passInput.value },
        });
        state.loading = false;
        if (!r.ok) {
          setMsg(r.data?.message || 'Đăng nhập thất bại.', 'bad');
          return;
        }
        bearerToken = r.data.token || null;
        state.auth = r.data;
        state.sessions = Array.isArray(r.data.sessions) ? r.data.sessions : [];
        setMsg(auth.needsSetup ? 'Đã thiết lập tài khoản & mở phiên 48h.' : 'Đăng nhập thành công (hiệu lực mở lệnh 48h).', 'good');
        await pullSync(true);
      };
      passInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
      });

      container.append(
        el('div', { class: 'nexo-cs-card' }, [
          el('h4', {}, [
            el('span', { text: auth.needsSetup ? 'Thiết lập lần đầu (V5.9.0)' : 'Đăng nhập bảo mật (giới hạn 48h)' }),
            el('span', { class: 'nexo-cs-badge warn', text: 'PAPER_ONLY' }),
          ]),
          !auth.hasEnvPasscode || auth.needsSetup ? emailInput : null,
          passInput,
          el('button', {
            class: 'nexo-cs-btn primary',
            disabled: state.loading,
            text: auth.needsSetup ? 'Tạo tài khoản & khóa thiết lập' : 'Đăng nhập',
            onclick: submit,
          }),
          el('div', {
            style: 'font-size:11px;color:#93adbe;line-height:1.4',
            text: 'Token phiên không lưu trong localStorage. Giao dịch thật luôn ở trạng thái OFF.',
          }),
        ])
      );
      return;
    }

    const badgeClass = auth.authExpired48h ? 'bad' : 'good';
    const badgeText = auth.authExpired48h ? 'HẾT HẠN 48H' : `CÒN ${fmtRemaining(auth.remainingMs)}`;
    const card = el('div', { class: 'nexo-cs-card' }, [
      el('h4', {}, [
        el('span', { text: 'Xác thực & bảo mật 48h' }),
        el('span', { class: `nexo-cs-badge ${badgeClass}`, text: badgeText }),
      ]),
      el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Tài khoản' }), el('b', { text: auth.email || '—' })]),
      el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Thiết bị' }), el('b', { text: auth.deviceLabel || '—' })]),
      el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Hạn mở lệnh 48h' }), el('b', { text: fmtTime(auth.reauthDeadlineAt) })]),
      el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Lưu trữ Cloud' }), el('b', { text: state.storage?.label || auth.storageLabel || '—' })]),
      el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Giao dịch thật' }), el('b', { style: 'color:#7ef0d2', text: 'OFF (PAPER_ONLY)' })]),
      el('div', { class: 'nexo-cs-row' }, [
        el('button', {
          class: 'nexo-cs-btn',
          text: 'Làm mới',
          onclick: () => pullSync(false),
        }),
        el('button', {
          class: 'nexo-cs-btn danger',
          text: 'Đăng xuất',
          onclick: async () => {
            await api('/api/auth/logout', { method: 'POST' });
            bearerToken = null;
            manageHeartbeat();
            setMsg('Đã đăng xuất phiên hiện tại.', 'info');
            await refreshStatus();
          },
        }),
      ]),
    ]);

    if (auth.authExpired48h) {
      const rePass = el('input', { class: 'nexo-cs-input', type: 'password', placeholder: 'Nhập mật khẩu để gia hạn 48h' });
      card.append(
        el('div', {
          class: 'nexo-cs-msg bad',
          text: 'Đã quá giới hạn 48 giờ: tạm khóa mở lệnh mới và khởi động BOT. Bạn vẫn có thể chỉnh SL/TP, đóng vị thế hoặc dừng BOT.',
        }),
        rePass,
        el('button', {
          class: 'nexo-cs-btn primary',
          text: 'Xác thực lại 48h',
          onclick: async () => {
            const r = await api('/api/auth/login', {
              method: 'POST',
              body: { email: auth.email, password: rePass.value },
            });
            if (!r.ok) {
              setMsg(r.data?.message || 'Xác thực lại thất bại.', 'bad');
              return;
            }
            bearerToken = r.data.token || bearerToken;
            state.auth = r.data;
            setMsg('Đã gia hạn xác thực 48 giờ.', 'good');
            await pullSync(true);
          },
        })
      );
    }

    container.append(card);
  }

  function renderBotCard(container) {
    if (!state.auth?.authenticated || !state.bot) return;
    const b = state.bot;
    const mine = b.ownerSessionId && b.ownerSessionId === state.auth.sessionId;
    const leaseRemain = b.leaseUntil ? Math.max(0, b.leaseUntil - Date.now()) : 0;
    const badgeClass = b.state === 'RUNNING' ? 'good' : b.state === 'PAUSED' ? 'warn' : b.state === 'STALE' ? 'bad' : '';
    const expired48 = !!state.auth.authExpired48h;

    container.append(
      el('div', { class: 'nexo-cs-card' }, [
        el('h4', {}, [
          el('span', { text: 'ONE BOT – ONE SESSION' }),
          el('span', { class: `nexo-cs-badge ${badgeClass}`, text: b.state }),
        ]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Runtime BOT' }), el('b', { text: b.runtimeMode })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Thiết bị giữ khóa' }), el('b', { text: b.ownerDevice ? `${b.ownerDevice}${mine ? ' (này)' : ''}` : 'Không có' })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Lease còn lại' }), el('b', { text: b.leaseUntil ? fmtRemaining(leaseRemain) : '—' })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Nhịp server' }), el('b', { text: `${b.tickCount || 0} · ${fmtTime(b.lastTickAt)}` })]),
        b.lastError ? el('div', { class: 'nexo-cs-msg bad', text: b.lastError }) : null,
        el('div', { class: 'nexo-cs-row' }, [
          el('button', {
            class: 'nexo-cs-btn primary',
            disabled: state.loading || expired48 || b.state === 'RUNNING',
            text: b.state === 'PAUSED' ? 'Tiếp tục BOT' : 'Bắt đầu BOT',
            onclick: () => sendBotAction(b.state === 'PAUSED' ? 'resume' : 'start'),
          }),
          el('button', {
            class: 'nexo-cs-btn',
            disabled: state.loading || b.state !== 'RUNNING',
            text: 'Tạm dừng',
            onclick: () => sendBotAction('pause'),
          }),
          el('button', {
            class: 'nexo-cs-btn danger',
            disabled: state.loading || b.state === 'STOPPED',
            text: 'Dừng & Mở khóa',
            onclick: () => sendBotAction('stop', { force: !mine && b.ownerSessionId ? confirm('Thiết bị khác đang giữ khóa. Dừng bắt buộc?') : false }),
          }),
          el('button', {
            class: 'nexo-cs-btn',
            disabled: state.loading || expired48 || !b.ownerSessionId || mine,
            text: 'Tiếp quản khóa',
            onclick: () => sendBotAction('takeover', { force: leaseRemain > 0 ? confirm('Phiên cũ chưa hết hạn lease. Bạn muốn tiếp quản ngay?') : false }),
          }),
          el('button', {
            class: 'nexo-cs-btn',
            disabled: state.loading,
            text: 'Chạy 1 nhịp server',
            onclick: runServerTick,
          }),
        ]),
      ])
    );
  }

  function renderSyncCard(container) {
    if (!state.auth?.authenticated || !state.sync) return;
    const s = state.sync.state || {};
    container.append(
      el('div', { class: 'nexo-cs-card' }, [
        el('h4', {}, [
          el('span', { text: 'Đồng bộ Desktop ↔ Mobile' }),
          el('span', { class: 'nexo-cs-badge', text: `REV ${state.sync.revision}` }),
        ]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Vốn / Số dư Cloud' }), el('b', { text: `${Number(s.base || 0).toFixed(2)} / ${Number(s.cash || 0).toFixed(2)} USDT` })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Vị thế đang mở' }), el('b', { text: `BOT: ${s.positions?.Bot ? 'MỞ' : '—'} · TC: ${s.positions?.['Thủ công'] ? 'MỞ' : '—'}` })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Nhật ký Cloud' }), el('b', { text: `${s.logs?.length || 0} dòng` })]),
        el('div', { class: 'nexo-cs-kv' }, [el('span', { text: 'Cặp / Khung' }), el('b', { text: `${s.pair || 'ZECUSDT'} · ${s.frame || '15m'}` })]),
        el('div', { class: 'nexo-cs-row' }, [
          el('button', {
            class: 'nexo-cs-btn primary',
            disabled: state.loading || !!state.auth.authExpired48h,
            text: 'Nhập V5.8.4 lên Cloud',
            onclick: importLocalToCloud,
          }),
          el('button', {
            class: 'nexo-cs-btn',
            disabled: state.loading || !!state.auth.authExpired48h,
            text: 'Đẩy bản này lên Cloud',
            onclick: pushLocalToCloud,
          }),
          el('button', {
            class: 'nexo-cs-btn',
            disabled: state.loading,
            text: 'Áp dụng Cloud về máy',
            onclick: restoreCloudToBrowser,
          }),
        ]),
      ])
    );
  }

  function renderSessionsCard(container) {
    if (!state.auth?.authenticated || !state.sessions.length) return;
    const list = el('div', { class: 'nexo-cs-list' });
    for (const s of state.sessions) {
      const isCurrent = s.sessionId === state.auth.sessionId;
      list.append(
        el('div', { class: 'nexo-cs-item' }, [
          el('div', {}, [
            el('div', { style: 'font-weight:600;color:#e6f2f8', text: `${s.deviceLabel}${isCurrent ? ' (thiết bị này)' : ''}` }),
            el('div', { style: 'color:#8da6b7', text: `Đăng nhập: ${fmtTime(s.lastVerifiedLoginAt)}` }),
          ]),
          el('button', {
            class: 'nexo-cs-btn danger',
            style: 'padding:3px 7px;min-height:26px;font-size:11px',
            text: 'Thu hồi',
            onclick: () => revokeSession(s.sessionId),
          }),
        ])
      );
    }
    container.append(
      el('div', { class: 'nexo-cs-card' }, [
        el('h4', {}, [el('span', { text: `Phiên đang hoạt động (${state.sessions.length})` })]),
        list,
      ])
    );
  }

  function renderLogsCard(container) {
    if (!state.auth?.authenticated || !state.logs.length) return;
    const list = el('div', { class: 'nexo-cs-list' });
    for (const l of state.logs.slice(0, 12)) {
      list.append(
        el('div', { class: 'nexo-cs-item' }, [
          el('div', {}, [
            el('div', { style: `font-weight:600;color:${l.level === 'good' ? '#7ef0d2' : l.level === 'bad' ? '#ffa3b0' : '#dceaf3'}`, text: `[${l.kind}] ${l.title}` }),
            el('div', { style: 'color:#8da6b7', text: `${fmtTime(l.createdAt)}${l.detail ? ' · ' + l.detail : ''}` }),
          ]),
        ])
      );
    }
    container.append(
      el('div', { class: 'nexo-cs-card' }, [
        el('h4', {}, [el('span', { text: 'Nhật ký hệ thống server' })]),
        list,
      ])
    );
  }

  function render() {
    const panel = document.getElementById('cloudSyncPanel');
    if (!panel) return;
    panel.hidden = !state.open;
    const btn = document.getElementById('cloudSyncBtn');
    if (btn) btn.setAttribute('aria-expanded', String(state.open));
    if (!state.open) return;

    const body = panel.querySelector('.nexo-cs-body');
    if (!body) return;
    body.replaceChildren();
    if (state.message) {
      body.append(el('div', { class: `nexo-cs-msg ${state.messageKind}`, text: state.message }));
    }
    renderAuthSection(body);
    renderBotCard(body);
    renderSyncCard(body);
    renderSessionsCard(body);
    renderLogsCard(body);
  }

  function mount() {
    injectStyles();
    const headerActions = document.querySelector('header .header-actions');
    const bell = document.getElementById('noticeBell');
    if (!headerActions) return;

    const btn = el('button', {
      id: 'cloudSyncBtn',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': 'cloudSyncPanel',
      onclick: () => {
        state.open = !state.open;
        render();
        if (state.open) refreshStatus();
      },
    }, [
      el('span', { id: 'cloudSyncDot' }),
      el('span', { id: 'cloudSyncLabel', text: 'Cloud V5.9' }),
    ]);

    if (bell) headerActions.insertBefore(btn, bell);
    else headerActions.append(btn);

    const panel = el('section', { id: 'cloudSyncPanel', hidden: true, 'aria-label': 'Đồng bộ Cloud & Bảo mật V5.9.0' }, [
      el('div', { class: 'nexo-cs-head' }, [
        el('strong', { text: 'NEXO V5.9.0 · Cloud & BOT Lock' }),
        el('button', {
          type: 'button',
          class: 'nexo-cs-btn',
          style: 'min-height:28px;padding:3px 8px',
          text: 'Đóng',
          onclick: () => {
            state.open = false;
            render();
            btn.focus();
          },
        }),
      ]),
      el('div', { class: 'nexo-cs-body' }),
    ]);
    document.body.append(panel);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.open) {
        state.open = false;
        render();
        btn.focus();
      }
    });

    // Expose read-only diagnostic handle without exposing any tokens.
    window.NexoCloud = {
      refresh: () => refreshStatus(),
      open: () => {
        state.open = true;
        render();
        refreshStatus();
      },
    };

    refreshStatus();
    pollTimer = setInterval(() => {
      if (state.open && state.auth?.authenticated) {
        pullSync(true);
      }
    }, 20_000);
    if (typeof pollTimer === 'object' && typeof pollTimer?.unref === 'function') pollTimer.unref();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
