import { neon } from '@neondatabase/serverless';
import { APP_VERSION, PAPER_ONLY, LIVE_TRADING_ENABLED } from './_lib/constants.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false });
  }
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({
      ok: false,
      database: 'not_configured',
      version: APP_VERSION,
      paperOnly: PAPER_ONLY,
      liveTradingEnabled: LIVE_TRADING_ENABLED,
    });
  }
  try {
    const sql = neon(process.env.DATABASE_URL);
    await sql`SELECT 1 AS ok`;
    return res.status(200).json({
      ok: true,
      database: 'connected',
      version: APP_VERSION,
      paperOnly: PAPER_ONLY,
      liveTradingEnabled: LIVE_TRADING_ENABLED,
    });
  } catch {
    return res.status(503).json({
      ok: false,
      database: 'unavailable',
      version: APP_VERSION,
      paperOnly: PAPER_ONLY,
      liveTradingEnabled: LIVE_TRADING_ENABLED,
    });
  }
}
