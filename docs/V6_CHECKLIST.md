# NEXO Trade AI — V6 paper-only acceptance checklist
Status: isolated candidate. No real orders. Do not merge or enable Cloud on production until independent review and verified owner authentication.

## 01. BOT Engine & Database
- Existing app uses Bitget public quotes and paper execution; target reached does not stop BOT; risk/stale-price/losing-streak stops remain.
- Candidate: authenticated owner-scoped state (cash, current positions, journal), atomic exclusive 30-second lease, CAS revision, explicit import, safe read-only secondary device, recovery without automatic start. No automatic overwrite of device data. Closes/SL/TP are browser simulation; when the browser stops or lease expires, there is no continuing background enforcement.
- Candidate requires isolated Neon branch, non-owner least-privilege runtime role, verified auth schema and actual two-device E2E before activation. RLS/CAS tested against local PostgreSQL (PGlite), not the actual Neon production database.
- Pending: independent durable server paper runner (single fenced worker, idempotent orders, reconciliation on crash, durable checkpoints, retry/reconnect, mark freshness, actual funding history, safety scheduler). Never run browser and server engines concurrently. Candidate also displays specific unmet EMA/price/Supertrend/MACD/RSI conditions and risk/cooldown wait reason within the existing panel. Server worker heartbeat remains pending.
- V6.0.2 extracts pure shared entry/exit arithmetic and existing position TP/SL, recovery, time limit, early exit, and trailing decisions into public/paper-execution.js; browser uses these rules. Partial TP checkpoints now record quantity and new stage/stop together. The same module can be imported by a future Node runner; it is not a running server worker. Tests include stopped-entry browser protection, both sides, three TP stages, and immutable decision inputs.
- V6.0.3 adds a deterministic offline paper runner that uses shared indicators, entry sizing, fills and position protection. Explicit arming is required; new entries stop on stale/missing data, candle gaps, loss limit, journal capacity, or 48-hour expiry; re-authentication alone does not arm it and existing protection can be evaluated with fresh quotes after expiry. Additive SQL 004 defines mutually exclusive browser/worker mode; worker commit atomically writes snapshot, controls and dedup outbox using the same lease and revision fencing. Handoff/rollback only when flat, stopped and lease released; tests run on local PostgreSQL-compatible PGlite. No deployed worker process, scheduler, market feed, authenticated command endpoint, external DB migration or outbox sender yet. Funding/slippage and real exchange precision remain unaudited.
- A 24/7 claim requires independent server runtime and failure injection; an open tab is not 24/7.

## 02. Chart & market analysis
- Production patch ece6fcb: all numeric axes right-aligned five pixels from the edge, keeping chart geometry.
- Candidate: live Bitget public order book (20 levels each side, eight nearest visible in collapsible overlay near price axis); displayed size in base coin, notional bid/ask ratio, relative large level >=3x median. Order book liquidity is resting, can disappear, and is not an entry signal.
- Candidate: latest 100 public fills within 120 seconds, buy/sell notional and sample delta, dedup and stale guard. Candidate V6.0.1 also accumulates signed notional from real public taker-trade WebSocket updates in a single observed segment; duplicate IDs are rejected, conflicting data and disconnects reset the segment. CVD starts from zero on each reconnect or pair switch; not market-wide/day CVD, no historical gap reconstruction. Continuous cross-reconnect CVD still requires reconciled feed and known sequence integrity. No synthetic market data.
- Candidate: per-position entry P/L+ROE labels. V6.0.3 adds right-axis cursor price and signed percent relative to fresh live last price, including blank plot space, plus current-price marker and candle-close countdown. Live marker is up/down colored relative to the last closed candle; arrows indicate price outside visible scale. Countdown uses quote bucket and local clock (no exchange clock-offset calibration); stale price is hidden, hover percent unavailable. Collision handling verified in Chromium at 390×844, 430×932, 1280×800 using explicitly test-only fixtures; physical iPhone still pending.

## 03. Interface and identity
- Interim N mark and PWA 192/512 icons, compact light/dark toggle (chart stays dark for contrast).
- Pending full original avatar/16:9 thumbnail, full VI/EN translations of dynamic labels and events (no mixed-language claim), explicit real iPhone and desktop visual review. Do not claim all complete.

## 04. iPhone notifications
- Candidate: installable web manifest, no-cache push service worker, owner-scoped subscriptions, allowlisted HTTPS push endpoints, event fingerprint dedup, no replay of imported history.
- Web Push candidate attempts open/close/TP/SL notifications on new cloud journal writes without price or account balance on lockscreen. Actual delivery not proven; VAPID and device consent required. Dedup provides at-most-once attempts, not guaranteed receipt; bounded recent event delivery.
- V6.0.3: worker mode atomic, deduplicated outbox persistence and message kinds for 36/47/48 hours, manual TP/SL, and daily report; previous-day ICT realized cash summary has explicit complete-coverage gate. Delivery/retry sender, durable daily-coverage tracking, actual scheduled report, connection alerts and authenticated PWA delivery on installed iPhone remain pending. No timed alert claim while tab is closed.

## 05. Audit and go-live
- CI workflow on candidate branch runs npm ci, test, and build.
- Candidate reports fees recorded, realized P/L, realized-cash drawdown, count and distinct days with events (not continuous days or full mark-to-market drawdown). Paper default UI leverage lowered from 30x to 3x **only for testing**, not a recommendation or a claim of safety; existing position configurations unchanged.
- V6.0.2 adds bounded pure research calculations for weighted depth fills (reject missing, invalid or stale depth without fabricating liquidity) and signed funding cash changes from an explicitly supplied settled position value and rate. Browser paper execution still uses top-of-book quotes plus configured fees; depth fills and funding are **not** applied to live paper balances yet. Need audited historical settlement events, sizing/precision/rounding, idempotent funding ledger, and replay.
- Funding, spread, slippage, maintenance-margin tiers, liquidation, fills/depth impact and exact parity with exchange require audited historical data and engine replay; do not invent values. Execute 30–60 days across regimes, measure net P/L, drawdown, consecutive losses, fees/funding and false signals. Kei independent review then TIM explicit approval. Real trading remains OFF; no automatic enablement.

## 06. Login and security
- Owner-only managed Neon Auth pilot: JWT EdDSA issuer/audience signature + verified owner UID, validated user/session from server DB, exactly one control lease. No secrets in client. Pilot requires both NEXO_CLOUD_ENABLED and NEXO_CLOUD_PILOT.
- **Not release ready:** Managed Better Auth pilot only supports existing verified owner email/password here, not the requested Google + enforced 2FA. Evaluate self-managed Better Auth or approved IdP with Google and enforced MFA; require actual verified MFA before permitting app access. No production identity provisioning or secret changes yet. Full mandatory login, Super Admin management UI, audit trails, device revocation and actual cross-device tests pending.
- Never store exchange secrets in browser, DB snapshot or GitHub. Future exchange API credentials server-only, withdrawals OFF and IP restrictions if available. No private API keys needed for this paper candidate.

## 07. 48-hour safety
- Pilot checks last active verified identity session creation time in DB and rejects read/write/lease after 48h; normal JWT renewal and heartbeat do not extend the deadline. User must explicitly reauthenticate, and explicitly start BOT.
- Pure policy classifies 36h reminder, 47h warning, 48h lock; actual reminder scheduling and durable notification dedup pending server runner. Race/boundary tests included.
- Final server engine must stop opening new trades at 48h, **not** cancel protective TP/SL or forcibly close existing positions. Protection must run server-side or on exchange independently of app/login. Pilot freezes paper execution on lost lease/reauth and preserves state: it does not yet meet this requirement. Keep real orders OFF.

## One-time setup (after review)
1. Verify Neon project NEXO-TRADE-AI and approved test branch, free quota, backup and migration owner; use Managed Auth only for isolated pilot.
2. Confirm exact managed auth schema fields and provision verified owner; use a dedicated NOBYPASSRLS runtime role with only named table/column grants. Apply SQL 002/003/004 on test branch; check isolation, expiry, concurrency and replay safety. No destructive migration.
3. Configure preview environment, test login, real device access and logout, second device read-only, lease expiry, import, refresh, conflicts and stale network. Never set production NEXO_CLOUD_ENABLED until acceptance. For final Google/MFA, verify provider and revise identity path before launch.
4. Set VAPID keys privately only if authorized. Test installed PWA iPhone with user consent. No cost or background runtime setup without plan/approval.
5. Confirm CI, deployment SHA and actual browser behavior; retain rollback main. Start paper-only evidence period.

## Code First — Services Last
Complete and review adapters, schemas, server-only runtime, migration dry runs and tests before provisioning. V6.0.3 requires migration 004 before cloud candidate access; an un-migrated cloud stays blocked. No production activation or automatic worker handoff.
Manual setup only after code acceptance (TIM + Bro):
- Neon: confirm intended isolated test branch, backup and least-privilege role; apply reviewed migrations after approval.
- Identity: choose and configure Google OAuth plus enforceable 2FA, register exact callback URLs and verified TIM owner identity. No weaker login path for final release.
- Background worker: select an appropriate continuously running host, confirm free/paid limits before provisioning; disable browser mutations before enabling a worker.
- Vercel: configure secret values in the test environment manually; keep production flags false; never paste secret values into chat or commit them.
- Web Push: generate VAPID server-side, install PWA on iPhone, TIM grants notification consent, verify delivery and dedup on physical device.
- Bitget: public data requires no private key in paper mode; do not create or connect trade credentials until separate live-trading acceptance and explicit owner approval. No withdrawal permission.
