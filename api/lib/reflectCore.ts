import { SYSTEM_PROMPT } from '../prompts/system.js';

export const MAX_MESSAGE_LENGTH = 900;
export const MAX_HISTORY_TURNS = 3;
export const PRIMARY_TIMEOUT_MS = 8_000;
export const BACKUP_TIMEOUT_MS = 10_000;
export const MAX_COMPLETION_TOKENS = 1400;

export const VALID_INTENTS = [
  'consuelo',
  'gratitud',
  'estudio',
  'mensaje',
  'crisis',
  'fuera_de_tema',
] as const;

export type ReflectionIntent = (typeof VALID_INTENTS)[number];

export const VALID_TONES = [
  'paz',
  'fuerza',
  'gratitud',
  'amor',
  'guia',
  'general',
] as const;

export type ReflectionTone = (typeof VALID_TONES)[number];

export interface RawReference {
  bookId: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

export interface OutlinePoint {
  heading: string;
  detail: string;
}

export interface ReflectionOutline {
  title: string;
  hook: string;
  points: OutlinePoint[];
  closing: string;
}

export interface ReflectionPayload {
  intent: ReflectionIntent;
  tone?: ReflectionTone;
  greeting: string;
  references: RawReference[];
  reflection: string;
  practicalStep: string;
  outline: ReflectionOutline;
  optionalPrayer: string;
  whatsappSummary: string;
}

export interface HistoryTurn {
  user: string;
  assistant: string;
}

export interface ReflectRequestBody {
  message: string;
  history?: HistoryTurn[];
  debug?: boolean;
}

export interface ProviderConfig {
  id: 'primary' | 'backup';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ReflectEngineResult {
  ok: boolean;
  status: number;
  source: 'primary' | 'backup' | 'fallback';
  data?: ReflectionPayload;
  fallback?: boolean;
  reason?: string;
  error?: string;
  debugError?: string;
}

function normalizeProviderBaseUrl(rawBase: string): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  // Compatibilidad con Gemini: si alguien pegó .../v1beta sin /openai, lo completamos
  if (/^https:\/\/generativelanguage\.googleapis\.com\/v1beta$/i.test(trimmed)) {
    return `${trimmed}/openai`;
  }
  return trimmed;
}

function normalizeProviderModel(rawModel: string, baseUrl: string): string {
  const trimmed = rawModel.trim();
  // En el endpoint compatible con OpenAI de Gemini, el modelo no lleva prefijo "models/"
  if (baseUrl.includes('generativelanguage.googleapis.com') && trimmed.startsWith('models/')) {
    return trimmed.slice('models/'.length);
  }
  return trimmed;
}

/**
 * Extrae la configuración de proveedores estrictamente desde variables de entorno.
 * No existen nombres de modelos ni credenciales hardcodeadas como respaldo oculto.
 */
export function resolveConfiguredProviders(
  env: Record<string, string | undefined>
): ProviderConfig[] {
  const providers: ProviderConfig[] = [];

  const primaryKey = (env.PRIMARY_API_KEY || '').trim();
  const primaryBase = normalizeProviderBaseUrl(env.PRIMARY_API_BASE_URL || '');
  const primaryModel = normalizeProviderModel(env.PRIMARY_MODEL || '', primaryBase);
  if (primaryKey && primaryBase && primaryModel) {
    providers.push({
      id: 'primary',
      baseUrl: primaryBase,
      apiKey: primaryKey,
      model: primaryModel,
    });
  }

  const backupKey = (env.BACKUP_API_KEY || '').trim();
  const backupBase = normalizeProviderBaseUrl(env.BACKUP_API_BASE_URL || '');
  const backupModel = normalizeProviderModel(env.BACKUP_MODEL || '', backupBase);
  if (backupKey && backupBase && backupModel) {
    providers.push({
      id: 'backup',
      baseUrl: backupBase,
      apiKey: backupKey,
      model: backupModel,
    });
  }

  return providers;
}

/**
 * Sanitiza la respuesta textual de un LLM (quitando fences ```json ... ``` o texto exterior)
 * y valida rigurosamente el esquema JSON esperado.
 */
export function parseAndSanitizeReflectionJson(rawText: string): ReflectionPayload | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;

  let cleaned = rawText.trim();

  // Quitar bloques markdown ```json ... ``` o ``` ... ```
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  // Si aún hubiera texto antes o después del objeto JSON, aislar el primer objeto balanceado
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  cleaned = cleaned.slice(firstBrace, lastBrace + 1);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;

  const rawIntent = typeof obj.intent === 'string' ? obj.intent.trim().toLowerCase() : '';
  if (!VALID_INTENTS.includes(rawIntent as ReflectionIntent)) {
    return null;
  }
  const intent = rawIntent as ReflectionIntent;

  // Campo opcional "tone" acotado estrictamente a los 6 perfiles (si no viene o es inválido, se omite)
  let tone: ReflectionTone | undefined;
  if (typeof obj.tone === 'string') {
    const cleanTone = obj.tone
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (VALID_TONES.includes(cleanTone as ReflectionTone)) {
      tone = cleanTone as ReflectionTone;
    }
  }

  const greeting = typeof obj.greeting === 'string' ? obj.greeting.trim() : '';
  const reflection = typeof obj.reflection === 'string' ? obj.reflection.trim() : '';

  if (!greeting && !reflection) {
    return null;
  }

  const practicalStep = typeof obj.practicalStep === 'string' ? obj.practicalStep.trim() : '';
  const optionalPrayer = typeof obj.optionalPrayer === 'string' ? obj.optionalPrayer.trim() : '';
  const rawWhatsapp = typeof obj.whatsappSummary === 'string' ? obj.whatsappSummary.trim() : '';
  const whatsappSummary = rawWhatsapp.slice(0, 160);

  // Sanitizar referencias
  const references: RawReference[] = [];
  if (intent !== 'fuera_de_tema' && Array.isArray(obj.references)) {
    for (const entry of obj.references.slice(0, 6)) {
      if (!entry || typeof entry !== 'object') continue;
      const refObj = entry as Record<string, unknown>;
      const bookId = typeof refObj.bookId === 'string' ? refObj.bookId.trim() : '';
      const chapter = Number(refObj.chapter);
      const verseStart = Number(refObj.verseStart);
      const verseEnd =
        refObj.verseEnd === undefined || refObj.verseEnd === null
          ? verseStart
          : Number(refObj.verseEnd);

      if (
        bookId &&
        Number.isInteger(chapter) &&
        chapter >= 1 &&
        Number.isInteger(verseStart) &&
        verseStart >= 1 &&
        Number.isInteger(verseEnd) &&
        verseEnd >= 1
      ) {
        references.push({
          bookId,
          chapter,
          verseStart: Math.min(verseStart, verseEnd),
          verseEnd: Math.max(verseStart, verseEnd),
        });
      }
    }
  }

  // Sanitizar bosquejo
  const rawOutline =
    obj.outline && typeof obj.outline === 'object' && !Array.isArray(obj.outline)
      ? (obj.outline as Record<string, unknown>)
      : {};

  const points: OutlinePoint[] = [];
  if (Array.isArray(rawOutline.points)) {
    for (const pt of rawOutline.points.slice(0, 5)) {
      if (!pt || typeof pt !== 'object') continue;
      const pObj = pt as Record<string, unknown>;
      const heading = typeof pObj.heading === 'string' ? pObj.heading.trim() : '';
      const detail = typeof pObj.detail === 'string' ? pObj.detail.trim() : '';
      if (heading || detail) {
        points.push({ heading, detail });
      }
    }
  }

  const outline: ReflectionOutline = {
    title: typeof rawOutline.title === 'string' ? rawOutline.title.trim() : '',
    hook: typeof rawOutline.hook === 'string' ? rawOutline.hook.trim() : '',
    points,
    closing: typeof rawOutline.closing === 'string' ? rawOutline.closing.trim() : '',
  };

  return {
    intent,
    ...(tone ? { tone } : {}),
    greeting,
    references,
    reflection,
    practicalStep,
    outline,
    optionalPrayer,
    whatsappSummary,
  };
}

/**
 * Sanea el historial de repreguntas (máximo 3 turnos previos, longitud acotada,
 * solo roles user/assistant — nunca permite inyectar rol system).
 */
export function sanitizeHistory(rawHistory: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(rawHistory)) return [];
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  const boundedTurns = rawHistory.slice(-MAX_HISTORY_TURNS);
  for (const turn of boundedTurns) {
    if (!turn || typeof turn !== 'object') continue;
    const t = turn as Record<string, unknown>;
    const userMsg = typeof t.user === 'string' ? t.user.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
    const assistantMsg = typeof t.assistant === 'string' ? t.assistant.trim().slice(0, 750) : '';
    if (userMsg) {
      messages.push({ role: 'user', content: userMsg });
    }
    if (assistantMsg) {
      messages.push({ role: 'assistant', content: assistantMsg });
    }
  }

  return messages;
}

/**
 * Protección básica en memoria por IP y ventana temporal.
 * Nota: en entornos serverless (Vercel Functions) el estado en memoria vive solo
 * por instancia tibia; actúa como defensa de mejor esfuerzo contra ráfagas.
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(maxRequests = 24, windowMs = 10 * 60 * 1000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(ipKey: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(ipKey) || [];
    const recent = prev.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(ipKey, recent);
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    this.buckets.set(ipKey, recent);

    // Limpieza ligera si el mapa crece demasiado
    if (this.buckets.size > 2000) {
      for (const [key, timestamps] of this.buckets.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          this.buckets.delete(key);
        }
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  }
}

function extractShortProviderError(rawBody: string): string {
  const clean = rawBody.replace(/\s+/g, ' ').trim();
  if (!clean) return 'sin detalle';
  try {
    const parsed = JSON.parse(clean) as {
      error?: { message?: string; status?: string; code?: string | number } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim().slice(0, 220);
    }
    if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
      return parsed.error.message.trim().slice(0, 220);
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim().slice(0, 220);
    }
  } catch {
    // Cuerpo no JSON
  }
  return clean.slice(0, 220);
}

function extractMessageContent(message: { content?: unknown } | undefined): string {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('\n')
      .trim();
  }
  return '';
}

async function callSingleProvider(
  provider: ProviderConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<{ data: ReflectionPayload | null; errorDetail?: string }> {
  const endpoint = provider.baseUrl.endsWith('/chat/completions')
    ? provider.baseUrl
    : `${provider.baseUrl}/chat/completions`;

  async function executeRequest(useJsonResponseFormat: boolean): Promise<{
    ok: boolean;
    status: number;
    content: string;
    finishReason?: string;
    errorDetail?: string;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload: Record<string, unknown> = {
        model: provider.model,
        messages,
        temperature: 0.55,
        max_tokens: MAX_COMPLETION_TOKENS,
      };
      if (useJsonResponseFormat) {
        payload.response_format = { type: 'json_object' };
      }

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const rawErr = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          content: '',
          errorDetail: `HTTP ${res.status}: ${extractShortProviderError(rawErr)}`,
        };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }>;
      };
      const firstChoice = json?.choices?.[0];
      const content = extractMessageContent(firstChoice?.message);
      return {
        ok: true,
        status: res.status,
        content,
        finishReason: firstChoice?.finish_reason,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    let attempt = await executeRequest(true);
    // Si el proveedor rechaza explícitamente response_format con HTTP 400, reintentamos sin ese campo
    if (!attempt.ok && attempt.status === 400) {
      attempt = await executeRequest(false);
    }
    if (!attempt.ok) {
      const detail = `${provider.id} (${provider.model}): ${attempt.errorDetail || `HTTP ${attempt.status}`}`;
      console.error(`[api/reflect] ${detail}`);
      return { data: null, errorDetail: detail };
    }
    if (!attempt.content) {
      const detail = `${provider.id} (${provider.model}): respuesta vacía (finish_reason=${attempt.finishReason || 'unknown'})`;
      console.error(`[api/reflect] ${detail}`);
      return { data: null, errorDetail: detail };
    }

    const parsed = parseAndSanitizeReflectionJson(attempt.content);
    if (!parsed) {
      const detail = `${provider.id} (${provider.model}): JSON inválido o incompleto (finish_reason=${attempt.finishReason || 'unknown'})`;
      console.error(`[api/reflect] ${detail}`);
      return { data: null, errorDetail: detail };
    }
    return { data: parsed };
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError');
    const msg = isAbort
      ? `timeout tras ${timeoutMs}ms`
      : err instanceof Error
        ? err.message.slice(0, 180)
        : 'error de red';
    const detail = `${provider.id} (${provider.model}): ${msg}`;
    console.error(`[api/reflect] ${detail}`);
    return { data: null, errorDetail: detail };
  }
}

/**
 * Orquestador principal de reflexión con validación de longitud, soporte de historial corto,
 * proveedor dual con failover silencioso y respaldo limpio.
 * Registra únicamente metadatos de error del proveedor (jamás el texto del usuario).
 */
export async function executeReflectionRequest(
  body: unknown,
  options: {
    env: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    primaryTimeoutMs?: number;
    backupTimeoutMs?: number;
    debug?: boolean;
  }
): Promise<ReflectEngineResult> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      source: 'fallback',
      error: 'Solicitud inválida.',
    };
  }

  const reqObj = body as Record<string, unknown>;
  const includeDebug = Boolean(options.debug || reqObj.debug === true);
  const rawMessage = typeof reqObj.message === 'string' ? reqObj.message.trim() : '';

  if (!rawMessage) {
    return {
      ok: false,
      status: 400,
      source: 'fallback',
      error: 'Escribe unas líneas para poder acompañarte.',
    };
  }

  if (rawMessage.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      status: 400,
      source: 'fallback',
      error: `Tu mensaje supera el límite de ${MAX_MESSAGE_LENGTH} caracteres. Intenta resumirlo un poco.`,
    };
  }

  const providers = resolveConfiguredProviders(options.env);
  if (providers.length === 0) {
    const missing: string[] = [];
    if (!(options.env.PRIMARY_API_BASE_URL || '').trim()) missing.push('PRIMARY_API_BASE_URL');
    if (!(options.env.PRIMARY_API_KEY || '').trim()) missing.push('PRIMARY_API_KEY');
    if (!(options.env.PRIMARY_MODEL || '').trim()) missing.push('PRIMARY_MODEL');
    const detail = `Sin proveedores configurados (faltan: ${missing.join(', ') || 'variables PRIMARY_* o BACKUP_*'})`;
    console.error(`[api/reflect] ${detail}`);
    return {
      ok: true,
      status: 200,
      source: 'fallback',
      fallback: true,
      reason: 'no_providers_configured',
      ...(includeDebug ? { debugError: detail } : {}),
    };
  }

  const historyMessages = sanitizeHistory(reqObj.history);
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...historyMessages,
    { role: 'user', content: rawMessage },
  ];

  const fetchImpl = options.fetchImpl ?? fetch;
  const primaryTimeout = options.primaryTimeoutMs ?? options.timeoutMs ?? PRIMARY_TIMEOUT_MS;
  const backupTimeout = options.backupTimeoutMs ?? options.timeoutMs ?? BACKUP_TIMEOUT_MS;
  const hasExplicitTimeout =
    options.primaryTimeoutMs !== undefined ||
    options.backupTimeoutMs !== undefined ||
    options.timeoutMs !== undefined;

  const providerErrors: string[] = [];

  for (const provider of providers) {
    // Si solo hay un proveedor configurado (ej. Gemini como primary sin backup), darle hasta 18s
    const providerTimeout =
      providers.length === 1 && !hasExplicitTimeout
        ? Math.min(18_000, primaryTimeout + backupTimeout)
        : provider.id === 'primary'
          ? primaryTimeout
          : backupTimeout;

    const attempt = await callSingleProvider(provider, messages, fetchImpl, providerTimeout);
    if (attempt.data) {
      return {
        ok: true,
        status: 200,
        source: provider.id,
        data: attempt.data,
        ...(includeDebug && providerErrors.length > 0
          ? { debugError: providerErrors.join(' | ') }
          : {}),
      };
    }
    if (attempt.errorDetail) {
      providerErrors.push(attempt.errorDetail);
    }
  }

  // Todos los proveedores fallaron, se saturaron o excedieron el tiempo límite:
  // devolvemos señal limpia para respaldo curado local sin pantalla de error.
  return {
    ok: true,
    status: 200,
    source: 'fallback',
    fallback: true,
    reason: 'providers_unavailable',
    ...(includeDebug && providerErrors.length > 0
      ? { debugError: providerErrors.join(' | ') }
      : {}),
  };
}
