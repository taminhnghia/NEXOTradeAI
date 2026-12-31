import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import {
  BOT_LEASE_TTL_MS,
  BOT_LOCK_ID,
  DEFAULT_OWNER_ID,
  defaultBotLock,
  defaultWorkspaceState,
  logEventKey,
  sanitizeWorkspaceState,
} from './constants.js';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'nexo-store.json');

function defaultLocalStore(now = Date.now(), runtimeMode = 'SERVER_IN_PROCESS') {
  return {
    authConfig: null,
    sessions: {},
    workspace: {
      ownerId: DEFAULT_OWNER_ID,
      state: defaultWorkspaceState(now),
      importedEventKeys: [],
      revision: 1,
      updatedAt: now,
    },
    botLock: defaultBotLock(now, runtimeMode),
    logs: [],
  };
}

function mapBotRow(r) {
  if (!r) return null;
  return {
    lockId: r.lock_id,
    ownerId: r.owner_id,
    state: r.state,
    ownerSessionId: r.owner_session_id,
    ownerDevice: r.owner_device,
    leaseUntil: r.lease_until !== null ? Number(r.lease_until) : null,
    lastHeartbeatAt: r.last_heartbeat_at !== null ? Number(r.last_heartbeat_at) : null,
    startedAt: r.started_at !== null ? Number(r.started_at) : null,
    pausedAt: r.paused_at !== null ? Number(r.paused_at) : null,
    stoppedAt: r.stopped_at !== null ? Number(r.stopped_at) : null,
    lastActionId: r.last_action_id,
    lastTickAt: r.last_tick_at !== null ? Number(r.last_tick_at) : null,
    tickCount: Number(r.tick_count || 0),
    lastError: r.last_error,
    runtimeMode: r.runtime_mode,
    revision: Number(r.revision || 1),
    updatedAt: Number(r.updated_at || Date.now()),
  };
}

function mapSessionRow(r) {
  if (!r) return null;
  return {
    tokenHash: r.token_hash,
    sessionId: r.session_id,
    ownerId: r.owner_id,
    email: r.email,
    deviceLabel: r.device_label,
    createdAt: Number(r.created_at),
    lastVerifiedLoginAt: Number(r.last_verified_login_at),
    lastSeenAt: Number(r.last_seen_at),
    revokedAt: r.revoked_at !== null ? Number(r.revoked_at) : null,
  };
}

export function createStorage(options = {}) {
  const inMemory = !!options.inMemory;
  const runtimeMode = options.runtimeMode || (process.env.VERCEL ? 'VERCEL_CRON_COMPAT' : 'SERVER_IN_PROCESS');
  const dataFile = options.dataFile || DEFAULT_DATA_FILE;
  const dataDir = path.dirname(dataFile);
  const databaseUrl = options.databaseUrl !== undefined ? String(options.databaseUrl || '').trim() : String(process.env.DATABASE_URL || '').trim();

  let sql = null;
  let backend = 'local-preview';
  let connected = false;
  let warning = null;
  let initialized = false;
  let memory = defaultLocalStore(Date.now(), runtimeMode);
  let mutex = Promise.resolve();

  function withMutex(fn) {
    const run = mutex.then(fn, fn);
    mutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  function persistLocal() {
    if (inMemory) return;
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const tmp = `${dataFile}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(memory, null, 2), 'utf-8');
    fs.renameSync(tmp, dataFile);
  }

  function loadLocal() {
    if (inMemory) {
      memory = defaultLocalStore(Date.now(), runtimeMode);
      connected = true;
      return;
    }
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(dataFile)) {
        const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
        const base = defaultLocalStore(Date.now(), runtimeMode);
        memory = {
          authConfig: parsed.authConfig || null,
          sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
          workspace: parsed.workspace
            ? {
                ownerId: parsed.workspace.ownerId || DEFAULT_OWNER_ID,
                state: sanitizeWorkspaceState(parsed.workspace.state, base.workspace.state),
                importedEventKeys: Array.isArray(parsed.workspace.importedEventKeys)
                  ? parsed.workspace.importedEventKeys.slice(-5000)
                  : [],
                revision: Number.isFinite(Number(parsed.workspace.revision)) ? Math.max(1, Number(parsed.workspace.revision)) : 1,
                updatedAt: Number.isFinite(Number(parsed.workspace.updatedAt)) ? Number(parsed.workspace.updatedAt) : Date.now(),
              }
            : base.workspace,
          botLock: parsed.botLock
            ? { ...base.botLock, ...parsed.botLock, runtimeMode }
            : base.botLock,
          logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 200) : [],
        };
        // Safety: on reboot, mark stale if lease has expired so client never trusts a ghost RUNNING state.
        if (memory.botLock.state === 'RUNNING' && (!memory.botLock.leaseUntil || memory.botLock.leaseUntil < Date.now())) {
          memory.botLock.state = 'STALE';
          memory.botLock.lastError = 'Server vừa khởi động lại — phiên BOT trước đó đã hết hạn lease.';
          persistLocal();
        }
      } else {
        memory = defaultLocalStore(Date.now(), runtimeMode);
        persistLocal();
      }
      connected = true;
    } catch (err) {
      warning = `Không đọc được kho cục bộ: ${err instanceof Error ? err.message : 'lỗi file'}`;
      memory = defaultLocalStore(Date.now(), runtimeMode);
      connected = false;
    }
  }

  async function init() {
    if (initialized) return;
    if (databaseUrl && !inMemory) {
      try {
        const client = neon(databaseUrl);
        await client`SELECT 1 AS ok`;
        sql = client;
        backend = 'neon-postgres';
        connected = true;
        warning = null;
        await ensureInitialRowsNeon();
        initialized = true;
        return;
      } catch (err) {
        sql = null;
        backend = 'local-preview';
        warning = `Không kết nối được Neon PostgreSQL (${err instanceof Error ? err.message : 'lỗi mạng'}). Đang tạm dùng kho cục bộ (.data/nexo-store.json).`;
      }
    } else {
      backend = 'local-preview';
      warning = inMemory
        ? null
        : 'Chưa cấu hình DATABASE_URL. Đang dùng kho cục bộ gitignored (.data/nexo-store.json) cho preview AIS.';
    }
    loadLocal();
    initialized = true;
  }

  async function ensureInitialRowsNeon() {
    const now = Date.now();
    const state = defaultWorkspaceState(now);
    await sql.transaction([
      sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
      sql`INSERT INTO nexo.paper_workspace (owner_id, state_json, imported_event_keys, revision, updated_at)
          VALUES (${DEFAULT_OWNER_ID}, ${JSON.stringify(state)}::jsonb, '[]'::jsonb, 1, ${now})
          ON CONFLICT (owner_id) DO NOTHING`,
      sql`INSERT INTO nexo.bot_lock (
            lock_id, owner_id, state, runtime_mode, stopped_at, tick_count, revision, updated_at
          ) VALUES (
            ${BOT_LOCK_ID}, ${DEFAULT_OWNER_ID}, 'STOPPED', ${runtimeMode}, ${now}, 0, 1, ${now}
          ) ON CONFLICT (lock_id) DO NOTHING`,
    ]);
  }

  function getInfo() {
    return {
      backend,
      connected,
      runtimeMode,
      label:
        backend === 'neon-postgres' && connected
          ? 'Neon PostgreSQL (Đồng bộ Cloud)'
          : inMemory
            ? 'In-Memory Test Store'
            : 'Kho cục bộ preview (thêm DATABASE_URL để bật Neon)',
      warning,
    };
  }

  // ---------- Auth Config ----------
  async function getAuthConfig() {
    await init();
    if (sql) {
      const rows = await sql`
        SELECT config_id, owner_id, email, password_hash, salt, claimed_at
        FROM nexo.auth_config WHERE config_id = 'primary' LIMIT 1
      `;
      if (!rows.length) return null;
      const r = rows[0];
      return {
        ownerId: r.owner_id,
        email: r.email,
        passwordHash: r.password_hash,
        salt: r.salt,
        claimedAt: Number(r.claimed_at),
      };
    }
    return memory.authConfig ? { ...memory.authConfig } : null;
  }

  async function claimAuthConfig({ email, passwordHash, salt, claimedAt = Date.now() }) {
    await init();
    if (sql) {
      const inserted = await sql`
        INSERT INTO nexo.auth_config (config_id, owner_id, email, password_hash, salt, claimed_at)
        VALUES ('primary', ${DEFAULT_OWNER_ID}, ${email}, ${passwordHash}, ${salt}, ${claimedAt})
        ON CONFLICT (config_id) DO NOTHING
        RETURNING config_id, owner_id, email, password_hash, salt, claimed_at
      `;
      if (!inserted.length) return { ok: false, error: 'ALREADY_CLAIMED' };
      const r = inserted[0];
      return {
        ok: true,
        config: {
          ownerId: r.owner_id,
          email: r.email,
          passwordHash: r.password_hash,
          salt: r.salt,
          claimedAt: Number(r.claimed_at),
        },
      };
    }
    return withMutex(async () => {
      if (memory.authConfig) return { ok: false, error: 'ALREADY_CLAIMED' };
      memory.authConfig = {
        ownerId: DEFAULT_OWNER_ID,
        email,
        passwordHash,
        salt,
        claimedAt,
      };
      persistLocal();
      return { ok: true, config: { ...memory.authConfig } };
    });
  }

  // ---------- Sessions ----------
  async function createSession({ tokenHash, sessionId, email, deviceLabel, now = Date.now() }) {
    await init();
    const row = {
      tokenHash,
      sessionId,
      ownerId: DEFAULT_OWNER_ID,
      email,
      deviceLabel,
      createdAt: now,
      lastVerifiedLoginAt: now,
      lastSeenAt: now,
      revokedAt: null,
    };
    if (sql) {
      await sql`
        INSERT INTO nexo.auth_sessions (
          token_hash, session_id, owner_id, email, device_label, created_at, last_verified_login_at, last_seen_at, revoked_at
        ) VALUES (
          ${row.tokenHash}, ${row.sessionId}, ${row.ownerId}, ${row.email}, ${row.deviceLabel},
          ${row.createdAt}, ${row.lastVerifiedLoginAt}, ${row.lastSeenAt}, NULL
        )
      `;
      return row;
    }
    return withMutex(async () => {
      memory.sessions[tokenHash] = row;
      persistLocal();
      return { ...row };
    });
  }

  async function getSessionByTokenHash(tokenHash) {
    await init();
    if (sql) {
      const rows = await sql`
        SELECT token_hash, session_id, owner_id, email, device_label, created_at, last_verified_login_at, last_seen_at, revoked_at
        FROM nexo.auth_sessions WHERE token_hash = ${tokenHash} LIMIT 1
      `;
      return rows.length ? mapSessionRow(rows[0]) : null;
    }
    const found = memory.sessions[tokenHash];
    return found ? { ...found } : null;
  }

  async function getSessionById(sessionId) {
    await init();
    if (sql) {
      const rows = await sql`
        SELECT token_hash, session_id, owner_id, email, device_label, created_at, last_verified_login_at, last_seen_at, revoked_at
        FROM nexo.auth_sessions WHERE session_id = ${sessionId} LIMIT 1
      `;
      return rows.length ? mapSessionRow(rows[0]) : null;
    }
    const found = Object.values(memory.sessions).find((s) => s.sessionId === sessionId);
    return found ? { ...found } : null;
  }

  async function listSessions(activeOnly = true) {
    await init();
    if (sql) {
      const rows = activeOnly
        ? await sql`
            SELECT token_hash, session_id, owner_id, email, device_label, created_at, last_verified_login_at, last_seen_at, revoked_at
            FROM nexo.auth_sessions
            WHERE owner_id = ${DEFAULT_OWNER_ID} AND revoked_at IS NULL
            ORDER BY last_seen_at DESC LIMIT 50
          `
        : await sql`
            SELECT token_hash, session_id, owner_id, email, device_label, created_at, last_verified_login_at, last_seen_at, revoked_at
            FROM nexo.auth_sessions
            WHERE owner_id = ${DEFAULT_OWNER_ID}
            ORDER BY last_seen_at DESC LIMIT 50
          `;
      return rows.map((r) => {
        const s = mapSessionRow(r);
        return {
          sessionId: s.sessionId,
          email: s.email,
          deviceLabel: s.deviceLabel,
          createdAt: s.createdAt,
          lastVerifiedLoginAt: s.lastVerifiedLoginAt,
          lastSeenAt: s.lastSeenAt,
          revokedAt: s.revokedAt,
        };
      });
    }
    return Object.values(memory.sessions)
      .filter((s) => !activeOnly || !s.revokedAt)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 50)
      .map((s) => ({
        sessionId: s.sessionId,
        email: s.email,
        deviceLabel: s.deviceLabel,
        createdAt: s.createdAt,
        lastVerifiedLoginAt: s.lastVerifiedLoginAt,
        lastSeenAt: s.lastSeenAt,
        revokedAt: s.revokedAt,
      }));
  }

  async function touchSession(tokenHash, now = Date.now()) {
    await init();
    if (sql) {
      await sql`UPDATE nexo.auth_sessions SET last_seen_at = ${now} WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`;
      return;
    }
    return withMutex(async () => {
      const s = memory.sessions[tokenHash];
      if (s && !s.revokedAt) {
        s.lastSeenAt = now;
        persistLocal();
      }
    });
  }

  async function revokeSessionById(sessionId, now = Date.now()) {
    await init();
    if (sql) {
      const rows = await sql`
        UPDATE nexo.auth_sessions
        SET revoked_at = ${now}
        WHERE session_id = ${sessionId} AND revoked_at IS NULL
        RETURNING session_id
      `;
      return rows.length > 0;
    }
    return withMutex(async () => {
      const s = Object.values(memory.sessions).find((x) => x.sessionId === sessionId);
      if (!s || s.revokedAt) return false;
      s.revokedAt = now;
      persistLocal();
      return true;
    });
  }

  async function revokeSessionByTokenHash(tokenHash, now = Date.now()) {
    await init();
    if (sql) {
      await sql`UPDATE nexo.auth_sessions SET revoked_at = ${now} WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`;
      return;
    }
    return withMutex(async () => {
      const s = memory.sessions[tokenHash];
      if (s && !s.revokedAt) {
        s.revokedAt = now;
        persistLocal();
      }
    });
  }

  // ---------- Workspace (Unified Desktop <-> Mobile Sync) ----------
  async function getWorkspace() {
    await init();
    if (sql) {
      const [, rows] = await sql.transaction([
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        sql`SELECT owner_id, state_json, imported_event_keys, revision, updated_at
            FROM nexo.paper_workspace WHERE owner_id = ${DEFAULT_OWNER_ID} LIMIT 1`,
      ]);
      if (!rows.length) {
        await ensureInitialRowsNeon();
        return {
          ownerId: DEFAULT_OWNER_ID,
          state: defaultWorkspaceState(),
          importedEventKeys: [],
          revision: 1,
          updatedAt: Date.now(),
        };
      }
      const r = rows[0];
      return {
        ownerId: r.owner_id,
        state: sanitizeWorkspaceState(r.state_json),
        importedEventKeys: Array.isArray(r.imported_event_keys) ? r.imported_event_keys : [],
        revision: Number(r.revision || 1),
        updatedAt: Number(r.updated_at || Date.now()),
      };
    }
    return {
      ownerId: memory.workspace.ownerId,
      state: structuredClone(memory.workspace.state),
      importedEventKeys: [...memory.workspace.importedEventKeys],
      revision: memory.workspace.revision,
      updatedAt: memory.workspace.updatedAt,
    };
  }

  async function saveWorkspace(nextState, { expectedRevision = null, importedEventKeys = null, now = Date.now() } = {}) {
    await init();
    const current = await getWorkspace();
    const sanitized = sanitizeWorkspaceState(nextState, current.state);
    sanitized.updatedAt = now;
    const keys = Array.isArray(importedEventKeys) ? importedEventKeys.slice(-5000) : current.importedEventKeys;

    if (sql) {
      const queries = [
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        expectedRevision !== null
          ? sql`UPDATE nexo.paper_workspace
                SET state_json = ${JSON.stringify(sanitized)}::jsonb,
                    imported_event_keys = ${JSON.stringify(keys)}::jsonb,
                    revision = revision + 1,
                    updated_at = ${now}
                WHERE owner_id = ${DEFAULT_OWNER_ID} AND revision = ${Number(expectedRevision)}
                RETURNING owner_id, state_json, imported_event_keys, revision, updated_at`
          : sql`UPDATE nexo.paper_workspace
                SET state_json = ${JSON.stringify(sanitized)}::jsonb,
                    imported_event_keys = ${JSON.stringify(keys)}::jsonb,
                    revision = revision + 1,
                    updated_at = ${now}
                WHERE owner_id = ${DEFAULT_OWNER_ID}
                RETURNING owner_id, state_json, imported_event_keys, revision, updated_at`,
      ];
      const [, updated] = await sql.transaction(queries);
      if (!updated.length) {
        const latest = await getWorkspace();
        return {
          ok: false,
          status: 409,
          error: 'REVISION_CONFLICT',
          message: 'Dữ liệu Cloud đã được thiết bị khác cập nhật. Hãy đồng bộ lại trước khi ghi đè.',
          workspace: latest,
        };
      }
      const r = updated[0];
      return {
        ok: true,
        workspace: {
          ownerId: r.owner_id,
          state: sanitizeWorkspaceState(r.state_json),
          importedEventKeys: Array.isArray(r.imported_event_keys) ? r.imported_event_keys : [],
          revision: Number(r.revision),
          updatedAt: Number(r.updated_at),
        },
      };
    }

    return withMutex(async () => {
      if (expectedRevision !== null && memory.workspace.revision !== Number(expectedRevision)) {
        return {
          ok: false,
          status: 409,
          error: 'REVISION_CONFLICT',
          message: 'Dữ liệu Cloud đã được thiết bị khác cập nhật. Hãy đồng bộ lại trước khi ghi đè.',
          workspace: {
            ownerId: memory.workspace.ownerId,
            state: structuredClone(memory.workspace.state),
            importedEventKeys: [...memory.workspace.importedEventKeys],
            revision: memory.workspace.revision,
            updatedAt: memory.workspace.updatedAt,
          },
        };
      }
      memory.workspace = {
        ownerId: DEFAULT_OWNER_ID,
        state: sanitized,
        importedEventKeys: keys,
        revision: memory.workspace.revision + 1,
        updatedAt: now,
      };
      persistLocal();
      return {
        ok: true,
        workspace: {
          ownerId: memory.workspace.ownerId,
          state: structuredClone(memory.workspace.state),
          importedEventKeys: [...memory.workspace.importedEventKeys],
          revision: memory.workspace.revision,
          updatedAt: memory.workspace.updatedAt,
        },
      };
    });
  }

  // Non-destructive, idempotent legacy nexo-futures-v4 import (never overwrites existing Cloud events).
  async function importLegacyWorkspace(legacyPayload, { now = Date.now() } = {}) {
    await init();
    const current = await getWorkspace();
    const existingKeys = new Set(current.importedEventKeys);
    for (const ev of current.state.logs) {
      const k = logEventKey(ev);
      if (k) existingKeys.add(k);
    }

    const incoming = sanitizeWorkspaceState(legacyPayload, current.state);
    const addedLogs = [];
    for (const ev of incoming.logs) {
      const k = logEventKey(ev);
      if (!k || existingKeys.has(k)) continue;
      existingKeys.add(k);
      addedLogs.push(ev);
    }

    const mergedLogs = [...addedLogs, ...current.state.logs]
      .sort((a, b) => Number(b.ts) - Number(a.ts))
      .slice(0, 5000);

    const cloudIsPristine =
      current.state.logs.length === 0 &&
      !current.state.positions.Bot &&
      !current.state.positions['Thủ công'] &&
      current.state.closed === 0;

    const mergedState = cloudIsPristine
      ? { ...incoming, logs: mergedLogs, updatedAt: now }
      : {
          ...current.state,
          logs: mergedLogs,
          positions: {
            Bot: current.state.positions.Bot || incoming.positions.Bot,
            'Thủ công': current.state.positions['Thủ công'] || incoming.positions['Thủ công'],
          },
          cycle: Math.max(current.state.cycle, incoming.cycle),
          closed: Math.max(current.state.closed, incoming.closed),
          wins: Math.max(current.state.wins, incoming.wins),
          updatedAt: now,
        };

    const res = await saveWorkspace(mergedState, {
      expectedRevision: current.revision,
      importedEventKeys: [...existingKeys].slice(-5000),
      now,
    });
    if (!res.ok) return res;
    await appendLog('SYNC', 'Nhập dữ liệu cục bộ V5.8.4 (idempotent)', `Thêm mới ${addedLogs.length} sự kiện nhật ký · Tổng ${mergedLogs.length}`, 'good', now);
    return {
      ok: true,
      addedEvents: addedLogs.length,
      preservedCloud: !cloudIsPristine,
      workspace: res.workspace,
    };
  }

  // ---------- Atomic ONE BOT - ONE SESSION Lock ----------
  async function getBotLock() {
    await init();
    if (sql) {
      const [, rows] = await sql.transaction([
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        sql`SELECT * FROM nexo.bot_lock WHERE lock_id = ${BOT_LOCK_ID} LIMIT 1`,
      ]);
      if (!rows.length) {
        await ensureInitialRowsNeon();
        return defaultBotLock(Date.now(), runtimeMode);
      }
      return mapBotRow(rows[0]);
    }
    return { ...memory.botLock };
  }

  async function applyBotAction({
    action,
    sessionId,
    deviceLabel,
    actionId = null,
    force = false,
    now = Date.now(),
    leaseTtlMs = BOT_LEASE_TTL_MS,
  }) {
    await init();
    const cleanActionId = actionId ? String(actionId).slice(0, 100) : null;

    const evaluateTransition = (current) => {
      if (cleanActionId && current.lastActionId === cleanActionId) {
        return { ok: true, idempotent: true, next: current };
      }
      const leaseExpired = !current.leaseUntil || current.leaseUntil <= now;
      const ownedByOther =
        !!current.ownerSessionId &&
        current.ownerSessionId !== sessionId &&
        !leaseExpired &&
        (current.state === 'RUNNING' || current.state === 'PAUSED');

      if (action === 'HEARTBEAT') {
        if (current.state !== 'RUNNING' && current.state !== 'PAUSED') {
          return { ok: true, idempotent: false, next: { ...current, updatedAt: now } };
        }
        if (current.ownerSessionId !== sessionId && !leaseExpired) {
          return {
            ok: false,
            status: 409,
            error: 'BOT_LOCKED_BY_OTHER_SESSION',
            message: `BOT đang được khóa bởi thiết bị khác (${current.ownerDevice || 'Phiên khác'}).`,
            bot: current,
          };
        }
        return {
          ok: true,
          idempotent: false,
          next: {
            ...current,
            ownerSessionId: sessionId,
            ownerDevice: deviceLabel || current.ownerDevice,
            lastHeartbeatAt: now,
            leaseUntil: now + leaseTtlMs,
            revision: current.revision + 1,
            updatedAt: now,
          },
        };
      }

      if (action === 'START' || action === 'RESUME') {
        if (ownedByOther) {
          const remainSec = Math.max(1, Math.ceil((current.leaseUntil - now) / 1000));
          return {
            ok: false,
            status: 409,
            error: 'BOT_LOCKED_BY_OTHER_SESSION',
            message: `ONE BOT – ONE SESSION: Đang chạy trên ${current.ownerDevice || 'thiết bị khác'} (còn ${remainSec}s lease).`,
            bot: current,
          };
        }
        return {
          ok: true,
          idempotent: false,
          next: {
            ...current,
            state: 'RUNNING',
            ownerSessionId: sessionId,
            ownerDevice: deviceLabel || 'Thiết bị',
            leaseUntil: now + leaseTtlMs,
            lastHeartbeatAt: now,
            startedAt: action === 'START' || !current.startedAt ? now : current.startedAt,
            pausedAt: null,
            lastActionId: cleanActionId,
            lastError: null,
            runtimeMode,
            revision: current.revision + 1,
            updatedAt: now,
          },
        };
      }

      if (action === 'TAKEOVER') {
        if (ownedByOther && !force) {
          const remainSec = Math.max(1, Math.ceil((current.leaseUntil - now) / 1000));
          return {
            ok: false,
            status: 409,
            error: 'BOT_LOCK_NOT_EXPIRED',
            message: `Phiên ${current.ownerDevice || 'khác'} vẫn đang giữ lease (${remainSec}s). Xác nhận tiếp quản bắt buộc nếu muốn chuyển quyền ngay.`,
            bot: current,
          };
        }
        return {
          ok: true,
          idempotent: false,
          next: {
            ...current,
            state: current.state === 'RUNNING' || current.state === 'STALE' ? 'RUNNING' : 'PAUSED',
            ownerSessionId: sessionId,
            ownerDevice: deviceLabel || 'Thiết bị',
            leaseUntil: now + leaseTtlMs,
            lastHeartbeatAt: now,
            lastActionId: cleanActionId,
            lastError: null,
            runtimeMode,
            revision: current.revision + 1,
            updatedAt: now,
          },
        };
      }

      if (action === 'PAUSE') {
        if (ownedByOther && !force) {
          return {
            ok: false,
            status: 409,
            error: 'BOT_LOCKED_BY_OTHER_SESSION',
            message: `Chỉ thiết bị đang giữ khóa (${current.ownerDevice || 'khác'}) mới có thể tạm dừng bình thường.`,
            bot: current,
          };
        }
        return {
          ok: true,
          idempotent: false,
          next: {
            ...current,
            state: 'PAUSED',
            ownerSessionId: current.ownerSessionId || sessionId,
            ownerDevice: current.ownerDevice || deviceLabel,
            pausedAt: now,
            leaseUntil: now + leaseTtlMs,
            lastHeartbeatAt: now,
            lastActionId: cleanActionId,
            revision: current.revision + 1,
            updatedAt: now,
          },
        };
      }

      if (action === 'STOP') {
        if (ownedByOther && !force) {
          return {
            ok: false,
            status: 409,
            error: 'BOT_LOCKED_BY_OTHER_SESSION',
            message: `BOT đang thuộc về ${current.ownerDevice || 'thiết bị khác'}. Dùng dừng bắt buộc để thu hồi khóa.`,
            bot: current,
          };
        }
        return {
          ok: true,
          idempotent: false,
          next: {
            ...current,
            state: 'STOPPED',
            ownerSessionId: null,
            ownerDevice: null,
            leaseUntil: null,
            stoppedAt: now,
            lastActionId: cleanActionId,
            lastError: null,
            revision: current.revision + 1,
            updatedAt: now,
          },
        };
      }

      return { ok: false, status: 400, error: 'INVALID_ACTION', message: 'Thao tác BOT không hợp lệ.' };
    };

    if (sql) {
      // Retry loop for atomic CAS (Compare-And-Swap on revision) over Neon HTTP transactions.
      for (let attempt = 0; attempt < 4; attempt++) {
        const current = await getBotLock();
        const decision = evaluateTransition(current);
        if (!decision.ok) return decision;
        if (decision.idempotent) return { ok: true, idempotent: true, bot: current };
        const n = decision.next;
        const [, updated] = await sql.transaction([
          sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
          sql`UPDATE nexo.bot_lock
              SET state = ${n.state},
                  owner_session_id = ${n.ownerSessionId},
                  owner_device = ${n.ownerDevice},
                  lease_until = ${n.leaseUntil},
                  last_heartbeat_at = ${n.lastHeartbeatAt},
                  started_at = ${n.startedAt},
                  paused_at = ${n.pausedAt},
                  stopped_at = ${n.stoppedAt},
                  last_action_id = ${n.lastActionId},
                  last_error = ${n.lastError},
                  runtime_mode = ${n.runtimeMode},
                  revision = revision + 1,
                  updated_at = ${n.updatedAt}
              WHERE lock_id = ${BOT_LOCK_ID} AND revision = ${current.revision}
              RETURNING *`,
        ]);
        if (updated.length) {
          return { ok: true, idempotent: false, bot: mapBotRow(updated[0]) };
        }
      }
      const latest = await getBotLock();
      return {
        ok: false,
        status: 409,
        error: 'BOT_LOCK_CONTENTION',
        message: 'Xung đột thao tác BOT đồng thời trên nhiều thiết bị. Vui lòng thử lại.',
        bot: latest,
      };
    }

    return withMutex(async () => {
      const decision = evaluateTransition(memory.botLock);
      if (!decision.ok) return decision;
      if (decision.idempotent) return { ok: true, idempotent: true, bot: { ...memory.botLock } };
      memory.botLock = decision.next;
      persistLocal();
      return { ok: true, idempotent: false, bot: { ...memory.botLock } };
    });
  }

  async function recordBotTick({ now = Date.now(), lastError = null, nextState = null, renewLease = true } = {}) {
    await init();
    const leaseUntil = renewLease ? now + BOT_LEASE_TTL_MS : null;
    if (sql) {
      const [, rows] = await sql.transaction([
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        sql`UPDATE nexo.bot_lock
            SET last_tick_at = ${now},
                tick_count = tick_count + 1,
                last_error = ${lastError},
                state = COALESCE(${nextState}, state),
                lease_until = CASE WHEN ${renewLease} AND state = 'RUNNING' THEN ${leaseUntil} ELSE lease_until END,
                revision = revision + 1,
                updated_at = ${now}
            WHERE lock_id = ${BOT_LOCK_ID}
            RETURNING *`,
      ]);
      return rows.length ? mapBotRow(rows[0]) : null;
    }
    return withMutex(async () => {
      memory.botLock.lastTickAt = now;
      memory.botLock.tickCount += 1;
      memory.botLock.lastError = lastError;
      if (nextState) memory.botLock.state = nextState;
      if (renewLease && memory.botLock.state === 'RUNNING') {
        memory.botLock.leaseUntil = leaseUntil;
      }
      memory.botLock.revision += 1;
      memory.botLock.updatedAt = now;
      persistLocal();
      return { ...memory.botLock };
    });
  }

  // ---------- Audit Log ----------
  async function appendLog(kind, title, detail = '', level = 'info', now = Date.now()) {
    await init();
    const event = {
      id: crypto.randomUUID(),
      kind: String(kind).slice(0, 24),
      title: String(title).slice(0, 140),
      detail: String(detail || '').slice(0, 400),
      level: ['info', 'good', 'bad'].includes(level) ? level : 'info',
      createdAt: now,
    };
    if (sql) {
      await sql.transaction([
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        sql`INSERT INTO nexo.bot_runtime_log (event_id, owner_id, kind, title, detail, level, created_at)
            VALUES (${event.id}, ${DEFAULT_OWNER_ID}, ${event.kind}, ${event.title}, ${event.detail}, ${event.level}, ${event.createdAt})`,
      ]);
      return event;
    }
    return withMutex(async () => {
      memory.logs.unshift(event);
      if (memory.logs.length > 200) memory.logs.length = 200;
      persistLocal();
      return event;
    });
  }

  async function listLogs(limit = 40) {
    await init();
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 40));
    if (sql) {
      const [, rows] = await sql.transaction([
        sql`SELECT set_config('app.user_id', ${DEFAULT_OWNER_ID}, true)`,
        sql`SELECT event_id, kind, title, detail, level, created_at
            FROM nexo.bot_runtime_log
            WHERE owner_id = ${DEFAULT_OWNER_ID}
            ORDER BY created_at DESC LIMIT ${safeLimit}`,
      ]);
      return rows.map((r) => ({
        id: r.event_id,
        kind: r.kind,
        title: r.title,
        detail: r.detail,
        level: r.level,
        createdAt: Number(r.created_at),
      }));
    }
    return memory.logs.slice(0, safeLimit);
  }

  return {
    init,
    getInfo,
    getAuthConfig,
    claimAuthConfig,
    createSession,
    getSessionByTokenHash,
    getSessionById,
    listSessions,
    touchSession,
    revokeSessionById,
    revokeSessionByTokenHash,
    getWorkspace,
    saveWorkspace,
    importLegacyWorkspace,
    getBotLock,
    applyBotAction,
    recordBotTick,
    appendLog,
    listLogs,
  };
}
