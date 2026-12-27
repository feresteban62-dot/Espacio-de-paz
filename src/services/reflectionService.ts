import type {
  ConversationTurn,
  ReflectionData,
  ReflectionSource,
  VerifiedReflection,
  VerseUnderstandContext,
} from '../types/reflection';
import { getBibleBook, getBibleIndex } from './bibleService';
import { selectLocalFallback } from './fallbackService';
import { validateAndResolveReferences } from './referenceValidator';
import {
  DAILY_AI_LIMIT,
  getCachedUnderstand,
  getDailyAiUsage,
  incrementDailyAiUsage,
  saveCachedUnderstand,
} from './storage';

export const MAX_MESSAGE_LENGTH = 900;
export const MAX_FOLLOW_UPS = 3;
export const CLIENT_TIMEOUT_MS = 24_000;

export interface ReflectionOutcome {
  kind: 'success' | 'validation_error' | 'daily_limit';
  result?: VerifiedReflection;
  errorMessage?: string;
  limitInfo?: { used: number; limit: number };
}

interface ApiReflectResponse {
  ok?: boolean;
  source?: ReflectionSource;
  data?: ReflectionData;
  fallback?: boolean;
  reason?: string;
  error?: string;
  debugError?: string;
}

function isClientDebugMode(): boolean {
  if (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const val = new URLSearchParams(window.location.search).get('debug');
    return val === '1' || val === 'true';
  }
  return false;
}

function buildVerseStudyPrompt(verseCtx: VerseUnderstandContext): string {
  return `Quiero entender el contexto, el significado y una aplicación sencilla de ${verseCtx.reference} (código ${verseCtx.bookId}, capítulo ${verseCtx.chapter}, versículo ${verseCtx.verse}).`;
}

function summarizeTurnForHistory(turn: ConversationTurn): { user: string; assistant: string } {
  const refs = turn.result.verifiedVerses.map((v) => v.reference).join(', ');
  const summaryParts = [
    turn.result.greeting,
    refs ? `Referencias: ${refs}.` : '',
    turn.result.reflection.slice(0, 420),
  ].filter(Boolean);

  return {
    user: turn.userMessage.slice(0, MAX_MESSAGE_LENGTH),
    assistant: summaryParts.join(' ').slice(0, 720),
  };
}

async function resolveFallbackResult(
  userMessage: string,
  _reason: string,
  verseContext?: VerseUnderstandContext,
  debugError?: string
): Promise<VerifiedReflection> {
  const { id, entry } = selectLocalFallback(userMessage, verseContext);
  const verifiedVerses = await validateAndResolveReferences(entry.references, {
    getIndex: getBibleIndex,
    getBook: getBibleBook,
  });

  return {
    intent: entry.intent,
    greeting: entry.greeting,
    verifiedVerses,
    reflection: entry.reflection,
    practicalStep: entry.practicalStep,
    outline: entry.outline,
    optionalPrayer: entry.optionalPrayer,
    whatsappSummary: entry.whatsappSummary,
    source: 'fallback',
    fallbackId: id,
    ...(debugError ? { debugError } : {}),
  };
}

/**
 * Envía una consulta de reflexión o "Entender versículo" al backend serverless `/api/reflect`,
 * verifica literalmente cada cita contra `spaonbv` (con soporte de rangos combinados),
 * respeta el límite amable de 8 consultas nuevas por día y cae suavemente al respaldo local
 * sin mostrar pantallas de error técnico.
 */
export async function requestReflection(params: {
  message?: string;
  history?: ConversationTurn[];
  verseContext?: VerseUnderstandContext;
  isFollowUp?: boolean;
}): Promise<ReflectionOutcome> {
  const { history = [], verseContext, isFollowUp = false } = params;
  const rawMessage = verseContext
    ? buildVerseStudyPrompt(verseContext)
    : (params.message ?? '').trim();

  if (!rawMessage) {
    return {
      kind: 'validation_error',
      errorMessage: 'Escribe unas líneas sobre cómo te sientes o lo que deseas preguntar.',
    };
  }

  if (rawMessage.length > MAX_MESSAGE_LENGTH) {
    return {
      kind: 'validation_error',
      errorMessage: `Tu mensaje supera el límite de ${MAX_MESSAGE_LENGTH} caracteres. Por favor resúmelo un poco.`,
    };
  }

  // 1. Caché local para "Entender" (evita llamadas repetidas para el mismo versículo)
  if (verseContext && !isFollowUp) {
    const cached = getCachedUnderstand(
      verseContext.bookId,
      verseContext.chapter,
      verseContext.verse
    );
    if (cached) {
      return { kind: 'success', result: cached };
    }
  }

  // 2. Límite amable de 8 consultas nuevas con IA por día por dispositivo/sesión
  if (!isFollowUp) {
    const quota = getDailyAiUsage();
    if (quota.used >= DAILY_AI_LIMIT) {
      return {
        kind: 'daily_limit',
        limitInfo: { used: quota.used, limit: quota.limit },
      };
    }
  }

  // 3. Llamada segura al backend serverless `/api/reflect`
  const debugMode = isClientDebugMode();
  const historyPayload = history.slice(-MAX_FOLLOW_UPS).map(summarizeTurnForHistory);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  try {
    const res = await fetch(debugMode ? '/api/reflect?debug=1' : '/api/reflect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: rawMessage,
        history: historyPayload,
        ...(debugMode ? { debug: true } : {}),
      }),
      signal: controller.signal,
    });

    if (res.status === 400) {
      const errJson = (await res.json().catch(() => ({}))) as ApiReflectResponse;
      return {
        kind: 'validation_error',
        errorMessage: errJson.error || 'Revisa tu mensaje e inténtalo de nuevo.',
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      // Ej. entorno local `vite dev` sin servidor de funciones Vercel
      const fallbackResult = await resolveFallbackResult(
        rawMessage,
        'no_providers_configured',
        verseContext,
        debugMode ? `HTTP ${res.status} sin JSON (¿servidor local sin /api/reflect?)` : undefined
      );
      return { kind: 'success', result: fallbackResult };
    }

    const json = (await res.json()) as ApiReflectResponse;

    if (json.ok && json.data && (json.source === 'primary' || json.source === 'backup')) {
      const refsToVerify =
        json.data.intent === 'fuera_de_tema'
          ? []
          : json.data.references;

      let verifiedVerses = await validateAndResolveReferences(refsToVerify, {
        getIndex: getBibleIndex,
        getBook: getBibleBook,
      });

      // Si el usuario pidió "Entender" un versículo y la IA olvidó listarlo en references,
      // aseguramos mostrar el versículo literal auditado desde spaonbv.
      if (verseContext && verifiedVerses.length === 0 && json.data.intent !== 'fuera_de_tema') {
        const fallbackStudy = await resolveFallbackResult(rawMessage, 'verse_context', verseContext);
        verifiedVerses = fallbackStudy.verifiedVerses;
      }

      const verifiedResult: VerifiedReflection = {
        intent: json.data.intent,
        ...(json.data.tone ? { tone: json.data.tone } : {}),
        greeting: json.data.greeting,
        verifiedVerses,
        reflection: json.data.reflection,
        practicalStep: json.data.practicalStep,
        outline: json.data.outline,
        optionalPrayer: json.data.optionalPrayer,
        whatsappSummary: json.data.whatsappSummary,
        source: json.source,
        ...(debugMode && json.debugError ? { debugError: json.debugError } : {}),
      };

      if (!isFollowUp) {
        incrementDailyAiUsage();
      }

      if (verseContext && !isFollowUp) {
        saveCachedUnderstand(
          verseContext.bookId,
          verseContext.chapter,
          verseContext.verse,
          verifiedResult
        );
      }

      return { kind: 'success', result: verifiedResult };
    }

    // Respaldo limpio solicitado por el servidor (sin claves, saturado o rate limit)
    const fallbackResult = await resolveFallbackResult(
      rawMessage,
      json.reason || 'providers_unavailable',
      verseContext,
      debugMode ? json.debugError || json.reason || `HTTP ${res.status}` : undefined
    );
    return { kind: 'success', result: fallbackResult };
  } catch (err) {
    // Error de red o timeout > 24s: caída serena al respaldo curado local
    const netDetail =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Timeout cliente (${CLIENT_TIMEOUT_MS}ms)`
          : err.message
        : 'Error de red';
    const fallbackResult = await resolveFallbackResult(
      rawMessage,
      'network_unavailable',
      verseContext,
      debugMode ? netDetail : undefined
    );
    return { kind: 'success', result: fallbackResult };
  } finally {
    window.clearTimeout(timer);
  }
}
