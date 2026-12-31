export function sendJson(res, status, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(payload);
}

export function getAction(req, fallback = '') {
  const fromQuery = req?.query?.action;
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim().toLowerCase();
  if (req?.url) {
    try {
      const u = new URL(req.url, 'http://localhost');
      const a = u.searchParams.get('action');
      if (a && a.trim()) return a.trim().toLowerCase();
    } catch {}
  }
  return String(req?.body?.action || fallback || '').trim().toLowerCase();
}

export async function readJsonBody(req) {
  if (req?.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req?.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return {};
}
