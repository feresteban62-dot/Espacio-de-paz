/**
 * Helper compartido para detectar el tono/tema de una palabra o versículo
 * por contexto y semántica (puntuación ponderada multicampo: cita/referencia,
 * versículo, reflexión corta pública, intención y señal opcional `tone` del servidor),
 * sin depender de palabras literales ni leer jamás texto privado del usuario.
 */

export const VALID_WORD_TONES = [
  'paz',
  'fuerza',
  'gratitud',
  'amor',
  'guia',
  'general',
] as const;

export type WordToneId = (typeof VALID_WORD_TONES)[number];
type SpecificToneId = Exclude<WordToneId, 'general'>;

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
  tone?: string;
  intent?: string;
  fallbackId?: string;
  reference?: string;
  verseText?: string;
  reflection?: string;
  whatsappSummary?: string;
}

export interface WordToneDetectionResult {
  profile: WordToneProfile;
  scores: Record<SpecificToneId, number>;
  confidenceMargin: number;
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

const SPECIFIC_TONES: readonly SpecificToneId[] = ['paz', 'fuerza', 'gratitud', 'amor', 'guia'];

const FALLBACK_ID_TO_TONE: Record<string, SpecificToneId> = {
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

interface ToneLexicon {
  /** Palabras exactas (evita colisiones en palabras muy cortas como "paz", "luz", "amo") */
  exact: readonly string[];
  /** Raíces morfológicas (prefix match en palabras >= 4 letras) */
  stems: readonly string[];
  /** Expresiones idiomáticas y metáforas de intención (peso más alto) */
  idioms: readonly string[];
  /** Referencias bíblicas emblemáticas asociadas al tema (prior suave) */
  passageHints: readonly RegExp[];
}

const TONE_LEXICONS: Record<SpecificToneId, ToneLexicon> = {
  paz: {
    exact: ['paz', 'calma', 'tregua', 'abrigo', 'sombra', 'pastor', 'quietud', 'remanso', 'silencio'],
    stems: [
      'seren',
      'tranquil',
      'calmad',
      'descans',
      'repos',
      'aquiet',
      'soseg',
      'alivi',
      'respir',
      'apacigu',
      'ansied',
      'ansios',
      'angust',
      'inquiet',
      'desvel',
      'insomni',
      'preocup',
      'afan',
      'arroy',
      'prader',
      'paus',
    ],
    idioms: [
      'bajar el ritmo',
      'baja el ritmo',
      'soltar el control',
      'suelta el control',
      'cabeza no para',
      'mente no para',
      'mente acelerada',
      'dar vueltas',
      'dando vueltas',
      'no poder dormir',
      'no puedo dormir',
      'hacer una pausa',
      'tomate un respiro',
      'un respiro',
      'tomar aire',
      'respirar lento',
      'dejar de correr',
      'bajo su sombra',
      'aguas tranquilas',
      'soltar la tension',
      'bajar la guardia',
      'en silencio',
      'sin prisas',
      'soltar lo que pesa',
      'deja de apresurarte',
      'dormir en paz',
    ],
    passageHints: [
      /\bsalmos?\s+23\b/,
      /\bsalmos?\s+91\b/,
      /\bfilipenses\s+4:6\b/,
      /\bfilipenses\s+4:7\b/,
      /\bjuan\s+14:27\b/,
      /\bmateo\s+11:28\b/,
      /\bmateo\s+6:34\b/,
      /\bisaias\s+26:3\b/,
      /\b1\s*pedro\s+5:7\b/,
    ],
  },
  fuerza: {
    exact: ['valor', 'duelo', 'luto', 'peso', 'roca', 'valle', 'carga', 'dolor', 'llanto'],
    stems: [
      'fuerz',
      'fuert',
      'fortal',
      'valient',
      'anim',
      'sosten',
      'sostien',
      'levant',
      'resist',
      'persever',
      'firm',
      'venc',
      'super',
      'agobi',
      'agot',
      'cans',
      'extenu',
      'rendir',
      'tropez',
      'caid',
      'lagrim',
      'llor',
      'ausenci',
      'despedid',
      'quebrant',
      'trist',
      'soled',
      'solit',
      'oscur',
      'desanim',
      'cargan',
      'pesad',
      'ampar',
      'refugi',
      'escud',
      'esperanz',
      'aguil',
      'alient',
      'debil',
      'desmay',
      'desfallec',
    ],
    idioms: [
      'renovaran sus fuerzas',
      'renovar fuerzas',
      'renueva tus fuerzas',
      'renueva mis fuerzas',
      'se agotan tus fuerzas',
      'agotan tus fuerzas',
      'agotan las fuerzas',
      'sin fuerzas',
      'alas de aguilas',
      'alas de aguila',
      'no se cansaran',
      'no desfalleceran',
      'apoyarse en dios',
      'no dar mas',
      'no puedo mas',
      'sin bateria',
      'acabo la bateria',
      'volver a levantarse',
      'seguir adelante',
      'seguir caminando',
      'un paso a la vez',
      'cuesta arriba',
      'no rendirse',
      'sin rendirse',
      'pasar la tormenta',
      'noche larga',
      'dias grises',
      'dias duros',
      'dias dificiles',
      'silla vacia',
      'alguien parte',
      'partio alguien',
      'perder a alguien',
      'echar de menos',
      'extrano a',
      'cargar con todo',
      'secar las lagrimas',
      'secara toda lagrima',
      'no caminas solo',
      'no estas solo',
      'cuando todo pesa',
      'te sostiene',
      'mala racha',
      'salir adelante',
      'no tengas miedo',
      'no temas',
      'todo lo puedo',
      'cerca de los quebrantados',
      'vacio en la mesa',
      'falta en casa',
    ],
    passageHints: [
      /\bisaias\s+40:31\b/,
      /\bisaias\s+40\b/,
      /\bisaias\s+41:10\b/,
      /\bjosue\s+1:9\b/,
      /\bsalmos?\s+22\b/,
      /\bsalmos?\s+27:1\b/,
      /\bsalmos?\s+34:18\b/,
      /\bsalmos?\s+46:1\b/,
      /\bsalmos?\s+55:22\b/,
      /\bsalmos?\s+121\b/,
      /\bfilipenses\s+4:13\b/,
      /\bapocalipsis\s+21:4\b/,
      /\bjuan\s+16:33\b/,
    ],
  },
  gratitud: {
    exact: ['gozo', 'favor', 'feliz', 'dichoso', 'dichosa', 'plenitud', 'regalo'],
    stems: [
      'agradec',
      'gratit',
      'gracia',
      'bendic',
      'bendit',
      'bendig',
      'alegr',
      'goz',
      'regocij',
      'celebr',
      'festej',
      'felic',
      'abund',
      'regal',
      'milagr',
      'maravill',
      'fidelid',
      'alab',
      'presenci',
      'sonris',
      'disfrut',
      'agrad',
      'content',
    ],
    idioms: [
      'que buen dia',
      'buenas noticias',
      'buena noticia',
      'dar gracias',
      'doy gracias',
      'motivos para celebrar',
      'detalles sencillos',
      'mirar lo bueno',
      'lo que si tienes',
      'vida plena',
      'manos llenas',
      'todo salio bien',
      'puerta abierta',
      'rostro resplandezca',
      'nuevo dia',
      'este es el dia',
      'corazon agradecido',
      'bueno es el senor',
      'sabor a los dias',
      'disfrutar lo bueno',
      'reconocer lo bueno',
      'lleno de favor',
    ],
    passageHints: [
      /\bsalmos?\s+16:11\b/,
      /\bsalmos?\s+118:24\b/,
      /\bnumeros\s+6:24\b/,
      /\bfilipenses\s+4:4\b/,
      /\b1\s*tesalonicenses\s+5:18\b/,
      /\bsalmos?\s+100\b/,
      /\bsalmos?\s+103\b/,
    ],
  },
  amor: {
    exact: ['amor', 'amo', 'ama', 'hogar', 'casa', 'pareja', 'culpa', 'puente', 'vinculo'],
    stems: [
      'amor',
      'amar',
      'amad',
      'carin',
      'afect',
      'ternur',
      'abraz',
      'perdon',
      'reconcil',
      'vincul',
      'famili',
      'hogar',
      'matrimoni',
      'herman',
      'amist',
      'amig',
      'projim',
      'comunid',
      'comprens',
      'culpab',
      'rencor',
      'herid',
      'ofens',
      'disculp',
      'restaur',
      'empat',
      'misericord',
      'compas',
      'bondad',
      'pacient',
      'pacienc',
    ],
    idioms: [
      'arreglar las cosas',
      'volver a hablar',
      'tender un puente',
      'dejar el orgullo',
      'cerrar heridas',
      'viejas heridas',
      'sanar heridas',
      'soltar el rencor',
      'empezar de cero',
      'volver a empezar',
      'segunda oportunidad',
      'cuidar a los tuyos',
      'en casa',
      'sin juzgar',
      'sin reproches',
      'pedir perdon',
      'dar la mano',
      'tratar con paciencia',
      'amar sin condiciones',
      'construir paz en casa',
      'volver a intentarlo juntos',
      'escuchar antes de responder',
      'hablar con suavidad',
      'te sigue queriendo',
    ],
    passageHints: [
      /\b1\s*corintios\s+13\b/,
      /\bjuan\s+3:16\b/,
      /\b1\s*juan\s+4\b/,
      /\b1\s*juan\s+1:9\b/,
      /\b2\s*corintios\s+5:17\b/,
      /\befesios\s+4:32\b/,
      /\bcolosenses\s+3:13\b/,
      /\bromanos\s+12:18\b/,
      /\bsantiago\s+1:19\b/,
    ],
  },
  guia: {
    exact: ['guia', 'rumbo', 'mapa', 'senda', 'paso', 'pasos', 'duda', 'dudas', 'norte', 'camino', 'caminos'],
    stems: [
      'guiar',
      'guiam',
      'sabid',
      'sabio',
      'sabia',
      'prudenc',
      'prudent',
      'discern',
      'clarid',
      'lucid',
      'decis',
      'decid',
      'eleg',
      'eleccion',
      'rumb',
      'vered',
      'direcc',
      'orient',
      'consej',
      'proposit',
      'plan',
      'proyect',
      'trabaj',
      'ofici',
      'vocacion',
      'incertid',
      'encrucij',
      'horizont',
      'lampar',
      'alumbr',
      'ilumin',
      'ensen',
      'entend',
      'encomiend',
      'futur',
    ],
    idioms: [
      'no saber que hacer',
      'que camino tomar',
      'dar el siguiente paso',
      'antes de decidir',
      'tomar una decision',
      'elegir rumbo',
      'ver con claridad',
      'mostrar el camino',
      'abrir caminos',
      'cerrar una etapa',
      'empezar una etapa',
      'en sus manos tus planes',
      'no ver el mapa',
      'mapa entero',
      'luz para el paso',
      'luz a mi camino',
      'a su tiempo',
      'esperar respuesta',
      'tiempo de espera',
      'buscar consejo',
      'sin apuro',
      'sin prisa',
      'buen futuro',
      'hacer bien tu parte',
      'bosquejo',
      'hablar en publico',
    ],
    passageHints: [
      /\bproverbios\s+3:5\b/,
      /\bproverbios\s+3:6\b/,
      /\bsalmos?\s+119:105\b/,
      /\bsalmos?\s+37:5\b/,
      /\bjeremias\s+29:11\b/,
      /\bsantiago\s+1:5\b/,
      /\bromanos\s+8:28\b/,
      /\bcolosenses\s+2:6\b/,
    ],
  },
};

function normalizeForTone(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}:\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(normalized: string): string[] {
  return normalized
    .replace(/:/g, ' ')
    .split(' ')
    .filter(Boolean);
}

/**
 * Normaliza y valida una señal de tono opcional (ej. recibida desde `/api/reflect`).
 */
export function normalizeToneId(raw: unknown): WordToneId | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if ((VALID_WORD_TONES as readonly string[]).includes(clean)) {
    return clean as WordToneId;
  }
  return undefined;
}

function scoreFieldForTone(
  normalizedText: string,
  tokens: string[],
  lexicon: ToneLexicon,
  fieldWeight: number
): number {
  if (!normalizedText) return 0;

  let rawScore = 0;
  const uniqueTokens = new Set(tokens);
  const matchedRoots = new Set<string>();

  // 1. Expresiones idiomáticas / metáforas de intención (evita doble conteo de subfrases anidadas)
  const matchedIdioms: string[] = [];
  const sortedIdioms = [...lexicon.idioms].sort((a, b) => b.length - a.length);
  for (const idiom of sortedIdioms) {
    if (
      normalizedText.includes(idiom) &&
      !matchedIdioms.some((longer) => longer.includes(idiom))
    ) {
      rawScore += 3.8;
      matchedIdioms.push(idiom);
    }
  }

  // 2. Palabras exactas (evita falsos positivos en palabras cortas)
  for (const word of lexicon.exact) {
    if (uniqueTokens.has(word)) {
      rawScore += 2.1;
      matchedRoots.add(word);
    }
  }

  // 3. Raíces morfológicas (prefix match en palabras >= 4 letras, contando cada raíz una vez por campo)
  for (const stem of lexicon.stems) {
    if (matchedRoots.has(stem)) continue;
    for (const token of uniqueTokens) {
      if (token.length >= 4 && token.startsWith(stem)) {
        rawScore += 1.8;
        matchedRoots.add(stem);
        break;
      }
    }
  }

  return rawScore * fieldWeight;
}

/**
 * Detector detallado con puntuación ponderada multicampo y desempate por margen de confianza.
 */
export function detectWordToneDetailed(input: WordToneInput): WordToneDetectionResult {
  const scores: Record<SpecificToneId, number> = {
    paz: 0,
    fuerza: 0,
    gratitud: 0,
    amor: 0,
    guia: 0,
  };

  // Campos públicos ponderados (nunca texto privado del usuario)
  const weightedFields: Array<{ text: string; weight: number }> = [
    { text: input.reflection || '', weight: 1.5 },
    { text: input.whatsappSummary || '', weight: 1.4 },
    { text: input.verseText || '', weight: 1.25 },
    { text: input.reference || '', weight: 0.9 },
  ];

  const primaryContextScores: Record<SpecificToneId, number> = {
    paz: 0,
    fuerza: 0,
    gratitud: 0,
    amor: 0,
    guia: 0,
  };

  for (const field of weightedFields) {
    if (!field.text.trim()) continue;
    const norm = normalizeForTone(field.text);
    const tokens = tokenizeWords(norm);
    for (const toneId of SPECIFIC_TONES) {
      const pts = scoreFieldForTone(norm, tokens, TONE_LEXICONS[toneId], field.weight);
      scores[toneId] += pts;
      if (field.weight >= 1.4) {
        primaryContextScores[toneId] += pts;
      }
    }
  }

  // Prior por referencia bíblica emblemática
  const normRef = normalizeForTone(input.reference || '');
  if (normRef) {
    for (const toneId of SPECIFIC_TONES) {
      if (TONE_LEXICONS[toneId].passageHints.some((rx) => rx.test(normRef))) {
        scores[toneId] += 2.8;
      }
    }
  }

  // Señal estructurada por fallbackId (cuando viene de ficha curada verificada)
  const fallbackId = (input.fallbackId || '').trim().toLowerCase();
  const fallbackMapped = fallbackId ? FALLBACK_ID_TO_TONE[fallbackId] : undefined;
  if (fallbackMapped) {
    scores[fallbackMapped] += 4.2;
  }

  // Señal suave por intent (sin forzar si el contexto dice otra cosa más clara)
  const intent = (input.intent || '').trim().toLowerCase();
  if (intent === 'gratitud') scores.gratitud += 3.2;
  else if (intent === 'crisis') scores.fuerza += 3.6;
  else if (intent === 'mensaje' || intent === 'estudio') scores.guia += 1.4;

  // Señal secundaria opcional `tone` recibida de `/api/reflect` (acotada a los 6 perfiles)
  const serverTone = normalizeToneId(input.tone);
  if (serverTone && serverTone !== 'general') {
    scores[serverTone] += 2.4;
  }

  const ranked = [...SPECIFIC_TONES].sort((a, b) => {
    const diff = scores[b] - scores[a];
    if (Math.abs(diff) > 0.001) return diff;
    // Desempate por evidencia en reflexión/resumen frente a versículo aislado
    return primaryContextScores[b] - primaryContextScores[a];
  });

  const topId = ranked[0];
  const secondId = ranked[1];
  const topScore = scores[topId];
  const secondScore = scores[secondId];
  const margin = topScore > 0 ? (topScore - secondScore) / topScore : 0;

  const MIN_CONFIDENCE_SCORE = 1.6;
  const AMBIGUITY_MARGIN = 0.12;

  if (topScore < MIN_CONFIDENCE_SCORE) {
    return {
      profile: WORD_TONES.general,
      scores,
      confidenceMargin: 0,
    };
  }

  // Si hay empate casi exacto entre dos tonos con evidencia moderada/baja:
  if (secondScore > 0 && margin < AMBIGUITY_MARGIN) {
    // 1. Desempatar con la señal secundaria del servidor si coincide con alguno de los dos
    if (serverTone && serverTone !== 'general' && (serverTone === topId || serverTone === secondId)) {
      return {
        profile: WORD_TONES[serverTone],
        scores,
        confidenceMargin: margin,
      };
    }
    // 2. Si ambas señales son débiles (< 3.5), es genuinamente ambiguo -> general
    if (topScore < 3.5) {
      return {
        profile: WORD_TONES.general,
        scores,
        confidenceMargin: margin,
      };
    }
  }

  return {
    profile: WORD_TONES[topId],
    scores,
    confidenceMargin: margin,
  };
}

/**
 * Devuelve el perfil de tono más adecuado para una palabra o versículo.
 */
export function detectWordTone(input: WordToneInput): WordToneProfile {
  return detectWordToneDetailed(input).profile;
}
