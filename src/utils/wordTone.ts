/**
 * Helper compartido para detectar el tono/tema de una palabra o versículo
 * y devolver emojis, frase corta interactiva y acentos visuales sutiles
 * tanto para compartir en WhatsApp como para «Subir al estado».
 *
 * REGLA DE PRIVACIDAD: analiza únicamente texto público/verificado (versículo,
 * referencia, intención o resumen público), jamás mensajes privados del usuario.
 */

export type WordToneId = 'paz' | 'fuerza' | 'gratitud' | 'amor' | 'guia' | 'general';

export interface WordToneProfile {
  id: WordToneId;
  primaryEmoji: string;
  secondaryEmoji: string;
  emojis: readonly string[];
  closingPrompt: string;
  /** Acentos cromáticos muy sutiles que respetan Mañana tibia / Noche en calma */
  dayAccentTint: string;
  nightAccentTint: string;
  dayOrbTint: string;
  nightOrbTint: string;
}

export interface WordToneInput {
  intent?: string;
  fallbackId?: string;
  reference?: string;
  verseText?: string;
  reflection?: string;
  whatsappSummary?: string;
}

export const WORD_TONES: Record<WordToneId, WordToneProfile> = {
  paz: {
    id: 'paz',
    primaryEmoji: '🕊️',
    secondaryEmoji: '🌿',
    emojis: ['🕊️', '🌿', '✨'],
    closingPrompt: 'Respira hondo hoy.',
    dayAccentTint: '#5E6F61',
    nightAccentTint: '#7E9A96',
    dayOrbTint: 'rgba(94, 111, 97, 0.14)',
    nightOrbTint: 'rgba(126, 154, 150, 0.14)',
  },
  fuerza: {
    id: 'fuerza',
    primaryEmoji: '💪',
    secondaryEmoji: '🌅',
    emojis: ['💪', '🌅', '🤍'],
    closingPrompt: 'Un paso a la vez, no estás solo/a.',
    dayAccentTint: '#A36A34',
    nightAccentTint: '#DFA566',
    dayOrbTint: 'rgba(198, 134, 72, 0.15)',
    nightOrbTint: 'rgba(223, 165, 102, 0.14)',
  },
  gratitud: {
    id: 'gratitud',
    primaryEmoji: '🙏',
    secondaryEmoji: '☀️',
    emojis: ['🙏', '☀️', '💛'],
    closingPrompt: 'Hoy toca agradecer lo bueno.',
    dayAccentTint: '#A5792D',
    nightAccentTint: '#E2BA6B',
    dayOrbTint: 'rgba(218, 173, 86, 0.17)',
    nightOrbTint: 'rgba(226, 186, 107, 0.15)',
  },
  amor: {
    id: 'amor',
    primaryEmoji: '❤️',
    secondaryEmoji: '🤝',
    emojis: ['❤️', '🤝', '🕊️'],
    closingPrompt: 'Que esto abrace tu corazón hoy.',
    dayAccentTint: '#9C5C50',
    nightAccentTint: '#D69488',
    dayOrbTint: 'rgba(182, 114, 102, 0.13)',
    nightOrbTint: 'rgba(214, 148, 136, 0.13)',
  },
  guia: {
    id: 'guia',
    primaryEmoji: '🧭',
    secondaryEmoji: '💡',
    emojis: ['🧭', '💡', '✨'],
    closingPrompt: 'Que tengas claridad en tu camino.',
    dayAccentTint: '#6A7582',
    nightAccentTint: '#99AFC4',
    dayOrbTint: 'rgba(106, 117, 130, 0.13)',
    nightOrbTint: 'rgba(153, 175, 196, 0.14)',
  },
  general: {
    id: 'general',
    primaryEmoji: '🕊️',
    secondaryEmoji: '✨',
    emojis: ['🕊️', '✨'],
    closingPrompt: '¿Cómo te llega esto hoy?',
    dayAccentTint: '#9A6F32',
    nightAccentTint: '#D8B06C',
    dayOrbTint: 'rgba(214, 168, 96, 0.14)',
    nightOrbTint: 'rgba(216, 176, 108, 0.12)',
  },
};

const FALLBACK_ID_TO_TONE: Record<string, WordToneId> = {
  paz: 'paz',
  ansiedad: 'paz',
  'miedo-futuro': 'paz',
  paciencia: 'paz',
  oracion: 'paz',
  tristeza: 'fuerza',
  duelo: 'fuerza',
  soledad: 'fuerza',
  cansancio: 'fuerza',
  esperanza: 'fuerza',
  'silencio-duda': 'fuerza',
  crisis: 'fuerza',
  gratitud: 'gratitud',
  'gozo-presencia': 'gratitud',
  'fe-crecimiento': 'gratitud',
  familia: 'amor',
  perdon: 'amor',
  'culpa-nuevo-comienzo': 'amor',
  'conflictos-relaciones': 'amor',
  sabiduria: 'guia',
  trabajo: 'guia',
  'dar-palabras': 'guia',
};

const TONE_KEYWORDS: Record<Exclude<WordToneId, 'general'>, readonly string[]> = {
  paz: [
    'paz',
    'calma',
    'descanso',
    'descansar',
    'tranquilo',
    'tranquila',
    'tranquilidad',
    'sereno',
    'serenidad',
    'quietud',
    'reposo',
    'pastor',
    'ansiedad',
    'afan',
    'preocupacion',
    'preocupaciones',
    'arroyos',
    'abrigo',
    'sombra',
    'respiro',
    'silencio',
  ],
  fuerza: [
    'fuerza',
    'fuerzas',
    'fortaleza',
    'animo',
    'valiente',
    'valor',
    'esfuerzate',
    'sostiene',
    'sostendra',
    'amparo',
    'refugio',
    'tristeza',
    'dolor',
    'lagrimas',
    'llanto',
    'duelo',
    'soledad',
    'cansado',
    'cansada',
    'agotado',
    'vencer',
    'venci',
    'esperanza',
    'no temas',
    'no tengas miedo',
    'todo lo puedo',
    'cerca de los quebrantados',
  ],
  gratitud: [
    'gratitud',
    'gracias',
    'agradecer',
    'agradecido',
    'agradecida',
    'alegria',
    'alegre',
    'gozo',
    'regocijo',
    'bendicion',
    'bendiga',
    'bendecido',
    'feliz',
    'celebrar',
    'bueno es el senor',
    'este es el dia',
    'presencia',
  ],
  amor: [
    'amor',
    'amo',
    'ama',
    'amar',
    'amado',
    'familia',
    'hogar',
    'casa',
    'perdon',
    'perdonar',
    'misericordia',
    'compasion',
    'projimo',
    'bondad',
    'carino',
    'pareja',
    'hijos',
    'hermanos',
    'reconciliacion',
  ],
  guia: [
    'guia',
    'guiame',
    'sabiduria',
    'sabio',
    'decision',
    'decisiones',
    'camino',
    'caminos',
    'lampara',
    'luz a mi camino',
    'senda',
    'vereda',
    'entendimiento',
    'consejo',
    'claridad',
    'direccion',
    'trabajo',
    'proyecto',
    'proyectos',
    'planes',
    'proposito',
    'encomienda',
  ],
};

function normalizeForTone(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countKeywordHits(normalized: string, tokens: Set<string>, keywords: readonly string[]): number {
  let score = 0;
  for (const kw of keywords) {
    if (kw.includes(' ')) {
      if (normalized.includes(kw)) score += 3;
    } else if (tokens.has(kw)) {
      score += 2;
    }
  }
  return score;
}

/**
 * Detecta el tono/tema de la palabra o versículo a partir de señales públicas.
 */
export function detectWordTone(input: WordToneInput): WordToneProfile {
  const fallbackId = (input.fallbackId || '').trim().toLowerCase();
  if (fallbackId && FALLBACK_ID_TO_TONE[fallbackId]) {
    return WORD_TONES[FALLBACK_ID_TO_TONE[fallbackId]];
  }

  const intent = (input.intent || '').trim().toLowerCase();
  if (intent === 'gratitud') return WORD_TONES.gratitud;
  if (intent === 'crisis') return WORD_TONES.fuerza;

  const combined = [input.reference, input.verseText, input.whatsappSummary, input.reflection]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');

  const normalized = normalizeForTone(combined);
  if (!normalized) {
    if (intent === 'estudio' || intent === 'mensaje') return WORD_TONES.guia;
    return WORD_TONES.general;
  }

  const tokens = new Set(normalized.split(' ').filter(Boolean));
  const scores: Record<Exclude<WordToneId, 'general'>, number> = {
    paz: countKeywordHits(normalized, tokens, TONE_KEYWORDS.paz),
    fuerza: countKeywordHits(normalized, tokens, TONE_KEYWORDS.fuerza),
    gratitud: countKeywordHits(normalized, tokens, TONE_KEYWORDS.gratitud),
    amor: countKeywordHits(normalized, tokens, TONE_KEYWORDS.amor),
    guia: countKeywordHits(normalized, tokens, TONE_KEYWORDS.guia),
  };

  if (intent === 'estudio' || intent === 'mensaje') {
    scores.guia += 1.5;
  }

  const order: Array<Exclude<WordToneId, 'general'>> = ['paz', 'fuerza', 'gratitud', 'amor', 'guia'];
  let bestId: WordToneId = 'general';
  let bestScore = 0;

  for (const toneId of order) {
    if (scores[toneId] > bestScore) {
      bestScore = scores[toneId];
      bestId = toneId;
    }
  }

  return WORD_TONES[bestId];
}
