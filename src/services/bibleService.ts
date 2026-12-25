import dailyVersesData from '../data/daily-verses.json';
import type {
  BibleBookData,
  BibleIndex,
  BibleSearchMatch,
  DailyVerse,
} from '../types/bible';

const DAILY_VERSES: DailyVerse[] = dailyVersesData as DailyVerse[];

let indexCache: BibleIndex | null = null;
const bookCache = new Map<string, BibleBookData>();

interface NormalizedVerseEntry {
  chapter: number;
  verse: string;
  text: string;
  normText: string;
}
const normalizedBookCache = new Map<string, NormalizedVerseEntry[]>();

function getNormalizedVersesForBook(book: BibleBookData): NormalizedVerseEntry[] {
  const existing = normalizedBookCache.get(book.id);
  if (existing) return existing;

  const list: NormalizedVerseEntry[] = [];
  for (const chapter of book.chapters) {
    for (const verse of chapter.verses) {
      list.push({
        chapter: chapter.chapter,
        verse: verse.v,
        text: verse.t,
        normText: normalizeForSearch(verse.t),
      });
    }
  }
  normalizedBookCache.set(book.id, list);
  return list;
}

/**
 * Devuelve el "Versículo para hoy" rotado localmente según la fecha calendario
 * del dispositivo. Requiere 0 llamadas de red.
 */
export function getVerseOfTheDay(date: Date = new Date()): DailyVerse {
  const startOfEpochDay = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
  const idx = ((startOfEpochDay % DAILY_VERSES.length) + DAILY_VERSES.length) % DAILY_VERSES.length;
  return DAILY_VERSES[idx];
}

export async function getBibleIndex(): Promise<BibleIndex> {
  if (indexCache) return indexCache;
  const res = await fetch('/data/bible/books-index.json');
  if (!res.ok) {
    throw new Error('No se pudo cargar el índice de libros bíblicos.');
  }
  const data = (await res.json()) as BibleIndex;
  indexCache = data;
  return data;
}

export async function getBibleBook(bookId: string): Promise<BibleBookData> {
  const cached = bookCache.get(bookId);
  if (cached) return cached;

  const res = await fetch(`/data/bible/books/${encodeURIComponent(bookId)}.json`);
  if (!res.ok) {
    throw new Error(`No se pudo cargar el libro ${bookId}.`);
  }
  const data = (await res.json()) as BibleBookData;
  bookCache.set(bookId, data);
  return data;
}

function normalizeForSearch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export interface SearchProgress {
  scannedBooks: number;
  totalBooks: number;
  matches: BibleSearchMatch[];
  truncated: boolean;
}

/**
 * Busca palabras localmente sobre los 66 libros de spaonbv.
 * Carga los libros en lotes pequeños, aprovecha la caché en memoria y el Service Worker,
 * y respeta AbortSignal para cancelar búsquedas al escribir de nuevo.
 */
export async function searchBibleLocal(
  rawQuery: string,
  options: {
    maxResults?: number;
    signal?: AbortSignal;
    onProgress?: (progress: SearchProgress) => void;
  } = {}
): Promise<SearchProgress> {
  const { maxResults = 80, signal, onProgress } = options;
  const query = normalizeForSearch(rawQuery);
  const index = await getBibleIndex();

  if (query.length < 2) {
    return { scannedBooks: 0, totalBooks: index.books.length, matches: [], truncated: false };
  }

  const matches: BibleSearchMatch[] = [];
  let scannedBooks = 0;
  let truncated = false;
  const totalBooks = index.books.length;

  const BATCH_SIZE = 6;
  for (let i = 0; i < index.books.length; i += BATCH_SIZE) {
    if (signal?.aborted) {
      throw new DOMException('Búsqueda cancelada', 'AbortError');
    }

    const batch = index.books.slice(i, i + BATCH_SIZE);
    const loadedBooks = await Promise.all(batch.map((meta) => getBibleBook(meta.id)));

    if (signal?.aborted) {
      throw new DOMException('Búsqueda cancelada', 'AbortError');
    }

    for (const book of loadedBooks) {
      scannedBooks++;
      const displayBookName = book.id === 'PSA' ? 'Salmo' : book.name;
      const normalizedVerses = getNormalizedVersesForBook(book);

      for (const entry of normalizedVerses) {
        if (entry.normText.includes(query)) {
          matches.push({
            bookId: book.id,
            bookName: book.name,
            chapter: entry.chapter,
            verse: entry.verse,
            reference: `${displayBookName} ${entry.chapter}:${entry.verse}`,
            text: entry.text,
          });
          if (matches.length >= maxResults) {
            truncated = true;
            break;
          }
        }
      }
      if (truncated) break;
    }

    onProgress?.({
      scannedBooks,
      totalBooks,
      matches: [...matches],
      truncated,
    });

    if (truncated) break;
    // Ceder brevemente el hilo principal entre lotes para no trabar teléfonos sencillos
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  return { scannedBooks, totalBooks, matches, truncated };
}
