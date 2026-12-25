import { InMemoryRateLimiter } from './lib/reflectCore.js';
import { executeTtsRequest, InMemoryTtsCache, resolveTtsConfig } from './lib/ttsCore.js';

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
  send?: (body: unknown) => void;
  end?: (body?: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

// Protección en memoria por instancia serverless compatible con Wi-Fi compartido en iglesias.
const rateLimiter = new InMemoryRateLimiter(100, 10 * 60 * 1000);
// Caché LRU en memoria por hash del texto para evitar llamadas repetidas al proveedor TTS.
const ttsCache = new InMemoryTtsCache(48, 12 * 1024 * 1024);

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

function isStatusQuery(req: VercelRequestLike): boolean {
  if (req.query?.status === '1') return true;
  if (typeof req.url === 'string' && req.url.includes('status=1')) return true;
  return false;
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

  const runtimeEnv =
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

  // Permitir consulta silenciosa de disponibilidad (GET /api/tts?status=1)
  if (req.method === 'GET' && isStatusQuery(req)) {
    const cfg = resolveTtsConfig(runtimeEnv);
    res.status(200).json({ ok: true, available: cfg !== null });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, GET');
    res.status(405).json({ ok: false, error: 'Método no permitido.' });
    return;
  }

  const ip = getClientIp(req);
  const limit = rateLimiter.check(ip);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      ok: true,
      available: false,
      reason: 'rate_limited',
    });
    return;
  }

  let parsedBody: unknown = req.body;
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      res.status(400).json({ ok: false, available: false, error: 'Formato JSON inválido.' });
      return;
    }
  }

  const debug = isDebugRequested(req, parsedBody);
  const result = await executeTtsRequest(parsedBody, {
    env: runtimeEnv,
    cache: ttsCache,
    debug,
  });

  if (result.ok && result.available && result.audioBuffer) {
    res.setHeader('Content-Type', result.contentType || 'audio/mpeg');
    res.setHeader('Content-Length', String(result.audioBuffer.byteLength));
    const nodeBufferCtor = (
      globalThis as { Buffer?: { from: (data: Uint8Array) => Uint8Array } }
    ).Buffer;
    const nodeBuf = nodeBufferCtor
      ? nodeBufferCtor.from(result.audioBuffer)
      : result.audioBuffer;
    res.status(200);
    if (typeof res.send === 'function') {
      res.send(nodeBuf);
    } else if (typeof res.end === 'function') {
      res.end(nodeBuf);
    }
    return;
  }

  res.status(result.status).json({
    ok: result.ok,
    available: result.available,
    reason: result.reason,
    error: result.error,
    ...(debug && result.debugError ? { debugError: result.debugError } : {}),
  });
}
