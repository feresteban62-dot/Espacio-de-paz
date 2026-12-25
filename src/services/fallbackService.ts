import fallbackData from '../data/fallback-reflections.json';
import popularVersesData from '../data/popular-verses-notes.json';
import type {
  FallbackPolarity,
  FallbackTopicEntry,
  ReflectionData,
  VerseUnderstandContext,
} from '../types/reflection';
import { parseVerseRangeKey } from './referenceValidator';

interface PopularVerseNote {
  key: string;
  bookId: string;
  chapter: number;
  verse: string;
  greeting: string;
  reflection: string;
  practicalStep: string;
  optionalPrayer: string;
  whatsappSummary: string;
}

const FALLBACK_ENTRIES: FallbackTopicEntry[] = fallbackData as FallbackTopicEntry[];
const POPULAR_VERSE_NOTES: PopularVerseNote[] = popularVersesData as PopularVerseNote[];

export const NO_MATCH_FALLBACK_ID = 'sin-coincidencia-local';
export const GENERAL_STUDY_FALLBACK_ID = 'estudio-biblico-general';
export const UNLISTED_VERSE_FALLBACK_PREFIX = 'verse-unlisted-';

/**
 * Expresiones coloquiales inofensivas en español que NO deben activar alerta de crisis.
 */
const HARMLESS_IDIOMS = [
  'me muero de risa',
  'me muero de sueno',
  'me muero de hambre',
  'me muero de ganas',
  'me muero de calor',
  'me muero de frio',
  'me mata la risa',
  'morir de risa',
  'me muero por',
];

const CRISIS_PHRASES = [
  'quitarme la vida',
  'hacerme dano',
  'no quiero vivir',
  'me quiero morir',
  'acabar con todo',
  'ya no puedo mas con mi vida',
  'ya no le encuentro sentido a vivir',
  'no le encuentro sentido a vivir',
  'no le encuentro sentido a la vida',
  'soy una carga',
  'quisiera no despertar',
  'no quiero despertar',
  'ojala no despertara',
  'no quiero seguir aqui',
  'me gustaria desaparecer',
  'quisiera desaparecer',
  'quiero desaparecer',
  'ganas de desaparecer',
  'ya no aguanto mas vivir',
  'no vale la pena vivir',
  'seria mejor que yo no estuviera',
  'todos estarian mejor sin mi',
  'estarian mejor sin mi',
  'mejor sin mi',
];

const CRISIS_PREFIX_TOKENS = ['suicid', 'autolesion'];
const CRISIS_EXACT_TOKENS = ['matarme'];

const NEGATION_TOKENS = new Set([
  'no',
  'sin',
  'ni',
  'nunca',
  'jamas',
  'falta',
  'perdi',
  'perdiendo',
  'pierdo',
]);

const LACK_SEEKING_PHRASES = [
  'necesito',
  'busco',
  'quiero encontrar',
  'me hace falta',
  'hace falta',
  'pido',
  'me falta',
];

const CALM_WORDS = new Set(['paz', 'tranquilidad', 'calma', 'serenidad', 'descanso']);

const POSITIVE_GOZO_PHRASES = [
  'dios me dio',
  'me dio paz',
  'me dio tranquilidad',
  'siento paz',
  'estoy en paz',
  'me senti en su presencia',
  'senti su presencia',
  'en su presencia',
  'presencia de dios',
  'vivir mis dias asi',
  'que bendicion',
  'gracias a dios',
  'doy gracias',
  'que buen dia',
  'buena noticia',
  'ya sali de',
  'sali de esa etapa',
  'estoy feliz',
  'me sentia alegre',
];

const POSITIVE_GOZO_TOKENS = new Set([
  'alegre',
  'contento',
  'contenta',
  'feliz',
  'felicidad',
  'agradecido',
  'agradecida',
  'gratitud',
  'bendicion',
  'bendecido',
  'bendecida',
  'gozo',
  'celebrar',
  'milagro',
  'risa',
]);

const CONSUELO_NEGATIVE_TOKENS = new Set([
  'triste',
  'tristeza',
  'ansiedad',
  'ansioso',
  'ansiosa',
  'angustia',
  'angustiado',
  'miedo',
  'temor',
  'duelo',
  'luto',
  'soledad',
  'culpa',
  'culpable',
  'cansado',
  'cansada',
  'agotado',
  'agotada',
  'pelea',
  'discusion',
  'conflicto',
  'rencor',
  'dolor',
  'desesperado',
  'frustrado',
  'agobiado',
  'insomnio',
  'preocupado',
  'lejos',
  'dudas',
]);

const MENSAJE_PHRASES = [
  'preparar una charla',
  'preparar un mensaje',
  'preparar una predica',
  'preparar una reflexion',
  'dar unas palabras',
  'palabras para',
  'hablar en publico',
  'jovenes de mi iglesia',
  'grupo de jovenes',
];

const MENSAJE_TOKENS = new Set([
  'charla',
  'predica',
  'predicar',
  'bosquejo',
  'ensenanza',
  'discurso',
  'congreso',
  'celula',
]);

const ESTUDIO_PHRASES = [
  'que significa',
  'que quiere decir',
  'por que dice',
  'quien fue',
  'duda sobre',
  'historia de',
  'segun la biblia',
  'dice la biblia',
  'ensena la biblia',
  'significado de',
];

const ESTUDIO_TOKENS = new Set(['explica', 'explicame', 'interpretar', 'contexto']);

const PAST_MARKERS = new Set(['antes', 'estaba', 'estuve', 'tenia', 'pasaba', 'vivia']);
const PRESENT_MARKERS = new Set(['hoy', 'ahora', 'ya', 'estoy', 'siento', 'sali', 'supere']);
const CONTRAST_PIVOTS = ['pero', 'sin embargo', 'ahora'];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

/**
 * Busca una secuencia exacta de tokens completos dentro de un arreglo de tokens.
 * Devuelve todos los índices donde comienza la coincidencia (jamás coincidencias parciales dentro de palabras).
 */
function findPhraseOccurrences(tokens: string[], phrase: string): number[] {
  const pTokens = tokenize(normalizeText(phrase));
  if (pTokens.length === 0 || pTokens.length > tokens.length) return [];

  const indexes: number[] = [];
  for (let i = 0; i <= tokens.length - pTokens.length; i++) {
    let matched = true;
    for (let j = 0; j < pTokens.length; j++) {
      if (tokens[i + j] !== pTokens[j]) {
        matched = false;
        break;
      }
    }
    if (matched) indexes.push(i);
  }
  return indexes;
}

function hasExactPhrase(tokens: string[], phrase: string): boolean {
  return findPhraseOccurrences(tokens, phrase).length > 0;
}

/**
 * Comprueba si existe negación o verbo de carencia/búsqueda en la ventana de 3 palabras previas.
 */
function hasNegationOrLackBefore(tokens: string[], targetIdx: number): {
  negated: boolean;
  seeking: boolean;
} {
  const start = Math.max(0, targetIdx - 3);
  const windowTokens = tokens.slice(start, targetIdx);

  const negated = windowTokens.some((t) => NEGATION_TOKENS.has(t));
  const seeking = LACK_SEEKING_PHRASES.some((phrase) => hasExactPhrase(windowTokens, phrase));

  return { negated, seeking };
}

function stripHarmlessIdioms(normalized: string): string {
  let text = normalized;
  for (const idiom of HARMLESS_IDIOMS) {
    const regex = new RegExp(`(?:^|\\s)${idiom}(?=\\s|$)`, 'g');
    text = text.replace(regex, ' ');
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Paso 1: Detección prioritaria de crisis (incluye frases indirectas y excluye modismos coloquiales).
 */
export function isLikelyCrisisMessage(message: string): boolean {
  const cleaned = stripHarmlessIdioms(normalizeText(message));
  const tokens = tokenize(cleaned);
  if (tokens.length === 0) return false;

  for (const token of tokens) {
    if (CRISIS_PREFIX_TOKENS.some((prefix) => token.startsWith(prefix))) {
      return true;
    }
    if (CRISIS_EXACT_TOKENS.includes(token)) {
      return true;
    }
  }

  for (const phrase of CRISIS_PHRASES) {
    if (hasExactPhrase(tokens, phrase)) {
      return true;
    }
  }

  // Combinación de agotamiento extremo + deseo de no existir
  if (
    hasExactPhrase(tokens, 'ya no aguanto mas') &&
    (hasExactPhrase(tokens, 'sin mi') || hasExactPhrase(tokens, 'vivir') || hasExactPhrase(tokens, 'vida'))
  ) {
    return true;
  }

  return false;
}

function buildLocalCrisisFallback(): ReflectionData {
  return {
    intent: 'crisis',
    greeting:
      'Siento mucho que estés cargando un dolor tan grande ahora mismo. Tu vida vale muchísimo y no tienes que atravesar esto solo.',
    references: [
      { bookId: 'PSA', chapter: 34, verseStart: 18, verseEnd: 18 },
      { bookId: 'ISA', chapter: 41, verseStart: 10, verseEnd: 10 },
    ],
    reflection:
      'Cuando todo pesa demasiado cuesta ver una salida hoy, pero este momento no define el resto de tu vida. Mereces cuidado, escucha y apoyo real ahora mismo.\n\nPor favor, acércate hoy mismo a un familiar, a un amigo de confianza, a un guía espiritual o a un profesional de salud mental. También puedes comunicarte con los servicios de emergencia o las líneas gratuitas de apoyo emocional de tu país: hay personas preparadas para escucharte sin juzgarte.',
    practicalStep:
      'Llama o escríbele ahora mismo a una persona de confianza para contarle cómo estás, o comunícate con la línea gratuita de apoyo emocional o emergencias de tu país.',
    outline: { title: '', hook: '', points: [], closing: '' },
    optionalPrayer:
      'Señor, sostén mi vida en este momento y acerca a mi lado personas que me acompañen. Amén.',
    whatsappSummary:
      'No estás solo: tu vida vale mucho y siempre hay personas dispuestas a escucharte.',
  };
}

function buildGeneralStudyFallback(): ReflectionData {
  return {
    intent: 'estudio',
    greeting: 'Qué buena pregunta sobre la Biblia.',
    references: [{ bookId: 'PSA', chapter: 119, verseStart: 105, verseEnd: 105 }],
    reflection:
      'Puedes usar el buscador de palabras dentro de «Leer la Biblia» para revisar los pasajes donde aparece ese tema y leerlos dentro de su capítulo completo.',
    practicalStep: '',
    outline: { title: '', hook: '', points: [], closing: '' },
    optionalPrayer: '',
    whatsappSummary: 'Leer la Biblia con calma y preguntas sinceras siempre trae luz para el día.',
  };
}

function buildNoMatchFallback(): ReflectionData {
  return {
    intent: 'consuelo',
    greeting: 'Gracias por pasar por aquí.',
    references: [],
    reflection:
      'No quiero darte una respuesta que no tenga que ver con lo que me contaste. Si te provoca, quédate un momento leyendo los Salmos.',
    practicalStep: '',
    outline: { title: '', hook: '', points: [], closing: '' },
    optionalPrayer: '',
    whatsappSummary: 'Siempre puedes detenerte un momento en los Salmos y respirar con calma.',
  };
}

/**
 * Busca una nota real curada para el versículo solicitado (incluyendo rangos combinados).
 */
export function findPopularVerseNote(
  bookId: string,
  chapter: number,
  verseKey: string
): PopularVerseNote | null {
  const upperBook = bookId.trim().toUpperCase();
  const cleanVerse = verseKey.trim();

  const exact = POPULAR_VERSE_NOTES.find(
    (n) => n.bookId === upperBook && n.chapter === chapter && n.verse === cleanVerse
  );
  if (exact) return exact;

  const targetRange = parseVerseRangeKey(cleanVerse);
  if (!targetRange) return null;

  return (
    POPULAR_VERSE_NOTES.find((n) => {
      if (n.bookId !== upperBook || n.chapter !== chapter) return false;
      const noteRange = parseVerseRangeKey(n.verse);
      if (!noteRange) return false;
      return noteRange.start <= targetRange.end && noteRange.end >= targetRange.start;
    }) ?? null
  );
}

function buildLocalVerseStudyFallback(verseCtx: VerseUnderstandContext): {
  id: string;
  entry: ReflectionData;
} {
  const parsed = parseVerseRangeKey(verseCtx.verse);
  const start = parsed?.start ?? 1;
  const end = parsed?.end ?? start;

  const curated = findPopularVerseNote(verseCtx.bookId, verseCtx.chapter, verseCtx.verse);
  if (curated) {
    const noteRange = parseVerseRangeKey(curated.verse);
    return {
      id: `verse-${curated.bookId.toLowerCase()}-${curated.chapter}-${curated.verse}`,
      entry: {
        intent: 'estudio',
        greeting: curated.greeting,
        references: [
          {
            bookId: curated.bookId,
            chapter: curated.chapter,
            verseStart: noteRange?.start ?? start,
            verseEnd: noteRange?.end ?? end,
          },
        ],
        reflection: curated.reflection,
        practicalStep: curated.practicalStep,
        outline: { title: '', hook: '', points: [], closing: '' },
        optionalPrayer: curated.optionalPrayer,
        whatsappSummary: curated.whatsappSummary,
      },
    };
  }

  return {
    id: `${UNLISTED_VERSE_FALLBACK_PREFIX}${verseCtx.bookId.toLowerCase()}-${verseCtx.chapter}-${verseCtx.verse}`,
    entry: {
      intent: 'estudio',
      greeting: `Sobre ${verseCtx.reference}`,
      references: [
        {
          bookId: verseCtx.bookId,
          chapter: verseCtx.chapter,
          verseStart: start,
          verseEnd: end,
        },
      ],
      reflection:
        'Tómate un momento con este versículo dentro de su capítulo completo; ahí se entiende mejor quién habla y el sentido de lo que está pasando.',
      practicalStep: '',
      outline: { title: '', hook: '', points: [], closing: '' },
      optionalPrayer: '',
      whatsappSummary: `Un pasaje para meditar hoy: ${verseCtx.reference}.`,
    },
  };
}

interface ClauseWeightedTokens {
  tokens: string[];
  weight: number;
}

/**
 * Divide por contraste temporal ("antes estaba ... pero hoy ...") para priorizar el estado actual.
 */
function buildWeightedClauses(tokens: string[]): ClauseWeightedTokens[] {
  for (const pivot of CONTRAST_PIVOTS) {
    const idxList = findPhraseOccurrences(tokens, pivot);
    if (idxList.length === 0) continue;
    const pivotIdx = idxList[0];
    const pivotLen = tokenize(pivot).length;
    const left = tokens.slice(0, pivotIdx);
    const right = tokens.slice(pivotIdx + pivotLen);

    if (left.length >= 2 && right.length >= 2) {
      const leftHasPast = left.some((t) => PAST_MARKERS.has(t));
      const rightHasPresent = right.some((t) => PRESENT_MARKERS.has(t));
      if (leftHasPast && rightHasPresent) {
        return [
          { tokens: left, weight: 0.15 },
          { tokens: right, weight: 2.2 },
        ];
      }
    }
  }
  return [{ tokens, weight: 1 }];
}

/**
 * Paso 2: Analiza polaridad emocional (consuelo vs gratitud_gozo) + señales de mensaje y estudio.
 */
function analyzeMessagePolarity(clauses: ClauseWeightedTokens[]): {
  consueloScore: number;
  gratitudScore: number;
  mensajeScore: number;
  estudioScore: number;
  lacksPeace: boolean;
} {
  let consueloScore = 0;
  let gratitudScore = 0;
  let mensajeScore = 0;
  let estudioScore = 0;
  let lacksPeace = false;

  for (const { tokens, weight } of clauses) {
    // Señales de mensaje (charla / prédica / bosquejo)
    for (const phrase of MENSAJE_PHRASES) {
      if (hasExactPhrase(tokens, phrase)) mensajeScore += 5 * weight;
    }
    for (const t of tokens) {
      if (MENSAJE_TOKENS.has(t)) mensajeScore += 3 * weight;
    }

    // Señales de estudio bíblico
    for (const phrase of ESTUDIO_PHRASES) {
      if (hasExactPhrase(tokens, phrase)) estudioScore += 5 * weight;
    }
    for (const t of tokens) {
      if (ESTUDIO_TOKENS.has(t)) estudioScore += 3 * weight;
    }

    // Señales explícitas de gozo / gratitud
    for (const phrase of POSITIVE_GOZO_PHRASES) {
      if (hasExactPhrase(tokens, phrase)) gratitudScore += 4.5 * weight;
    }

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const { negated, seeking } = hasNegationOrLackBefore(tokens, i);

      // Palabras de paz/calma: la ventana de negación/búsqueda decide la polaridad
      if (CALM_WORDS.has(token)) {
        if (negated || seeking) {
          consueloScore += 4.5 * weight;
          lacksPeace = true;
        } else {
          gratitudScore += 2.5 * weight;
        }
        continue;
      }

      if (POSITIVE_GOZO_TOKENS.has(token)) {
        if (negated) {
          consueloScore += 2.5 * weight;
        } else {
          gratitudScore += 2.5 * weight;
        }
        continue;
      }

      if (CONSUELO_NEGATIVE_TOKENS.has(token)) {
        // "ya no tengo miedo" / "sin tristeza" no debe sumar a consuelo
        if (negated && i > 0 && (tokens[i - 1] === 'no' || tokens[i - 1] === 'sin' || (i > 1 && tokens[i - 2] === 'ya' && tokens[i - 1] === 'no'))) {
          gratitudScore += 1.5 * weight;
        } else {
          consueloScore += 2.2 * weight;
        }
      }
    }
  }

  return { consueloScore, gratitudScore, mensajeScore, estudioScore, lacksPeace };
}

/**
 * Clasificador en 4 pasos en español para el respaldo local:
 *   1. Crisis prioritaria (filtrando modismos coloquiales)
 *   2. Polaridad emocional + ventana de negación (3 palabras) + contraste temporal
 *   3. Scoring ponderado con compatibilidad estricta de polaridad (límites reales de palabra)
 *   4. Umbral mínimo de confianza (nunca elige un tema al azar)
 */
export function selectLocalFallback(
  userMessage: string,
  verseContext?: VerseUnderstandContext
): { id: string; entry: ReflectionData; matchedTopic: string } {
  // Paso 1: Crisis prioritaria
  if (isLikelyCrisisMessage(userMessage)) {
    return { id: 'crisis', entry: buildLocalCrisisFallback(), matchedTopic: 'Apoyo en crisis' };
  }

  // Modo "Entender versículo"
  if (verseContext) {
    const built = buildLocalVerseStudyFallback(verseContext);
    return {
      id: built.id,
      entry: built.entry,
      matchedTopic: verseContext.reference,
    };
  }

  const normalized = stripHarmlessIdioms(normalizeText(userMessage));
  const fullTokens = tokenize(normalized);
  if (fullTokens.length === 0) {
    return {
      id: NO_MATCH_FALLBACK_ID,
      entry: buildNoMatchFallback(),
      matchedTopic: 'Sin coincidencia local',
    };
  }

  // Paso 2: Contraste temporal y polaridad
  const clauses = buildWeightedClauses(fullTokens);
  const polarity = analyzeMessagePolarity(clauses);

  const isStrongGratitud =
    polarity.gratitudScore >= 3 && polarity.gratitudScore > polarity.consueloScore + 0.5;
  const isStrongConsuelo =
    polarity.consueloScore >= 3 && polarity.consueloScore > polarity.gratitudScore + 0.5;
  const isStrongMensaje = polarity.mensajeScore >= 4;
  const isStrongEstudio = polarity.estudioScore >= 4;

  // Paso 3: Scoring ponderado compatible con polaridad
  let bestEntry: FallbackTopicEntry | null = null;
  let bestScore = 0;

  for (const item of FALLBACK_ENTRIES) {
    const entryPolarity: FallbackPolarity = item.polarity;

    // Regla estricta: una señal clara de gratitud/gozo JAMÁS cae en una ficha de consuelo/agobio
    if (isStrongGratitud && !isStrongMensaje && !isStrongEstudio && entryPolarity === 'consuelo') {
      continue;
    }
    // Y una señal clara de consuelo/carencia no cae en celebración
    if (isStrongConsuelo && !isStrongMensaje && entryPolarity === 'gratitud') {
      continue;
    }
    // La ficha `paz` (consuelo) solo aplica cuando falta paz o se expresa inquietud/desvelo
    if (item.id === 'paz' && !polarity.lacksPeace && isStrongGratitud) {
      continue;
    }

    let score = 0;

    for (const { tokens, weight } of clauses) {
      // Frases multi-palabra (alto peso)
      for (const rawPhrase of item.phrases ?? []) {
        if (hasExactPhrase(tokens, rawPhrase)) {
          score += 6 * weight;
        }
      }

      // Palabras clave exactas por límite real de palabra (nunca subcadenas como "paz" en "capaz")
      for (const rawKw of item.keywords) {
        const kwTokens = tokenize(normalizeText(rawKw));
        if (kwTokens.length === 0) continue;

        if (kwTokens.length > 1) {
          if (hasExactPhrase(tokens, rawKw)) score += 5 * weight;
        } else {
          const word = kwTokens[0];
          const idxs = findPhraseOccurrences(tokens, word);
          if (idxs.length > 0) {
            // Evitar que palabras negativas negadas ("ya no tengo miedo") puntúen a su ficha negativa
            const firstIdx = idxs[0];
            const { negated } = hasNegationOrLackBefore(tokens, firstIdx);
            if (entryPolarity === 'consuelo' && CONSUELO_NEGATIVE_TOKENS.has(word) && negated && isStrongGratitud) {
              continue;
            }
            score += 2.6 * weight;
          }
        }
      }
    }

    // Bonificaciones por alineación de polaridad / intención
    if (item.id === 'paz' && polarity.lacksPeace) {
      score += 5;
    }
    if (isStrongMensaje && entryPolarity === 'mensaje') {
      score += 5;
    }
    if (isStrongGratitud && entryPolarity === 'gratitud' && score > 0) {
      score += 2.5;
    }
    if (isStrongConsuelo && entryPolarity === 'consuelo' && score > 0) {
      score += 1.5;
    }
    if (isStrongEstudio && entryPolarity === 'estudio' && score > 0) {
      score += 2.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestEntry = item;
    }
  }

  // Si hubo señal clara de estudio bíblico ("qué significa ... según la biblia") pero ninguna ficha específica superó el umbral
  const MIN_CONFIDENCE_THRESHOLD = 3.5;

  if (bestEntry && bestScore >= MIN_CONFIDENCE_THRESHOLD) {
    return { id: bestEntry.id, entry: bestEntry, matchedTopic: bestEntry.topic };
  }

  if (isStrongEstudio) {
    return {
      id: GENERAL_STUDY_FALLBACK_ID,
      entry: buildGeneralStudyFallback(),
      matchedTopic: 'Estudio bíblico',
    };
  }

  if (isStrongGratitud && polarity.gratitudScore >= 4.5) {
    const gratitudEntry = FALLBACK_ENTRIES.find((e) => e.id === 'gratitud');
    if (gratitudEntry) {
      return { id: gratitudEntry.id, entry: gratitudEntry, matchedTopic: gratitudEntry.topic };
    }
  }

  // Paso 4: Umbral mínimo de confianza — prohibido elegir un tema al azar
  return {
    id: NO_MATCH_FALLBACK_ID,
    entry: buildNoMatchFallback(),
    matchedTopic: 'Sin coincidencia local',
  };
}
