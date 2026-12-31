import { ALLOWED_FRAMES, ALLOWED_SYMBOLS, FRAME_MS } from './constants.js';

const BITGET_BASE = 'https://api.bitget.com';

export async function fetchPublicSnapshot(symbol = 'ZECUSDT', frame = '15m', minBars = 220) {
  const safeSymbol = ALLOWED_SYMBOLS.includes(symbol) ? symbol : 'ZECUSDT';
  const safeFrame = ALLOWED_FRAMES.includes(frame) ? frame : '15m';
  const ms = FRAME_MS[safeFrame];
  const now = Date.now();

  const tickerUrl = new URL('/api/v3/market/tickers', BITGET_BASE);
  tickerUrl.searchParams.set('category', 'USDT-FUTURES');
  tickerUrl.searchParams.set('symbol', safeSymbol);

  const tickerRes = await fetch(tickerUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!tickerRes.ok) throw new Error(`Bitget ticker HTTP ${tickerRes.status}`);
  const tickerJson = await tickerRes.json();
  const t = Array.isArray(tickerJson.data)
    ? tickerJson.data.find((x) => x.symbol === safeSymbol)
    : null;
  if (tickerJson.code !== '00000' || !t) {
    throw new Error('Bitget ticker không hợp lệ');
  }

  const quote = {
    symbol: safeSymbol,
    p: Number(t.lastPrice ?? t.lastPr),
    b: Number(t.bid1Price ?? t.bidPr),
    a: Number(t.ask1Price ?? t.askPr),
    mark: Number(t.markPrice),
    funding: Number(t.fundingRate),
    ts: Number(t.ts ?? tickerJson.requestTime ?? now),
    transport: 'SERVER_REST',
  };
  if (![quote.p, quote.b, quote.a, quote.ts].every(Number.isFinite) || quote.p <= 0 || quote.b <= 0 || quote.a < quote.b) {
    throw new Error('Báo giá Bitget không hợp lệ');
  }

  let end = Math.floor(now / ms) * ms;
  const merged = new Map();
  const pages = Math.min(4, Math.ceil(minBars / 100));
  for (let page = 0; page < pages; page++) {
    const candleUrl = new URL('/api/v3/market/history-candles', BITGET_BASE);
    candleUrl.searchParams.set('category', 'USDT-FUTURES');
    candleUrl.searchParams.set('symbol', safeSymbol);
    candleUrl.searchParams.set('interval', safeFrame);
    candleUrl.searchParams.set('endTime', String(end));
    candleUrl.searchParams.set('limit', '100');
    candleUrl.searchParams.set('type', 'market');
    const cRes = await fetch(candleUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!cRes.ok) throw new Error(`Bitget candles HTTP ${cRes.status}`);
    const cJson = await cRes.json();
    if (cJson.code !== '00000' || !Array.isArray(cJson.data)) {
      if (page === 0) throw new Error('Bitget không trả dữ liệu nến');
      break;
    }
    const batch = cJson.data
      .map((x) => ({
        t: Number(x[0]),
        o: Number(x[1]),
        h: Number(x[2]),
        l: Number(x[3]),
        c: Number(x[4]),
        v: Number.isFinite(Number(x[5])) ? Number(x[5]) : null,
      }))
      .filter((x) => x.t + ms <= now && x.t < end);
    if (!batch.length) break;
    for (const bar of batch) merged.set(bar.t, bar);
    const next = Math.min(...batch.map((x) => x.t));
    if (next >= end) break;
    end = next;
  }

  const sorted = [...merged.values()].sort((a, b) => a.t - b.t);
  const bars = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const x = sorted[i];
    if (
      ![x.t, x.o, x.h, x.l, x.c].every(Number.isFinite) ||
      x.l <= 0 ||
      x.h < Math.max(x.o, x.c) ||
      x.l > Math.min(x.o, x.c) ||
      (bars.length && bars[0].t - x.t !== ms)
    ) {
      break;
    }
    bars.unshift(x);
  }

  return { symbol: safeSymbol, frame: safeFrame, ms, quote, bars };
}
