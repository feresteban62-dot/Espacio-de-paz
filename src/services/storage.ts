import { APP_CONFIG, type ThemeId } from '../config/app.config';
import type { ReadingLocation, SavedItem } from '../types/bible';
import type { VerifiedReflection } from '../types/reflection';

const KEYS = {
  theme: 'edp_theme',
  fontScale: 'edp_font_scale',
  savedItems: 'edp_saved_items',
  lastReading: 'edp_last_reading',
  dailyAiQuota: 'edp_daily_ai_quota',
  dailyTtsQuota: 'edp_daily_tts_quota',
  understandCache: 'edp_understand_cache',
  preferredVoice: 'edp_preferred_voice',
} as const;

export const DAILY_AI_LIMIT = 8;
export const DAILY_TTS_LIMIT = 10;
const MAX_UNDERSTAND_CACHE_ENTRIES = 40;

export function loadTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(KEYS.theme);
    if (raw === 'day' || raw === 'night') return raw;
  } catch {
    // Almacenamiento no disponible
  }
  return 'day';
}

export function saveTheme(theme: ThemeId): void {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // Ignorar error de cuota o modo privado restringido
  }
}

export function loadFontScale(): number {
  const { minFontScale, maxFontScale, defaultFontScale } = APP_CONFIG.typography;
  try {
    const raw = localStorage.getItem(KEYS.fontScale);
    if (!raw) return defaultFontScale;
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(maxFontScale, Math.max(minFontScale, Math.round(parsed * 100) / 100));
    }
  } catch {
    // Ignorar
  }
  return defaultFontScale;
}

export function saveFontScale(scale: number): void {
  try {
    localStorage.setItem(KEYS.fontScale, String(Math.round(scale * 100) / 100));
  } catch {
    // Ignorar
  }
}

export function loadLastReading(): ReadingLocation {
  try {
    const raw = localStorage.getItem(KEYS.lastReading);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReadingLocation>;
      if (typeof parsed.bookId === 'string' && typeof parsed.chapter === 'number' && parsed.chapter >= 1) {
        return { bookId: parsed.bookId, chapter: parsed.chapter };
      }
    }
  } catch {
    // Ignorar
  }
  return { bookId: 'PSA', chapter: 23 };
}

export function saveLastReading(loc: ReadingLocation): void {
  try {
    localStorage.setItem(
      KEYS.lastReading,
      JSON.stringify({ bookId: loc.bookId, chapter: loc.chapter })
    );
  } catch {
    // Ignorar
  }
}

export function loadSavedItems(): SavedItem[] {
  try {
    const raw = localStorage.getItem(KEYS.savedItems);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedItem =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        (item.kind === 'verse' || item.kind === 'reflection') &&
        typeof item.text === 'string'
    );
  } catch {
    return [];
  }
}

export function persistSavedItems(items: SavedItem[]): { ok: boolean } {
  try {
    localStorage.setItem(KEYS.savedItems, JSON.stringify(items));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function makeVerseKey(bookId: string, chapter: number, verse: string): string {
  return `verse:${bookId}:${chapter}:${verse}`;
}

function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyAiUsage(date: Date = new Date()): {
  used: number;
  remaining: number;
  limit: number;
} {
  const today = getLocalDateKey(date);
  try {
    const raw = localStorage.getItem(KEYS.dailyAiQuota);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; count?: number };
      if (parsed.date === today && typeof parsed.count === 'number' && parsed.count >= 0) {
        const used = Math.min(DAILY_AI_LIMIT, Math.floor(parsed.count));
        return { used, remaining: Math.max(0, DAILY_AI_LIMIT - used), limit: DAILY_AI_LIMIT };
      }
    }
  } catch {
    // Ignorar
  }
  return { used: 0, remaining: DAILY_AI_LIMIT, limit: DAILY_AI_LIMIT };
}

export function incrementDailyAiUsage(date: Date = new Date()): number {
  const today = getLocalDateKey(date);
  const current = getDailyAiUsage(date);
  const nextCount = current.used + 1;
  try {
    localStorage.setItem(KEYS.dailyAiQuota, JSON.stringify({ date: today, count: nextCount }));
  } catch {
    // Ignorar
  }
  return nextCount;
}

export function getDailyTtsUsage(date: Date = new Date()): {
  used: number;
  remaining: number;
  limit: number;
} {
  const today = getLocalDateKey(date);
  try {
    const raw = localStorage.getItem(KEYS.dailyTtsQuota);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; count?: number };
      if (parsed.date === today && typeof parsed.count === 'number' && parsed.count >= 0) {
        const used = Math.min(DAILY_TTS_LIMIT, Math.floor(parsed.count));
        return { used, remaining: Math.max(0, DAILY_TTS_LIMIT - used), limit: DAILY_TTS_LIMIT };
      }
    }
  } catch {
    // Ignorar
  }
  return { used: 0, remaining: DAILY_TTS_LIMIT, limit: DAILY_TTS_LIMIT };
}

export function incrementDailyTtsUsage(date: Date = new Date()): number {
  const today = getLocalDateKey(date);
  const current = getDailyTtsUsage(date);
  const nextCount = current.used + 1;
  try {
    localStorage.setItem(KEYS.dailyTtsQuota, JSON.stringify({ date: today, count: nextCount }));
  } catch {
    // Ignorar
  }
  return nextCount;
}

interface UnderstandCacheEntry {
  key: string;
  savedAt: number;
  value: VerifiedReflection;
}

export function makeUnderstandCacheKey(bookId: string, chapter: number, verse: string): string {
  return `${bookId.toUpperCase()}:${chapter}:${verse}`;
}

export function getCachedUnderstand(
  bookId: string,
  chapter: number,
  verse: string
): VerifiedReflection | null {
  const key = makeUnderstandCacheKey(bookId, chapter, verse);
  try {
    const raw = localStorage.getItem(KEYS.understandCache);
    if (!raw) return null;
    const entries = JSON.parse(raw) as UnderstandCacheEntry[];
    if (!Array.isArray(entries)) return null;
    const found = entries.find((e) => e && e.key === key && e.value);
    if (!found) return null;
    return { ...found.value, fromLocalCache: true };
  } catch {
    return null;
  }
}

export function saveCachedUnderstand(
  bookId: string,
  chapter: number,
  verse: string,
  value: VerifiedReflection
): void {
  const key = makeUnderstandCacheKey(bookId, chapter, verse);
  try {
    const raw = localStorage.getItem(KEYS.understandCache);
    const existing: UnderstandCacheEntry[] = raw ? (JSON.parse(raw) as UnderstandCacheEntry[]) : [];
    const filtered = Array.isArray(existing) ? existing.filter((e) => e && e.key !== key) : [];
    filtered.unshift({ key, savedAt: Date.now(), value });
    const trimmed = filtered.slice(0, MAX_UNDERSTAND_CACHE_ENTRIES);
    localStorage.setItem(KEYS.understandCache, JSON.stringify(trimmed));
  } catch {
    // Ignorar error de cuota
  }
}

export function loadPreferredVoiceURI(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEYS.preferredVoice);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function savePreferredVoiceURI(voiceURI: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!voiceURI || !voiceURI.trim()) {
      window.localStorage.removeItem(KEYS.preferredVoice);
    } else {
      window.localStorage.setItem(KEYS.preferredVoice, voiceURI.trim());
    }
  } catch {
    // Ignorar error de cuota o modo privado restringido
  }
}
