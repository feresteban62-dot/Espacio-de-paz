import type { BibleBookData, BibleIndex, BibleVerse } from '../types/bible';

export interface CitationInput {
  bookId: string;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
}

export interface VerifiedVerseQuote {
  bookId: string;
  bookName: string;
  chapter: number;
  verseLabel: string;
  firstVerseKey: string;
  reference: string;
  text: string;
  verses: BibleVerse[];
}

/**
 * Mapeo tolerante de códigos USFM, nombres y abreviaturas frecuentes (español e inglés)
 * hacia los 66 códigos USFM estándar del canon.
 */
const BOOK_ALIAS_ENTRIES: Array<[string, string[]]> = [
  ['GEN', ['gen', 'gn', 'genesis']],
  ['EXO', ['exo', 'ex', 'exodo', 'exodus']],
  ['LEV', ['lev', 'lv', 'levitico', 'leviticus']],
  ['NUM', ['num', 'nm', 'numeros', 'numbers']],
  ['DEU', ['deu', 'deut', 'dt', 'deuteronomio', 'deuteronomy']],
  ['JOS', ['jos', 'josue', 'josh', 'joshua']],
  ['JDG', ['jdg', 'jue', 'jueces', 'judg', 'judges']],
  ['RUT', ['rut', 'rt', 'ruth']],
  ['1SA', ['1sa', '1sam', '1 samuel', '1ra samuel', 'i samuel']],
  ['2SA', ['2sa', '2sam', '2 samuel', '2da samuel', 'ii samuel']],
  ['1KI', ['1ki', '1rey', '1 reyes', '1ra reyes', '1kgs', '1 kings', 'i reyes']],
  ['2KI', ['2ki', '2rey', '2 reyes', '2da reyes', '2kgs', '2 kings', 'ii reyes']],
  ['1CH', ['1ch', '1cro', '1 cronicas', '1chr', '1 chronicles', 'i cronicas']],
  ['2CH', ['2ch', '2cro', '2 cronicas', '2chr', '2 chronicles', 'ii cronicas']],
  ['EZR', ['ezr', 'esd', 'esdras', 'ezra']],
  ['NEH', ['neh', 'ne', 'nehemias', 'nehemiah']],
  ['EST', ['est', 'ester', 'esther']],
  ['JOB', ['job', 'jb']],
  ['PSA', ['psa', 'sal', 'salmo', 'salmos', 'ps', 'psalm', 'psalms']],
  ['PRO', ['pro', 'prov', 'pr', 'proverbio', 'proverbios', 'proverbs']],
  ['ECC', ['ecc', 'ecl', 'eclesiastes', 'ecclesiastes', 'qohelet']],
  ['SNG', ['sng', 'cant', 'cantares', 'cantar de los cantares', 'song', 'song of solomon', 'sos']],
  ['ISA', ['isa', 'is', 'isaias', 'isaiah']],
  ['JER', ['jer', 'jr', 'jeremias', 'jeremiah']],
  ['LAM', ['lam', 'lm', 'lamentaciones', 'lamentations']],
  ['EZK', ['ezk', 'eze', 'ez', 'ezequiel', 'ezek', 'ezekiel']],
  ['DAN', ['dan', 'dn', 'daniel']],
  ['HOS', ['hos', 'ose', 'os', 'oseas', 'hosea']],
  ['JOL', ['jol', 'joel', 'jl']],
  ['AMO', ['amo', 'amos', 'am']],
  ['OBA', ['oba', 'abd', 'abdias', 'obad', 'obadiah']],
  ['JON', ['jon', 'jonas', 'jonah']],
  ['MIC', ['mic', 'miq', 'miqueas', 'micah']],
  ['NAM', ['nam', 'nah', 'nahum', 'na']],
  ['HAB', ['hab', 'habacuc', 'habakkuk']],
  ['ZEP', ['zep', 'sof', 'sofonias', 'zeph', 'zephaniah']],
  ['HAG', ['hag', 'hageo', 'haggai', 'ageo']],
  ['ZEC', ['zec', 'zac', 'zacarias', 'zech', 'zechariah']],
  ['MAL', ['mal', 'malaquias', 'malachi']],
  ['MAT', ['mat', 'mt', 'mateo', 'matthew', 'matt']],
  ['MRK', ['mrk', 'mar', 'mc', 'mk', 'marcos', 'mark']],
  ['LUK', ['luk', 'luc', 'lc', 'lk', 'lucas', 'luke']],
  ['JHN', ['jhn', 'jn', 'juan', 'john', 'joh']],
  ['ACT', ['act', 'hch', 'hechos', 'hechos de los apostoles', 'acts']],
  ['ROM', ['rom', 'rm', 'ro', 'romanos', 'romans']],
  ['1CO', ['1co', '1cor', '1 corintios', '1ra corintios', '1 corinthians', 'i corintios']],
  ['2CO', ['2co', '2cor', '2 corintios', '2da corintios', '2 corinthians', 'ii corintios']],
  ['GAL', ['gal', 'ga', 'galatas', 'galatians']],
  ['EPH', ['eph', 'efe', 'ef', 'efesios', 'ephesians']],
  ['PHP', ['php', 'fil', 'flp', 'filipenses', 'phil', 'philippians']],
  ['COL', ['col', 'colosenses', 'colossians']],
  ['1TH', ['1th', '1tes', '1 tesalonicenses', '1thess', '1 thessalonians', 'i tesalonicenses']],
  ['2TH', ['2th', '2tes', '2 tesalonicenses', '2thess', '2 thessalonians', 'ii tesalonicenses']],
  ['1TI', ['1ti', '1tim', '1 timoteo', '1 timothy', 'i timoteo']],
  ['2TI', ['2ti', '2tim', '2 timoteo', '2 timothy', 'ii timoteo']],
  ['TIT', ['tit', 'tito', 'titus']],
  ['PHM', ['phm', 'flm', 'filemon', 'philemon']],
  ['HEB', ['heb', 'hebreos', 'hebrews']],
  ['JAS', ['jas', 'sant', 'stg', 'santiago', 'james']],
  ['1PE', ['1pe', '1ped', '1p', '1 pedro', '1 peter', 'i pedro']],
  ['2PE', ['2pe', '2ped', '2p', '2 pedro', '2 peter', 'ii pedro']],
  ['1JN', ['1jn', '1 juan', '1 john', '1jo', 'i juan']],
  ['2JN', ['2jn', '2 juan', '2 john', '2jo', 'ii juan']],
  ['3JN', ['3jn', '3 juan', '3 john', '3jo', 'iii juan']],
  ['JUD', ['jud', 'judas', 'jude']],
  ['REV', ['rev', 'apoc', 'ap', 'apocalipsis', 'revelation']],
];

function normalizeBookToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOOK_ALIAS_MAP = new Map<string, string>();
for (const [usfmId, aliases] of BOOK_ALIAS_ENTRIES) {
  BOOK_ALIAS_MAP.set(normalizeBookToken(usfmId), usfmId);
  for (const alias of aliases) {
    const normalized = normalizeBookToken(alias);
    BOOK_ALIAS_MAP.set(normalized, usfmId);
    BOOK_ALIAS_MAP.set(normalized.replace(/\s+/g, ''), usfmId);
  }
}

/**
 * Resuelve cualquier identificador, nombre o abreviatura hacia su código USFM canónico de 3 letras.
 */
export function resolveBookId(rawBookId: string): string | null {
  if (typeof rawBookId !== 'string' || !rawBookId.trim()) return null;
  const normalized = normalizeBookToken(rawBookId);
  return (
    BOOK_ALIAS_MAP.get(normalized) ??
    BOOK_ALIAS_MAP.get(normalized.replace(/\s+/g, '')) ??
    null
  );
}

/**
 * Parsea la clave de versículo en spaonbv (ej. "1" -> [1, 1], "11-12" -> [11, 12], "24-26" -> [24, 26]).
 */
export function parseVerseRangeKey(verseKey: string): { start: number; end: number } | null {
  const m = verseKey.trim().match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const start = Number.parseInt(m[1], 10);
  const end = m[2] ? Number.parseInt(m[2], 10) : start;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
    return null;
  }
  return { start, end };
}

/**
 * Extrae textualmente los versículos que solapan [verseStart, verseEnd] dentro de un libro
 * ya cargado de spaonbv. Soporta rangos combinados ("a-b") sin omitir ni duplicar texto.
 */
export function extractLiteralPassageFromBook(
  book: BibleBookData,
  chapterNum: number,
  verseStart: number,
  verseEnd: number = verseStart
): VerifiedVerseQuote | null {
  if (!Number.isInteger(chapterNum) || chapterNum < 1) return null;
  if (!Number.isInteger(verseStart) || verseStart < 1) return null;
  if (!Number.isInteger(verseEnd) || verseEnd < 1) return null;

  const reqStart = Math.min(verseStart, verseEnd);
  const reqEnd = Math.max(verseStart, verseEnd);

  const chapterObj = book.chapters.find((c) => c.chapter === chapterNum);
  if (!chapterObj) return null;

  const matched: Array<{ verse: BibleVerse; start: number; end: number }> = [];

  for (const verse of chapterObj.verses) {
    const parsed = parseVerseRangeKey(verse.v);
    if (!parsed) continue;
    // Criterio exacto de solapamiento de intervalos: [parsed.start, parsed.end] ∩ [reqStart, reqEnd] ≠ ∅
    if (parsed.start <= reqEnd && parsed.end >= reqStart) {
      matched.push({ verse, start: parsed.start, end: parsed.end });
    }
  }

  if (matched.length === 0) return null;

  const actualStart = matched[0].start;
  const actualEnd = matched[matched.length - 1].end;
  const verseLabel = actualStart === actualEnd ? String(actualStart) : `${actualStart}-${actualEnd}`;
  const displayBookName = book.id === 'PSA' ? 'Salmo' : book.name;

  return {
    bookId: book.id,
    bookName: book.name,
    chapter: chapterNum,
    verseLabel,
    firstVerseKey: matched[0].verse.v,
    reference: `${displayBookName} ${chapterNum}:${verseLabel}`,
    text: matched.map((m) => m.verse.t).join(' '),
    verses: matched.map((m) => m.verse),
  };
}

/**
 * Valida una lista de citas crudas contra books-index.json y los JSON de spaonbv.
 * Descarta silenciosamente cualquier cita inválida o alucinada y elimina duplicados.
 */
export async function validateAndResolveReferences(
  rawReferences: CitationInput[],
  loaders: {
    getIndex: () => Promise<BibleIndex>;
    getBook: (bookId: string) => Promise<BibleBookData>;
  }
): Promise<VerifiedVerseQuote[]> {
  if (!Array.isArray(rawReferences) || rawReferences.length === 0) {
    return [];
  }

  const index = await loaders.getIndex();
  const metaById = new Map(index.books.map((b) => [b.id, b]));
  const seenKeys = new Set<string>();
  const verified: VerifiedVerseQuote[] = [];

  for (const ref of rawReferences) {
    if (!ref || typeof ref !== 'object') continue;
    const canonicalId = resolveBookId(ref.bookId);
    if (!canonicalId) continue;

    const meta = metaById.get(canonicalId);
    if (!meta) continue;

    const chapter = Number(ref.chapter);
    const verseStart = Number(ref.verseStart);
    const verseEnd = ref.verseEnd === undefined ? verseStart : Number(ref.verseEnd);

    if (
      !Number.isInteger(chapter) ||
      chapter < 1 ||
      chapter > meta.chapters ||
      !Number.isInteger(verseStart) ||
      verseStart < 1 ||
      !Number.isInteger(verseEnd) ||
      verseEnd < 1
    ) {
      continue;
    }

    let book: BibleBookData;
    try {
      book = await loaders.getBook(canonicalId);
    } catch {
      continue;
    }

    const quote = extractLiteralPassageFromBook(book, chapter, verseStart, verseEnd);
    if (!quote) continue;

    const dedupeKey = `${quote.bookId}:${quote.chapter}:${quote.verseLabel}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    verified.push(quote);
  }

  return verified;
}
