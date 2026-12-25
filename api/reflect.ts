import {
  executeReflectionRequest,
  InMemoryRateLimiter,
} from './lib/reflectCore.js';

interface VercelRequestLike {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface VercelResponseLike {
  status: (code: number) => VercelResponseLike;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

// Protección básica en memoria por instancia serverless (mejor esfuerzo).
// 100 req / 10 min por IP permite que una reunión o parroquia entera use el mismo Wi-Fi con QR.
const rateLimiter = new InMemoryRateLimiter(100, 10 * 60 * 1000);

function getClientIp(req: VercelRequestLike): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isDebugRequested(req: VercelRequestLike, parsedBody: unknown): boolean {
  if (req.query?.debug === '1' || req.query?.debug === 'true') return true;
  if (typeof req.url === 'string' && /[?&]debug=(1|true)(?:&|$)/i.test(req.url)) return true;
  if (parsedBody && typeof parsedBody === 'object' && (parsedBody as { debug?: unknown }).debug === true) {
    return true;
  }
  return false;
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Método no permitido.' });
    return;
  }

  let parsedBody: unknown = req.body;
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      res.status(400).json({ ok: false, error: 'Formato JSON inválido.' });
      return;
    }
  }

  const debug = isDebugRequested(req, parsedBody);

  // Rate limiting básico por IP en memoria (nunca se registran los mensajes del usuario)
  const ip = getClientIp(req);
  const limit = rateLimiter.check(ip);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    console.error(`[api/reflect] rate_limited (retryAfter=${limit.retryAfterSec}s)`);
    res.status(429).json({
      ok: true,
      source: 'fallback',
      fallback: true,
      reason: 'rate_limited',
      ...(debug ? { debugError: `rate_limited (reintentar en ${limit.retryAfterSec}s)` } : {}),
    });
    return;
  }

  const runtimeEnv =
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

  const result = await executeReflectionRequest(parsedBody, {
    env: runtimeEnv,
    debug,
  });

  res.status(result.status).json(result);
}
