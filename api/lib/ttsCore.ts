export const MAX_TTS_TEXT_LENGTH = 1600;
export const TTS_TIMEOUT_MS = 16_000;

export type TtsProviderKind = 'openai_compatible' | 'gemini';

export interface TtsConfig {
  provider: TtsProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  voice: string;
}

export interface TtsAudioResult {
  ok: boolean;
  available: boolean;
  status: number;
  audioBuffer?: Uint8Array;
  contentType?: string;
  cached?: boolean;
  error?: string;
  reason?: string;
  debugError?: string;
}

interface TtsCacheEntry {
  audioBuffer: Uint8Array;
  contentType: string;
}

/**
 * Hash determinístico FNV-1a (64-bit combinado en dos 32-bit) para indexar respuestas TTS
 * en memoria sin almacenar el texto original del usuario como clave.
 */
export function computeTtsCacheHash(cfg: Pick<TtsConfig, 'provider' | 'model' | 'voice'>, text: string): string {
  const input = `${cfg.provider}|${cfg.model}|${cfg.voice}|${text.replace(/\s+/g, ' ').trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${input.length}`;
}

/**
 * Caché LRU acotada en memoria por instancia serverless (máx. 48 audios / ~12 MB)
 * para evitar repetir llamadas al proveedor TTS y cuidar la cuota.
 */
export class InMemoryTtsCache {
  private readonly store = new Map<string, TtsCacheEntry>();
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;
  private totalBytes = 0;

  constructor(maxEntries = 48, maxTotalBytes = 12 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxTotalBytes = maxTotalBytes;
  }

  get(hash: string): TtsCacheEntry | null {
    const entry = this.store.get(hash);
    if (!entry) return null;
    // Refrescar orden LRU
    this.store.delete(hash);
    this.store.set(hash, entry);
    return entry;
  }

  set(hash: string, entry: TtsCacheEntry): void {
    const size = entry.audioBuffer.byteLength;
    if (size === 0 || size > this.maxTotalBytes) return;

    const prev = this.store.get(hash);
    if (prev) {
      this.totalBytes -= prev.audioBuffer.byteLength;
      this.store.delete(hash);
    }

    while (
      this.store.size >= this.maxEntries ||
      (this.totalBytes + size > this.maxTotalBytes && this.store.size > 0)
    ) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.store.get(oldestKey);
      if (oldest) this.totalBytes -= oldest.audioBuffer.byteLength;
      this.store.delete(oldestKey);
    }

    this.store.set(hash, entry);
    this.totalBytes += size;
  }

  get size(): number {
    return this.store.size;
  }
}

function resolveReusableGeminiKey(env: Record<string, string | undefined>): string {
  const primaryBase = (env.PRIMARY_API_BASE_URL || '').trim().toLowerCase();
  const primaryKey = (env.PRIMARY_API_KEY || '').trim();
  if (primaryKey && primaryBase.includes('generativelanguage.googleapis.com')) {
    return primaryKey;
  }
  const backupBase = (env.BACKUP_API_BASE_URL || '').trim().toLowerCase();
  const backupKey = (env.BACKUP_API_KEY || '').trim();
  if (backupKey && backupBase.includes('generativelanguage.googleapis.com')) {
    return backupKey;
  }
  return '';
}

/**
 * Lee la configuración TTS estrictamente desde variables de entorno.
 * Nunca fija claves ni modelos obsoletos hardcodeados.
 * Normaliza rutas comunes de Gemini (quita `/openai` y `models/`) y permite
 * reutilizar la clave de Gemini ya configurada si se define `TTS_MODEL` para Gemini.
 */
export function resolveTtsConfig(
  env: Record<string, string | undefined>
): TtsConfig | null {
  const rawProvider = (env.TTS_PROVIDER || '').trim().toLowerCase();
  let model = (env.TTS_MODEL || '').trim();
  const voice = (env.TTS_VOICE || '').trim();
  let baseUrl = (env.TTS_API_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!model) {
    return null;
  }

  const looksLikeGeminiModel = /^models\/gemini|^gemini/i.test(model);
  const provider: TtsProviderKind | null =
    rawProvider === 'openai_compatible' || rawProvider === 'gemini'
      ? rawProvider
      : baseUrl.includes('generativelanguage.googleapis.com') || looksLikeGeminiModel
        ? 'gemini'
        : baseUrl
          ? 'openai_compatible'
          : null;

  if (!provider) {
    return null;
  }

  let apiKey = (env.TTS_API_KEY || '').trim();
  if (!apiKey && provider === 'gemini') {
    apiKey = resolveReusableGeminiKey(env);
  }
  if (!apiKey) {
    return null;
  }

  if (provider === 'gemini') {
    if (model.startsWith('models/')) {
      model = model.slice('models/'.length);
    }
    if (!baseUrl) {
      baseUrl = 'https://generativelanguage.googleapis.com/v1beta';
    } else {
      // Evitar 404 si alguien pegó el endpoint compatible con OpenAI (.../v1beta/openai)
      baseUrl = baseUrl.replace(/\/openai(?:\/chat\/completions)?$/i, '');
    }
  } else if (!baseUrl) {
    return null;
  }

  return {
    provider,
    baseUrl,
    apiKey,
    model,
    voice,
  };
}

/**
 * Envuelve audio PCM lineal (audio/L16) devuelto por Gemini en una cabecera WAV estándar
 * para reproducción nativa en <audio> en cualquier navegador móvil o de escritorio.
 */
export function wrapPcm16AsWav(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const headerSize = 44;
  const totalSize = headerSize + pcmBytes.length;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      out[offset + i] = str.charCodeAt(i);
    }
  };

  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  writeAscii(0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.length, true);
  out.set(pcmBytes, headerSize);

  return out;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const nodeBuffer = (
    globalThis as { Buffer?: { from: (data: string, enc: string) => Uint8Array } }
  ).Buffer;
  if (nodeBuffer) {
    return new Uint8Array(nodeBuffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractShortTtsError(rawBody: string): string {
  const clean = rawBody.replace(/\s+/g, ' ').trim();
  if (!clean) return 'sin detalle';
  try {
    const parsed = JSON.parse(clean) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim().slice(0, 180);
    }
    if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
      return parsed.error.message.trim().slice(0, 180);
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim().slice(0, 180);
    }
  } catch {
    // Cuerpo no JSON
  }
  return clean.slice(0, 180);
}

interface SynthAttemptResult {
  audioBuffer?: Uint8Array;
  contentType?: string;
  errorDetail?: string;
}

async function synthesizeOpenAiCompatible(
  cfg: TtsConfig,
  text: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<SynthAttemptResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body: Record<string, unknown> = {
      model: cfg.model,
      input: text,
      response_format: 'mp3',
      speed: 0.94,
    };
    if (cfg.voice) {
      body.voice = cfg.voice;
    }

    const endpoint = cfg.baseUrl.endsWith('/audio/speech')
      ? cfg.baseUrl
      : `${cfg.baseUrl}/audio/speech`;

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      return { errorDetail: `HTTP ${res.status}: ${extractShortTtsError(rawErr)}` };
    }

    const arrBuf = await res.arrayBuffer();
    if (!arrBuf || arrBuf.byteLength === 0) {
      return { errorDetail: 'respuesta de audio vacía' };
    }

    const contentType = res.headers.get('content-type') || 'audio/mpeg';
    return {
      audioBuffer: new Uint8Array(arrBuf),
      contentType,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      errorDetail: isAbort
        ? `timeout tras ${timeoutMs}ms`
        : err instanceof Error
          ? err.message.slice(0, 160)
          : 'error de red',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGemini(
  cfg: TtsConfig,
  text: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<SynthAttemptResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const endpoint = `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const generationConfig: Record<string, unknown> = {
      responseModalities: ['AUDIO'],
    };
    if (cfg.voice) {
      generationConfig.speechConfig = {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: cfg.voice,
          },
        },
      };
    }

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Lee con voz serena, pausada, cálida y natural en español latinoamericano el siguiente texto sin añadir comentarios:\n\n${text}`,
              },
            ],
          },
        ],
        generationConfig,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      return { errorDetail: `HTTP ${res.status}: ${extractShortTtsError(rawErr)}` };
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };

    const inlineData = json?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
      ?.inlineData;
    if (!inlineData?.data) {
      return { errorDetail: 'respuesta Gemini sin pista de audio' };
    }

    const rawBytes = decodeBase64ToUint8Array(inlineData.data);
    const mime = (inlineData.mimeType || 'audio/mpeg').toLowerCase();

    if (mime.includes('l16') || mime.includes('pcm')) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
      return {
        audioBuffer: wrapPcm16AsWav(rawBytes, Number.isFinite(sampleRate) ? sampleRate : 24000, 1),
        contentType: 'audio/wav',
      };
    }

    return {
      audioBuffer: rawBytes,
      contentType: inlineData.mimeType || 'audio/mpeg',
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      errorDetail: isAbort
        ? `timeout tras ${timeoutMs}ms`
        : err instanceof Error
          ? err.message.slice(0, 160)
          : 'error de red',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Orquestador oficial de síntesis de voz neuronal en servidor.
 * Nunca registra en logs el texto recibido.
 */
export async function executeTtsRequest(
  body: unknown,
  options: {
    env: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    cache?: InMemoryTtsCache;
    debug?: boolean;
  }
): Promise<TtsAudioResult> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, available: false, status: 400, error: 'Solicitud inválida.' };
  }

  const reqObj = body as Record<string, unknown>;
  const includeDebug = Boolean(options.debug || reqObj.debug === true);
  const rawText = typeof reqObj.text === 'string' ? reqObj.text.trim() : '';

  if (!rawText) {
    return { ok: false, available: false, status: 400, error: 'Falta el texto para leer.' };
  }

  if (rawText.length > MAX_TTS_TEXT_LENGTH) {
    return {
      ok: false,
      available: false,
      status: 400,
      error: `El texto excede el máximo de ${MAX_TTS_TEXT_LENGTH} caracteres.`,
    };
  }

  const cfg = resolveTtsConfig(options.env);
  if (!cfg) {
    return {
      ok: true,
      available: false,
      status: 200,
      reason: 'tts_not_configured',
      ...(includeDebug
        ? { debugError: 'Falta configurar TTS_MODEL (y TTS_API_KEY / TTS_API_BASE_URL)' }
        : {}),
    };
  }

  const cacheHash = options.cache ? computeTtsCacheHash(cfg, rawText) : null;
  if (options.cache && cacheHash) {
    const hit = options.cache.get(cacheHash);
    if (hit) {
      return {
        ok: true,
        available: true,
        status: 200,
        audioBuffer: hit.audioBuffer,
        contentType: hit.contentType,
        cached: true,
      };
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? TTS_TIMEOUT_MS;

  const attempt =
    cfg.provider === 'gemini'
      ? await synthesizeGemini(cfg, rawText, fetchImpl, timeoutMs)
      : await synthesizeOpenAiCompatible(cfg, rawText, fetchImpl, timeoutMs);

  if (!attempt.audioBuffer || !attempt.contentType) {
    return {
      ok: true,
      available: false,
      status: 200,
      reason: 'tts_unavailable',
      ...(includeDebug && attempt.errorDetail
        ? { debugError: `${cfg.provider} (${cfg.model}): ${attempt.errorDetail}` }
        : {}),
    };
  }

  const entry = { audioBuffer: attempt.audioBuffer, contentType: attempt.contentType };
  if (options.cache && cacheHash) {
    options.cache.set(cacheHash, entry);
  }

  return {
    ok: true,
    available: true,
    status: 200,
    audioBuffer: entry.audioBuffer,
    contentType: entry.contentType,
    cached: false,
  };
}
