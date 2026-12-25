import { APP_CONFIG } from '../config/app.config.ts';
import {
  DAILY_TTS_LIMIT,
  getDailyTtsUsage,
  incrementDailyTtsUsage,
  loadPreferredVoiceURI,
  savePreferredVoiceURI,
} from './storage.ts';

/**
 * Motor modular de audio híbrido "Cero robots":
 *   Prioridad A (reflexiones personalizadas): Voz neuronal oficial (/api/tts) primero.
 *   Prioridad B (respaldo o sin nube): MP3 estáticos pregenerados (public/audio/manifest.json).
 *   Prioridad C (último recurso): Web Speech API SOLO con voces naturales de alta calidad.
 * Si ninguna capa ofrece una voz cálida real, el botón "Escuchar" se oculta con elegancia.
 */

export type AudioPlaybackState = 'idle' | 'loading' | 'playing' | 'paused';
export type AudioContentKind = 'personalized_reflection' | 'fallback_reflection' | 'bible_chapter';
export type AudioStrategy = 'cloud_tts' | 'static_mp3' | 'browser_natural' | 'none';

export interface AudioProgress {
  currentChunk: number;
  totalChunks: number;
  ratio: number;
}

export interface AudioCapabilities {
  cloudTtsAvailable: boolean;
  hasNaturalBrowserVoice: boolean;
  manifestLoaded: boolean;
}

export interface AudioVoiceOption {
  voiceURI: string;
  name: string;
  label: string;
  lang: string;
}

export interface AudioStatusSnapshot {
  state: AudioPlaybackState;
  activeDriver: 'html_audio' | 'web_speech' | null;
  playbackSource: 'cloud_tts' | 'static_mp3' | 'web_speech' | null;
  progress: AudioProgress;
  supportsPause: boolean;
  capabilities: AudioCapabilities;
  availableVoices: AudioVoiceOption[];
  selectedVoiceURI: string | null;
  lastDebugError: string | null;
}

export interface PlayAudioRequest {
  kind: AudioContentKind;
  segments: string[];
  fallbackId?: string;
}

export interface AudioReaderEngine {
  getSnapshot(): AudioStatusSnapshot;
  canPlay(kind: AudioContentKind, fallbackId?: string): boolean;
  subscribe(listener: (snapshot: AudioStatusSnapshot) => void): () => void;
  play(request: PlayAudioRequest): Promise<void>;
  pause(): void;
  resume(): void;
  stop(): void;
  setPreferredVoice(voiceURI: string | null): void;
}

export interface VoiceLike {
  name: string;
  lang: string;
  voiceURI?: string;
  localService?: boolean;
  default?: boolean;
}

interface AudioManifest {
  version?: number;
  reflections?: Record<string, string>;
}

const SPANISH_LOCALE_PRIORITY = ['es-ve', 'es-us', 'es-mx', 'es-419', 'es-es'];
export const DEFAULT_SPEECH_RATE = 0.93;
export const DEFAULT_SPEECH_PITCH = 0.96;
const DEFAULT_MAX_CHUNK_LENGTH = 175;
const MAX_CLOUD_TTS_CHARS = 1580;
export const CLOUD_TTS_FIRST_CHUNK_CHARS = 360;
export const CLOUD_TTS_NEXT_CHUNK_CHARS = 500;
const MAX_CLOUD_TTS_CHUNKS = 4;
export const CLOUD_TTS_FETCH_TIMEOUT_MS = 28_000;
// WAV silencioso mínimo de 1 muestra para desbloquear <audio> en iOS Safari dentro del gesto de usuario
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Recorta texto largo para /api/tts respetando el último límite de oración o palabra
 * para evitar cortes bruscos a mitad de palabra en la locución neuronal.
 */
export function truncateForCloudTts(raw: string, maxChars = MAX_CLOUD_TTS_CHARS): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSentence = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
    slice.lastIndexOf('… ')
  );
  if (lastSentence >= Math.floor(maxChars * 0.6)) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim();
}

/**
 * Divide una reflexión larga en bloques breves para TTS neural (especialmente Gemini):
 * - Primer bloque corto (<= 360 caracteres) para que el audio empiece rápido (~3–6 s).
 * - Bloques siguientes (<= 500 caracteres) que se prefetchean mientras suena el anterior.
 * - Respeta límites de oración/palabra y acota el máximo de bloques para cuidar la cuota.
 */
export function splitTextForCloudTts(
  input: string | string[],
  firstChunkMax = CLOUD_TTS_FIRST_CHUNK_CHARS,
  nextChunkMax = CLOUD_TTS_NEXT_CHUNK_CHARS,
  maxChunks = MAX_CLOUD_TTS_CHUNKS
): string[] {
  const combined = Array.isArray(input) ? input.join('\n\n') : input;
  const bounded = truncateForCloudTts(combined, MAX_CLOUD_TTS_CHARS);
  if (!bounded) return [];
  if (bounded.length <= firstChunkMax) return [bounded];

  const sentences = splitTextIntoSpeechChunks(bounded, Math.min(firstChunkMax, 240));
  const blocks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const limit = blocks.length === 0 ? firstChunkMax : nextChunkMax;
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= limit || !current) {
      current = candidate;
    } else {
      blocks.push(current.trim());
      if (blocks.length >= maxChunks - 1) {
        // El último bloque absorbe hasta su límite limpio
        current = sentence;
        break;
      }
      current = sentence;
    }
  }

  // Si salimos temprano porque alcanzamos maxChunks - 1, anexar lo restante que quepa en el último bloque
  if (blocks.length >= maxChunks - 1) {
    const consumedChars = blocks.join(' ').length;
    const remainder = bounded.slice(consumedChars).trim();
    if (remainder) {
      blocks.push(truncateForCloudTts(remainder, nextChunkMax));
    }
  } else if (current.trim()) {
    blocks.push(truncateForCloudTts(current.trim(), blocks.length === 0 ? firstChunkMax : nextChunkMax));
  }

  return blocks.filter(Boolean).slice(0, maxChunks);
}

const ROBOTIC_VOICE_BLOCKLIST = [
  'microsoft helena',
  'microsoft laura',
  'microsoft pablo',
  'microsoft sabina',
  'microsoft raul',
  'microsoft hilda',
  'espeak',
  'festival',
];

const NATURAL_VOICE_INDICATORS = [
  'natural',
  'neural',
  'online',
  'enhanced',
  'premium',
  'siri',
  'google español',
  'google us español',
  'google espanol',
  'google us espanol',
];

// Voces en español suaves y bien valoradas en iOS/Android cuando el nombre no incluye "Natural"/"Online"
const WARM_MOBILE_VOICE_HINTS = [
  'paulina',
  'mónica',
  'monica',
  'luciana',
  'jimena',
  'marisol',
  'es-us-x-sfb',
  'es-us-x-esd',
  'es-es-x-eea',
  'es-es-x-ana',
  'network',
];

const USFM_SPOKEN_NAMES: Record<string, string> = {
  GEN: 'Génesis', EXO: 'Éxodo', LEV: 'Levítico', NUM: 'Números', DEU: 'Deuteronomio',
  JOS: 'Josué', JDG: 'Jueces', RUT: 'Rut', '1SA': '1 Samuel', '2SA': '2 Samuel',
  '1KI': '1 Reyes', '2KI': '2 Reyes', '1CH': '1 Crónicas', '2CH': '2 Crónicas',
  EZR: 'Esdras', NEH: 'Nehemías', EST: 'Ester', JOB: 'Job', PSA: 'Salmos',
  PRO: 'Proverbios', ECC: 'Eclesiastés', SNG: 'Cantares', ISA: 'Isaías', JER: 'Jeremías',
  LAM: 'Lamentaciones', EZK: 'Ezequiel', DAN: 'Daniel', HOS: 'Oseas', JOL: 'Joel',
  AMO: 'Amós', OBA: 'Abdías', JON: 'Jonás', MIC: 'Miqueas', NAM: 'Nahúm',
  HAB: 'Habacuc', ZEP: 'Sofonías', HAG: 'Hageo', ZEC: 'Zacarías', MAL: 'Malaquías',
  MAT: 'Mateo', MRK: 'Marcos', LUK: 'Lucas', JHN: 'Juan', ACT: 'Hechos',
  ROM: 'Romanos', '1CO': '1 Corintios', '2CO': '2 Corintios', GAL: 'Gálatas',
  EPH: 'Efesios', PHP: 'Filipenses', COL: 'Colosenses',
  '1TH': '1 Tesalonicenses', '2TH': '2 Tesalonicenses', '1TI': '1 Timoteo', '2TI': '2 Timoteo',
  TIT: 'Tito', PHM: 'Filemón', HEB: 'Hebreos', JAS: 'Santiago',
  '1PE': '1 Pedro', '2PE': '2 Pedro', '1JN': '1 Juan', '2JN': '2 Juan', '3JN': '3 Juan',
  JUD: 'Judas', REV: 'Apocalipsis',
};

const MASCULINE_NUMBERED_BOOKS = new Set(['samuel', 'reyes', 'cronicas', 'crónicas']);

/**
 * Formatea una cita bíblica para lectura hablada natural en español.
 */
export function formatReferenceForSpeech(rawRef: string): string {
  const trimmed = (rawRef || '').trim();
  if (!trimmed) return '';

  const match = trimmed.match(/^(.+?)\s+(\d+):(\d+)(?:-(\d+))?$/);
  if (!match) return trimmed;

  const rawBook = match[1].trim();
  const chapter = match[2];
  const verseStart = match[3];
  const verseEnd = match[4];

  let bookName = USFM_SPOKEN_NAMES[rawBook.toUpperCase()] ?? rawBook;

  const numbered = bookName.match(/^([123])\s+(.+)$/);
  if (numbered) {
    const num = numbered[1];
    const rest = numbered[2].trim();
    const isMasc = MASCULINE_NUMBERED_BOOKS.has(rest.toLowerCase());
    const ordinal =
      num === '1'
        ? isMasc
          ? 'Primero'
          : 'Primera'
        : num === '2'
          ? isMasc
            ? 'Segundo'
            : 'Segunda'
          : 'Tercera';
    bookName = `${ordinal} de ${rest}`;
  }

  const versePart = verseEnd
    ? `versículos ${verseStart} al ${verseEnd}`
    : `versículo ${verseStart}`;

  if (/^salmos?$/i.test(bookName)) {
    return `Salmo ${chapter}, ${versePart}`;
  }

  return `${bookName}, capítulo ${chapter}, ${versePart}`;
}

/**
 * Divide textos largos en fragmentos seguros por versículo u oración para móviles.
 */
export function splitTextIntoSpeechChunks(
  input: string | string[],
  maxChunkLength = DEFAULT_MAX_CHUNK_LENGTH
): string[] {
  const rawSegments = Array.isArray(input) ? input : input.split(/\r?\n+/);
  const chunks: string[] = [];

  for (const seg of rawSegments) {
    const clean = seg.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    if (clean.length <= maxChunkLength) {
      chunks.push(clean);
      continue;
    }

    const sentences = clean.match(/[^.!?…]+[.!?…]*\s*/g) ?? [clean];

    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;

      if (sentence.length <= maxChunkLength) {
        chunks.push(sentence);
        continue;
      }

      const clauses = sentence.match(/[^,;:]+[,;:]*\s*/g) ?? [sentence];
      let buffer = '';

      const flushBuffer = () => {
        const trimmed = buffer.trim();
        if (trimmed) chunks.push(trimmed);
        buffer = '';
      };

      for (const rawClause of clauses) {
        const clause = rawClause.trim();
        if (!clause) continue;

        if (clause.length > maxChunkLength) {
          flushBuffer();
          const words = clause.split(' ');
          let wordBuf = '';
          for (const word of words) {
            const candidate = wordBuf ? `${wordBuf} ${word}` : word;
            if (candidate.length > maxChunkLength && wordBuf) {
              chunks.push(wordBuf.trim());
              wordBuf = word;
            } else {
              wordBuf = candidate;
            }
          }
          if (wordBuf.trim()) chunks.push(wordBuf.trim());
          continue;
        }

        const candidate = buffer ? `${buffer} ${clause}` : clause;
        if (candidate.length > maxChunkLength && buffer) {
          flushBuffer();
          buffer = clause;
        } else {
          buffer = candidate;
        }
      }

      flushBuffer();
    }
  }

  return chunks;
}

/**
 * Filtro estricto "Cero robots": devuelve true SOLO para voces en español con indicador
 * real de calidad natural/neuronal y excluye explícitamente voces robóticas heredadas.
 */
export function isHighQualitySpanishVoice(voice: VoiceLike): boolean {
  const lang = (voice.lang || '').toLowerCase().replace('_', '-');
  if (lang !== 'es' && !lang.startsWith('es-')) return false;

  const name = (voice.name || '').toLowerCase().trim();
  if (!name) return false;

  for (const blocked of ROBOTIC_VOICE_BLOCKLIST) {
    if (name.includes(blocked)) return false;
  }

  return NATURAL_VOICE_INDICATORS.some((indicator) => name.includes(indicator));
}

/**
 * Selecciona la mejor voz NATURAL en español (priorizando es-VE, es-US, es-MX, es-419, es-ES).
 * Devuelve `null` si el dispositivo solo tiene voces robóticas/sin indicador natural.
 */
export function selectBestSpanishVoice<T extends VoiceLike>(voices: T[]): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const naturalSpanish = voices.filter((v) => isHighQualitySpanishVoice(v));
  if (naturalSpanish.length === 0) return null;

  const scoreVoice = (voice: T): number => {
    const lang = (voice.lang || '').toLowerCase().replace('_', '-');
    const name = (voice.name || '').toLowerCase();

    let score = 0;
    const priorityIdx = SPANISH_LOCALE_PRIORITY.indexOf(lang);
    if (priorityIdx !== -1) {
      score += (SPANISH_LOCALE_PRIORITY.length - priorityIdx) * 100;
    } else if (lang.startsWith('es-')) {
      score += 50;
    } else {
      score += 25;
    }

    if (name.includes('natural') || name.includes('neural') || name.includes('online')) {
      score += 30;
    } else if (name.includes('siri') || name.includes('enhanced') || name.includes('premium')) {
      score += 20;
    }

    return score;
  };

  return [...naturalSpanish].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] ?? null;
}

function scoreMobileSpanishVoice(voice: VoiceLike): number {
  const lang = (voice.lang || '').toLowerCase().replace('_', '-');
  const name = (voice.name || '').toLowerCase();

  let score = 0;
  const priorityIdx = SPANISH_LOCALE_PRIORITY.indexOf(lang);
  if (priorityIdx !== -1) {
    score += (SPANISH_LOCALE_PRIORITY.length - priorityIdx) * 100;
  } else if (lang.startsWith('es-')) {
    score += 50;
  } else {
    score += 25;
  }

  if (isHighQualitySpanishVoice(voice)) score += 120;
  if (WARM_MOBILE_VOICE_HINTS.some((hint) => name.includes(hint))) score += 45;
  if (voice.localService === false) score += 20;

  return score;
}

/**
 * En móviles (Android/iOS), las voces nativas del sistema suelen llamarse "Mónica",
 * "Paulina", "Jorge", "Spanish (United States)" o "es-us-x-*" sin las palabras "Natural"/"Online",
 * o cargan de forma asíncrona tras el primer speak(). Esta selección evita únicamente
 * voces robóticas heredadas de escritorio (Windows SAPI5 / espeak) y prioriza voces suaves.
 */
export function selectMobileSpanishVoice<T extends VoiceLike>(voices: T[]): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const spanishNonRobotic = voices.filter((v) => {
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    if (lang !== 'es' && !lang.startsWith('es-')) return false;
    const name = (v.name || '').toLowerCase();
    return !ROBOTIC_VOICE_BLOCKLIST.some((blocked) => name.includes(blocked));
  });

  if (spanishNonRobotic.length === 0) return null;
  return [...spanishNonRobotic].sort((a, b) => scoreMobileSpanishVoice(b) - scoreMobileSpanishVoice(a))[0] ?? null;
}

function formatVoiceShortLabel(voice: VoiceLike): string {
  const rawName = (voice.name || '').trim();
  const cleanName = rawName
    .replace(/^microsoft\s+/i, '')
    .replace(/\s+online\s*\(natural\)/i, '')
    .replace(/\s*\(natural\)/i, '')
    .replace(/\s*-\s*spanish.*$/i, '')
    .trim();
  const lang = (voice.lang || '').toUpperCase().replace('_', '-');
  const display = cleanName || rawName || 'Voz en español';
  return lang ? `${display} (${lang})` : display;
}

/**
 * Devuelve la lista ordenada de voces en español utilizables en el dispositivo actual
 * (máximo 6 opciones limpias para un selector discreto sin recargar la UI).
 */
export function listUsableSpanishVoices<T extends VoiceLike>(
  voices: T[],
  mobile: boolean
): Array<{ voice: T; option: AudioVoiceOption }> {
  if (!Array.isArray(voices) || voices.length === 0) return [];

  const filtered = mobile
    ? voices.filter((v) => {
        const lang = (v.lang || '').toLowerCase().replace('_', '-');
        if (lang !== 'es' && !lang.startsWith('es-')) return false;
        const name = (v.name || '').toLowerCase();
        return !ROBOTIC_VOICE_BLOCKLIST.some((blocked) => name.includes(blocked));
      })
    : voices.filter((v) => isHighQualitySpanishVoice(v));

  const sorted = [...filtered].sort(
    (a, b) => scoreMobileSpanishVoice(b) - scoreMobileSpanishVoice(a)
  );

  const seen = new Set<string>();
  const result: Array<{ voice: T; option: AudioVoiceOption }> = [];
  for (const v of sorted) {
    const uri = (v.voiceURI || `${v.name}|${v.lang}`).trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    result.push({
      voice: v,
      option: {
        voiceURI: uri,
        name: v.name,
        label: formatVoiceShortLabel(v),
        lang: v.lang,
      },
    });
    if (result.length >= 6) break;
  }
  return result;
}

/**
 * Resuelve la prioridad exacta de reproducción "Cero robots":
 * - Reflexión personalizada -> Cloud TTS -> Voz natural del navegador -> none
 * - Reflexión de respaldo   -> MP3 estático -> Cloud TTS -> Voz natural del navegador -> none
 * - Capítulo bíblico        -> Voz natural del navegador -> none
 */
export function resolveAudioStrategy(params: {
  kind: AudioContentKind;
  audioEnabled?: boolean;
  cloudTtsAvailable: boolean;
  hasStaticMp3: boolean;
  hasNaturalBrowserVoice: boolean;
}): AudioStrategy {
  const {
    kind,
    audioEnabled = true,
    cloudTtsAvailable,
    hasStaticMp3,
    hasNaturalBrowserVoice,
  } = params;

  if (!audioEnabled) return 'none';

  if (kind === 'personalized_reflection') {
    if (cloudTtsAvailable) return 'cloud_tts';
    if (hasNaturalBrowserVoice) return 'browser_natural';
    return 'none';
  }

  if (kind === 'fallback_reflection') {
    if (hasStaticMp3) return 'static_mp3';
    if (cloudTtsAvailable) return 'cloud_tts';
    if (hasNaturalBrowserVoice) return 'browser_natural';
    return 'none';
  }

  // Capítulo bíblico completo
  if (hasNaturalBrowserVoice) return 'browser_natural';
  return 'none';
}

function hashTextKey(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tts_${(hash >>> 0).toString(36)}_${text.length}`;
}

function getSpeechSynthesisSafe(): SpeechSynthesis | null {
  if (typeof window === 'undefined') return null;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return null;
  }
  return window.speechSynthesis;
}

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');
}

/**
 * Motor híbrido que coordina Cloud TTS (/api/tts), MP3 estáticos (<audio>)
 * y Web Speech API solo con voces naturales verificadas.
 */
export class HybridAudioReader implements AudioReaderEngine {
  private state: AudioPlaybackState = 'idle';
  private activeDriver: 'html_audio' | 'web_speech' | null = null;
  private playbackSource: 'cloud_tts' | 'static_mp3' | 'web_speech' | null = null;
  private lastDebugError: string | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private unlockedAudioEl: HTMLAudioElement | null = null;
  private activeFetchController: AbortController | null = null;
  private prefetchFetchController: AbortController | null = null;
  private htmlAudioRatio = 0;
  private cloudChunkIndex = 0;
  private cloudChunkCount = 0;

  private chunks: string[] = [];
  private currentIndex = 0;
  private sessionId = 0;
  private useChunkPauseMode: boolean;

  private cachedBestVoice: SpeechSynthesisVoice | null = null;
  private usableVoices: Array<{ voice: SpeechSynthesisVoice; option: AudioVoiceOption }> = [];
  private preferredVoiceURI: string | null = loadPreferredVoiceURI();
  private cloudTtsAvailable = false;
  private remoteInitPromise: Promise<void> | null = null;
  private manifestLoaded = false;
  private staticReflections: Record<string, string> = {};
  private cloudAudioCache = new Map<string, string>();
  private listeners = new Set<(snapshot: AudioStatusSnapshot) => void>();

  constructor() {
    this.useChunkPauseMode = isMobileBrowser();
    this.initBrowserVoices();
    this.initCacheCleanup();
    this.remoteInitPromise = this.initRemoteCapabilities();
  }

  private initCacheCleanup(): void {
    if (typeof window === 'undefined' || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
      return;
    }
    window.addEventListener('pagehide', () => {
      for (const blobUrl of this.cloudAudioCache.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignorar
        }
      }
      this.cloudAudioCache.clear();
    });
  }

  /**
   * Crea y desbloquea síncronamente un HTMLAudioElement dentro del gesto de usuario
   * para que iOS Safari permita audio.play() tras el await de fetch('/api/tts').
   */
  private unlockAudioElementSync(primeSilentClip: boolean): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.unlockedAudioEl) {
      this.unlockedAudioEl = new Audio();
      this.unlockedAudioEl.preload = 'auto';
    }
    const audio = this.unlockedAudioEl;
    if (primeSilentClip) {
      try {
        audio.ontimeupdate = null;
        audio.onended = null;
        audio.onerror = null;
        audio.muted = true;
        audio.src = SILENT_WAV_DATA_URI;
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (audio.src === SILENT_WAV_DATA_URI) {
              audio.pause();
            }
          }).catch(() => {});
        }
      } catch {
        // Continuar sin bloquear
      }
    }
    return audio;
  }

  private initBrowserVoices(): void {
    const synth = getSpeechSynthesisSafe();
    if (!synth) return;

    const refresh = () => {
      try {
        const voices = synth.getVoices();
        const mobile = isMobileBrowser();
        this.usableVoices = listUsableSpanishVoices(voices, mobile);
        const preferred = this.findPreferredVoice();
        const best =
          preferred ?? (mobile ? selectMobileSpanishVoice(voices) : selectBestSpanishVoice(voices));
        this.cachedBestVoice = best;
        this.emit();
      } catch {
        // Ignorar
      }
    };

    refresh();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', refresh);
    } else {
      synth.onvoiceschanged = refresh;
    }
  }

  private async initRemoteCapabilities(): Promise<void> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;

    // 1. Consultar silenciosamente si /api/tts está configurado
    const statusPromise = fetch('/api/tts?status=1')
      .then(async (res) => {
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const json = (await res.json()) as { available?: boolean };
        if (json.available) {
          this.cloudTtsAvailable = true;
          this.emit();
        }
      })
      .catch(() => {});

    // 2. Cargar de forma tolerante public/audio/manifest.json
    const manifestPromise = fetch('/audio/manifest.json')
      .then(async (res) => {
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const json = (await res.json()) as AudioManifest;
        if (json && json.reflections && typeof json.reflections === 'object') {
          this.staticReflections = json.reflections;
        }
      })
      .catch(() => {})
      .finally(() => {
        this.manifestLoaded = true;
        this.emit();
      });

    await Promise.all([statusPromise, manifestPromise]);
  }

  private getStaticUrlFor(fallbackId?: string): string | null {
    if (!fallbackId) return null;
    const url = this.staticReflections[fallbackId];
    return typeof url === 'string' && url.trim() ? url.trim() : null;
  }

  private hasNaturalVoice(): boolean {
    if (this.cachedBestVoice) return true;
    const synth = getSpeechSynthesisSafe();
    if (!synth) return false;
    try {
      const voices = synth.getVoices();
      const best = isMobileBrowser()
        ? selectMobileSpanishVoice(voices)
        : selectBestSpanishVoice(voices);
      if (best) {
        this.cachedBestVoice = best;
        return true;
      }
      // En Android/iOS, getVoices() puede llegar vacío hasta el primer speak():
      // mantenemos visible "Escuchar" con respaldo local en español (es-419).
      if (isMobileBrowser()) {
        return true;
      }
    } catch {
      // Ignorar
    }
    return false;
  }

  private isCloudAllowedNow(): boolean {
    if (!this.cloudTtsAvailable) return false;
    return getDailyTtsUsage().used < DAILY_TTS_LIMIT;
  }

  canPlay(kind: AudioContentKind, fallbackId?: string): boolean {
    const strategy = resolveAudioStrategy({
      kind,
      audioEnabled: APP_CONFIG.audioEnabled,
      cloudTtsAvailable: this.isCloudAllowedNow(),
      hasStaticMp3: this.getStaticUrlFor(fallbackId) !== null,
      hasNaturalBrowserVoice: this.hasNaturalVoice(),
    });
    return strategy !== 'none';
  }

  private findPreferredVoice(): SpeechSynthesisVoice | null {
    if (!this.preferredVoiceURI) return null;
    const found = this.usableVoices.find((item) => item.option.voiceURI === this.preferredVoiceURI);
    return found ? found.voice : null;
  }

  setPreferredVoice(voiceURI: string | null): void {
    const clean = voiceURI && voiceURI.trim() ? voiceURI.trim() : null;
    this.preferredVoiceURI = clean;
    savePreferredVoiceURI(clean);

    const synth = getSpeechSynthesisSafe();
    if (synth) {
      const voices = synth.getVoices();
      const mobile = isMobileBrowser();
      this.usableVoices = listUsableSpanishVoices(voices, mobile);
      this.cachedBestVoice =
        this.findPreferredVoice() ??
        (mobile ? selectMobileSpanishVoice(voices) : selectBestSpanishVoice(voices));
    }

    // Si está leyendo con voz local en este momento, aplicar la nueva voz al fragmento actual
    if (this.activeDriver === 'web_speech' && this.state === 'playing' && synth) {
      this.sessionId += 1;
      try {
        synth.cancel();
      } catch {
        // Ignorar
      }
      this.emit();
      this.speakCurrentChunk(this.sessionId);
      return;
    }

    this.emit();
  }

  getSnapshot(): AudioStatusSnapshot {
    const ratio =
      this.activeDriver === 'html_audio'
        ? this.cloudChunkCount > 1
          ? Math.min(1, (this.cloudChunkIndex + this.htmlAudioRatio) / this.cloudChunkCount)
          : this.htmlAudioRatio
        : this.chunks.length > 0
          ? Math.min(1, (this.currentIndex + 1) / this.chunks.length)
          : 0;
    const activeUri =
      this.findPreferredVoice()?.voiceURI ??
      (this.cachedBestVoice?.voiceURI ||
        (this.usableVoices[0]?.option.voiceURI ?? null));

    return {
      state: this.state,
      activeDriver: this.activeDriver,
      playbackSource: this.playbackSource,
      progress: {
        currentChunk:
          this.chunks.length > 0 ? Math.min(this.currentIndex + 1, this.chunks.length) : 0,
        totalChunks: this.chunks.length,
        ratio,
      },
      supportsPause: true,
      capabilities: {
        cloudTtsAvailable: this.isCloudAllowedNow(),
        hasNaturalBrowserVoice: this.hasNaturalVoice(),
        manifestLoaded: this.manifestLoaded,
      },
      availableVoices: this.usableVoices.map((u) => u.option),
      selectedVoiceURI: activeUri,
      lastDebugError: this.lastDebugError,
    };
  }

  subscribe(listener: (snapshot: AudioStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  async play(request: PlayAudioRequest): Promise<void> {
    this.stop();
    const mySession = this.sessionId;
    this.lastDebugError = null;

    // Desbloquear <audio> síncronamente dentro del gesto de usuario antes de cualquier await (iOS Safari)
    const cloudChunksPreview = splitTextForCloudTts(request.segments);
    const firstChunkKey = cloudChunksPreview[0] ? hashTextKey(cloudChunksPreview[0]) : '';
    const mayUseNetworkAudio = request.kind !== 'bible_chapter';
    if (mayUseNetworkAudio) {
      this.unlockAudioElementSync(Boolean(firstChunkKey && !this.cloudAudioCache.has(firstChunkKey)));
    }

    // Si aún está verificando /api/tts?status=1 al cargar la app, esperar brevemente para no perder voz neural
    if (!this.manifestLoaded && this.remoteInitPromise && mayUseNetworkAudio) {
      await Promise.race([
        this.remoteInitPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 1200)),
      ]);
      if (mySession !== this.sessionId) return;
    }

    const staticUrl = this.getStaticUrlFor(request.fallbackId);
    const strategy = resolveAudioStrategy({
      kind: request.kind,
      audioEnabled: APP_CONFIG.audioEnabled,
      cloudTtsAvailable: this.isCloudAllowedNow(),
      hasStaticMp3: staticUrl !== null,
      hasNaturalBrowserVoice: this.hasNaturalVoice(),
    });

    if (strategy === 'none') return;

    if (strategy === 'static_mp3' && staticUrl) {
      const ok = await this.playHtmlAudioUrl(staticUrl, mySession, 'static_mp3');
      if (ok || mySession !== this.sessionId) return;
      // Si el MP3 falló por red, intentar voz neural o voz local
      if (this.isCloudAllowedNow()) {
        const cloudOk = await this.playCloudTts(request.segments, mySession);
        if (cloudOk || mySession !== this.sessionId) return;
      }
      if (this.hasNaturalVoice()) {
        this.playWebSpeech(request.segments, mySession);
      }
      return;
    }

    if (strategy === 'cloud_tts') {
      const cloudOk = await this.playCloudTts(request.segments, mySession);
      if (cloudOk || mySession !== this.sessionId) return;
      // Respaldo limpio si /api/tts falla
      if (request.kind === 'fallback_reflection' && staticUrl) {
        const mp3Ok = await this.playHtmlAudioUrl(staticUrl, mySession, 'static_mp3');
        if (mp3Ok || mySession !== this.sessionId) return;
      }
      if (this.hasNaturalVoice()) {
        this.playWebSpeech(request.segments, mySession);
      }
      return;
    }

    if (strategy === 'browser_natural') {
      this.playWebSpeech(request.segments, mySession);
    }
  }

  private isAudioDebugMode(): boolean {
    if (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
      return true;
    }
    if (typeof window !== 'undefined') {
      const val = new URLSearchParams(window.location.search).get('debug');
      return val === '1' || val === 'true';
    }
    return false;
  }

  private async fetchCloudTtsChunkUrl(
    chunkText: string,
    activeSession: number,
    isPrefetch: boolean
  ): Promise<string | null> {
    const clean = chunkText.trim();
    if (!clean) return null;

    const cacheKey = hashTextKey(clean);
    const cachedBlobUrl = this.cloudAudioCache.get(cacheKey);
    if (cachedBlobUrl) return cachedBlobUrl;

    const debugMode = this.isAudioDebugMode();
    const controller = new AbortController();
    if (isPrefetch) {
      this.prefetchFetchController = controller;
    } else {
      this.activeFetchController = controller;
    }
    const timeoutId = setTimeout(() => controller.abort(), CLOUD_TTS_FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(debugMode ? '/api/tts?debug=1' : '/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          ...(debugMode ? { debug: true } : {}),
        }),
        signal: controller.signal,
      });

      if (activeSession !== this.sessionId) return null;

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.startsWith('audio/')) {
        if (!isPrefetch && debugMode && ct.includes('application/json')) {
          const errJson = (await res.json().catch(() => ({}))) as {
            debugError?: string;
            reason?: string;
          };
          this.lastDebugError = errJson.debugError || errJson.reason || `HTTP ${res.status}`;
        }
        return null;
      }

      const blob = await res.blob();
      if (activeSession !== this.sessionId || blob.size === 0) return null;

      const objectUrl = URL.createObjectURL(blob);
      this.cloudAudioCache.set(cacheKey, objectUrl);
      return objectUrl;
    } catch (err) {
      if (!isPrefetch && activeSession === this.sessionId && debugMode) {
        this.lastDebugError =
          err instanceof Error
            ? err.name === 'AbortError'
              ? `timeout TTS (${CLOUD_TTS_FETCH_TIMEOUT_MS}ms)`
              : err.message
            : 'error de red TTS';
      }
      return null;
    } finally {
      clearTimeout(timeoutId);
      if (isPrefetch && this.prefetchFetchController === controller) {
        this.prefetchFetchController = null;
      } else if (!isPrefetch && this.activeFetchController === controller) {
        this.activeFetchController = null;
      }
    }
  }

  private async playCloudTts(segments: string[], activeSession: number): Promise<boolean> {
    const blocks = splitTextForCloudTts(segments);
    if (blocks.length === 0) return false;

    const firstKey = hashTextKey(blocks[0]);
    const wasFirstCached = this.cloudAudioCache.has(firstKey);
    if (!wasFirstCached) {
      this.state = 'loading';
      this.emit();
    }

    const firstUrl = await this.fetchCloudTtsChunkUrl(blocks[0], activeSession, false);
    if (!firstUrl || activeSession !== this.sessionId) {
      if (activeSession === this.sessionId) {
        this.state = 'idle';
        this.emit();
      }
      return false;
    }

    if (!wasFirstCached) {
      incrementDailyTtsUsage();
    }

    this.cloudChunkCount = blocks.length;
    this.cloudChunkIndex = 0;

    return await this.playCloudTtsBlockAt(blocks, 0, firstUrl, activeSession);
  }

  private async playCloudTtsBlockAt(
    blocks: string[],
    idx: number,
    blockUrl: string,
    activeSession: number
  ): Promise<boolean> {
    if (activeSession !== this.sessionId) return false;

    this.cloudChunkIndex = idx;
    this.cloudChunkCount = blocks.length;

    // Prefetchear el siguiente bloque en paralelo mientras suena el actual
    const nextIdx = idx + 1;
    const nextUrlPromise: Promise<string | null> | null =
      nextIdx < blocks.length
        ? this.fetchCloudTtsChunkUrl(blocks[nextIdx], activeSession, true)
        : null;

    const hasNext = nextIdx < blocks.length;
    const started = await this.playHtmlAudioUrl(
      blockUrl,
      activeSession,
      'cloud_tts',
      hasNext
        ? () => {
            if (activeSession !== this.sessionId || !nextUrlPromise) return;
            void (async () => {
              this.state = 'loading';
              this.emit();
              let nextUrl = await nextUrlPromise;
              if (!nextUrl && activeSession === this.sessionId) {
                // Reintento limpio único si el prefetch falló por red
                nextUrl = await this.fetchCloudTtsChunkUrl(blocks[nextIdx], activeSession, false);
              }
              if (!nextUrl || activeSession !== this.sessionId) {
                if (activeSession === this.sessionId) {
                  this.state = 'idle';
                  this.activeDriver = null;
                  this.playbackSource = null;
                  this.audioEl = null;
                  this.htmlAudioRatio = 0;
                  this.cloudChunkCount = 0;
                  this.cloudChunkIndex = 0;
                  this.emit();
                }
                return;
              }
              await this.playCloudTtsBlockAt(blocks, nextIdx, nextUrl, activeSession);
            })();
          }
        : undefined
    );

    return started;
  }

  private async playHtmlAudioUrl(
    url: string,
    activeSession: number,
    sourceKind: 'cloud_tts' | 'static_mp3' = 'cloud_tts',
    onChunkEnded?: () => void
  ): Promise<boolean> {
    if (typeof Audio === 'undefined' || activeSession !== this.sessionId) return false;

    const audio = this.unlockAudioElementSync(false) ?? new Audio();
    audio.preload = 'auto';
    audio.muted = false;
    audio.ontimeupdate = null;
    audio.onended = null;
    audio.onerror = null;
    audio.src = url;
    this.audioEl = audio;
    this.activeDriver = 'html_audio';
    this.playbackSource = sourceKind;
    this.htmlAudioRatio = 0;
    this.chunks = [];
    this.currentIndex = 0;

    audio.ontimeupdate = () => {
      if (activeSession !== this.sessionId) return;
      if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
        this.htmlAudioRatio = Math.min(1, Math.max(0, audio.currentTime / audio.duration));
        this.emit();
      }
    };

    audio.onended = () => {
      if (activeSession !== this.sessionId) return;
      if (onChunkEnded) {
        onChunkEnded();
        return;
      }
      this.state = 'idle';
      this.activeDriver = null;
      this.playbackSource = null;
      this.audioEl = null;
      this.htmlAudioRatio = 0;
      this.cloudChunkCount = 0;
      this.cloudChunkIndex = 0;
      this.emit();
    };

    audio.onerror = () => {
      if (activeSession !== this.sessionId) return;
      this.state = 'idle';
      this.activeDriver = null;
      this.playbackSource = null;
      this.audioEl = null;
      this.cloudChunkCount = 0;
      this.cloudChunkIndex = 0;
      this.emit();
    };

    try {
      await audio.play();
      if (activeSession !== this.sessionId) {
        audio.pause();
        return false;
      }
      this.state = 'playing';
      this.emit();
      return true;
    } catch {
      if (activeSession === this.sessionId) {
        this.state = 'idle';
        this.activeDriver = null;
        this.playbackSource = null;
        this.audioEl = null;
        this.cloudChunkCount = 0;
        this.cloudChunkIndex = 0;
        this.emit();
      }
      return false;
    }
  }

  private playWebSpeech(segments: string[], activeSession: number): void {
    const synth = getSpeechSynthesisSafe();
    if (!synth || activeSession !== this.sessionId || !this.hasNaturalVoice()) return;

    const prepared = splitTextIntoSpeechChunks(segments);
    if (prepared.length === 0) return;

    this.activeDriver = 'web_speech';
    this.playbackSource = 'web_speech';
    this.chunks = prepared;
    this.currentIndex = 0;
    this.state = 'playing';
    this.emit();

    this.speakCurrentChunk(activeSession);
  }

  private speakCurrentChunk(activeSession: number): void {
    const synth = getSpeechSynthesisSafe();
    if (!synth || activeSession !== this.sessionId || this.state !== 'playing') return;

    if (this.currentIndex >= this.chunks.length) {
      this.state = 'idle';
      this.activeDriver = null;
      this.chunks = [];
      this.currentIndex = 0;
      this.emit();
      return;
    }

    const voices = synth.getVoices();
    const mobile = isMobileBrowser();
    if (this.usableVoices.length === 0 && voices.length > 0) {
      this.usableVoices = listUsableSpanishVoices(voices, mobile);
    }
    const bestVoice =
      this.findPreferredVoice() ??
      this.cachedBestVoice ??
      (mobile ? selectMobileSpanishVoice(voices) : selectBestSpanishVoice(voices));

    if (!bestVoice && !mobile) {
      this.stop();
      return;
    }
    if (bestVoice) {
      this.cachedBestVoice = bestVoice;
    }

    const utterance = new SpeechSynthesisUtterance(this.chunks[this.currentIndex]);
    utterance.rate = DEFAULT_SPEECH_RATE;
    utterance.pitch = DEFAULT_SPEECH_PITCH;
    if (bestVoice) {
      utterance.voice = bestVoice;
      utterance.lang = bestVoice.lang;
    } else {
      utterance.lang = 'es-419';
    }

    utterance.onend = () => {
      if (activeSession !== this.sessionId || this.state !== 'playing') return;
      this.currentIndex += 1;
      this.emit();
      this.speakCurrentChunk(activeSession);
    };

    utterance.onerror = () => {
      if (activeSession !== this.sessionId || this.state === 'paused') return;
      this.state = 'idle';
      this.activeDriver = null;
      this.chunks = [];
      this.currentIndex = 0;
      this.emit();
    };

    try {
      synth.speak(utterance);
    } catch {
      this.stop();
    }
  }

  pause(): void {
    if (this.state !== 'playing') return;

    if (this.activeDriver === 'html_audio' && this.audioEl) {
      this.audioEl.pause();
      this.state = 'paused';
      this.emit();
      return;
    }

    const synth = getSpeechSynthesisSafe();
    if (!synth) return;

    this.state = 'paused';
    if (this.useChunkPauseMode || typeof synth.pause !== 'function') {
      this.sessionId += 1;
      try {
        synth.cancel();
      } catch {
        // Ignorar
      }
    } else {
      try {
        synth.pause();
      } catch {
        this.sessionId += 1;
        synth.cancel();
        this.useChunkPauseMode = true;
      }
    }
    this.emit();
  }

  resume(): void {
    if (this.state !== 'paused') return;

    if (this.activeDriver === 'html_audio' && this.audioEl) {
      void this.audioEl.play().then(
        () => {
          this.state = 'playing';
          this.emit();
        },
        () => {
          this.stop();
        }
      );
      return;
    }

    const synth = getSpeechSynthesisSafe();
    if (!synth) return;

    this.state = 'playing';
    this.emit();

    if (this.useChunkPauseMode || typeof synth.resume !== 'function') {
      this.sessionId += 1;
      this.speakCurrentChunk(this.sessionId);
    } else {
      try {
        synth.resume();
      } catch {
        this.useChunkPauseMode = true;
        this.sessionId += 1;
        this.speakCurrentChunk(this.sessionId);
      }
    }
  }

  stop(): void {
    this.sessionId += 1;
    this.state = 'idle';
    this.activeDriver = null;
    this.playbackSource = null;
    this.htmlAudioRatio = 0;
    this.cloudChunkCount = 0;
    this.cloudChunkIndex = 0;
    this.chunks = [];
    this.currentIndex = 0;

    if (this.activeFetchController) {
      try {
        this.activeFetchController.abort();
      } catch {
        // Ignorar
      }
      this.activeFetchController = null;
    }

    if (this.prefetchFetchController) {
      try {
        this.prefetchFetchController.abort();
      } catch {
        // Ignorar
      }
      this.prefetchFetchController = null;
    }

    if (this.audioEl) {
      try {
        this.audioEl.ontimeupdate = null;
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // Ignorar
      }
      this.audioEl = null;
    }

    const synth = getSpeechSynthesisSafe();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignorar
      }
    }

    this.emit();
  }
}

export const audioReader: AudioReaderEngine = new HybridAudioReader();
