#!/usr/bin/env node
/**
 * Descarga, convierte y audita la Biblia oficial:
 *   Biblica® Open Nueva Biblia Viva 2008 (ID: spaonbv, CC BY-SA 4.0)
 *
 * Salidas:
 *   - public/data/bible/books-index.json
 *   - public/data/bible/books/<BOOK_ID>.json (66 archivos)
 *   - src/data/daily-verses.json (versículos curados extraídos literalmente del JSON auditado)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CACHE_DIR = path.join(__dirname, '.cache');
const ZIP_PATH = path.join(CACHE_DIR, 'spaonbv_usfm.zip');
const OUT_BIBLE_DIR = path.join(ROOT_DIR, 'public', 'data', 'bible');
const OUT_BOOKS_DIR = path.join(OUT_BIBLE_DIR, 'books');
const OUT_INDEX_PATH = path.join(OUT_BIBLE_DIR, 'books-index.json');
const OUT_DAILY_PATH = path.join(ROOT_DIR, 'src', 'data', 'daily-verses.json');

const SOURCE_URLS = [
  'https://ebible.org/Scriptures/spaonbv_usfm.zip',
  'https://ebible.org/get/spaonbv_usfm.zip',
];

/**
 * Canon estándar de 66 libros (39 Antiguo Testamento + 27 Nuevo Testamento)
 * con códigos USFM estándar para validación estricta de citas.
 */
const CANON_BOOKS = [
  // Antiguo Testamento (39)
  { id: 'GEN', name: 'Génesis', shortName: 'Gén', testament: 'AT' },
  { id: 'EXO', name: 'Éxodo', shortName: 'Éxo', testament: 'AT' },
  { id: 'LEV', name: 'Levítico', shortName: 'Lev', testament: 'AT' },
  { id: 'NUM', name: 'Números', shortName: 'Núm', testament: 'AT' },
  { id: 'DEU', name: 'Deuteronomio', shortName: 'Deut', testament: 'AT' },
  { id: 'JOS', name: 'Josué', shortName: 'Jos', testament: 'AT' },
  { id: 'JDG', name: 'Jueces', shortName: 'Jue', testament: 'AT' },
  { id: 'RUT', name: 'Rut', shortName: 'Rut', testament: 'AT' },
  { id: '1SA', name: '1 Samuel', shortName: '1 Sam', testament: 'AT' },
  { id: '2SA', name: '2 Samuel', shortName: '2 Sam', testament: 'AT' },
  { id: '1KI', name: '1 Reyes', shortName: '1 Rey', testament: 'AT' },
  { id: '2KI', name: '2 Reyes', shortName: '2 Rey', testament: 'AT' },
  { id: '1CH', name: '1 Crónicas', shortName: '1 Cró', testament: 'AT' },
  { id: '2CH', name: '2 Crónicas', shortName: '2 Cró', testament: 'AT' },
  { id: 'EZR', name: 'Esdras', shortName: 'Esd', testament: 'AT' },
  { id: 'NEH', name: 'Nehemías', shortName: 'Neh', testament: 'AT' },
  { id: 'EST', name: 'Ester', shortName: 'Est', testament: 'AT' },
  { id: 'JOB', name: 'Job', shortName: 'Job', testament: 'AT' },
  { id: 'PSA', name: 'Salmos', shortName: 'Sal', testament: 'AT' },
  { id: 'PRO', name: 'Proverbios', shortName: 'Prov', testament: 'AT' },
  { id: 'ECC', name: 'Eclesiastés', shortName: 'Ecl', testament: 'AT' },
  { id: 'SNG', name: 'Cantares', shortName: 'Cant', testament: 'AT' },
  { id: 'ISA', name: 'Isaías', shortName: 'Isa', testament: 'AT' },
  { id: 'JER', name: 'Jeremías', shortName: 'Jer', testament: 'AT' },
  { id: 'LAM', name: 'Lamentaciones', shortName: 'Lam', testament: 'AT' },
  { id: 'EZK', name: 'Ezequiel', shortName: 'Eze', testament: 'AT' },
  { id: 'DAN', name: 'Daniel', shortName: 'Dan', testament: 'AT' },
  { id: 'HOS', name: 'Oseas', shortName: 'Ose', testament: 'AT' },
  { id: 'JOL', name: 'Joel', shortName: 'Joel', testament: 'AT' },
  { id: 'AMO', name: 'Amós', shortName: 'Amós', testament: 'AT' },
  { id: 'OBA', name: 'Abdías', shortName: 'Abd', testament: 'AT' },
  { id: 'JON', name: 'Jonás', shortName: 'Jon', testament: 'AT' },
  { id: 'MIC', name: 'Miqueas', shortName: 'Miq', testament: 'AT' },
  { id: 'NAM', name: 'Nahúm', shortName: 'Nah', testament: 'AT' },
  { id: 'HAB', name: 'Habacuc', shortName: 'Hab', testament: 'AT' },
  { id: 'ZEP', name: 'Sofonías', shortName: 'Sof', testament: 'AT' },
  { id: 'HAG', name: 'Hageo', shortName: 'Hag', testament: 'AT' },
  { id: 'ZEC', name: 'Zacarías', shortName: 'Zac', testament: 'AT' },
  { id: 'MAL', name: 'Malaquías', shortName: 'Mal', testament: 'AT' },

  // Nuevo Testamento (27)
  { id: 'MAT', name: 'Mateo', shortName: 'Mat', testament: 'NT' },
  { id: 'MRK', name: 'Marcos', shortName: 'Mar', testament: 'NT' },
  { id: 'LUK', name: 'Lucas', shortName: 'Luc', testament: 'NT' },
  { id: 'JHN', name: 'Juan', shortName: 'Juan', testament: 'NT' },
  { id: 'ACT', name: 'Hechos', shortName: 'Hch', testament: 'NT' },
  { id: 'ROM', name: 'Romanos', shortName: 'Rom', testament: 'NT' },
  { id: '1CO', name: '1 Corintios', shortName: '1 Cor', testament: 'NT' },
  { id: '2CO', name: '2 Corintios', shortName: '2 Cor', testament: 'NT' },
  { id: 'GAL', name: 'Gálatas', shortName: 'Gál', testament: 'NT' },
  { id: 'EPH', name: 'Efesios', shortName: 'Efe', testament: 'NT' },
  { id: 'PHP', name: 'Filipenses', shortName: 'Fil', testament: 'NT' },
  { id: 'COL', name: 'Colosenses', shortName: 'Col', testament: 'NT' },
  { id: '1TH', name: '1 Tesalonicenses', shortName: '1 Tes', testament: 'NT' },
  { id: '2TH', name: '2 Tesalonicenses', shortName: '2 Tes', testament: 'NT' },
  { id: '1TI', name: '1 Timoteo', shortName: '1 Tim', testament: 'NT' },
  { id: '2TI', name: '2 Timoteo', shortName: '2 Tim', testament: 'NT' },
  { id: 'TIT', name: 'Tito', shortName: 'Tito', testament: 'NT' },
  { id: 'PHM', name: 'Filemón', shortName: 'Flm', testament: 'NT' },
  { id: 'HEB', name: 'Hebreos', shortName: 'Heb', testament: 'NT' },
  { id: 'JAS', name: 'Santiago', shortName: 'Sant', testament: 'NT' },
  { id: '1PE', name: '1 Pedro', shortName: '1 Ped', testament: 'NT' },
  { id: '2PE', name: '2 Pedro', shortName: '2 Ped', testament: 'NT' },
  { id: '1JN', name: '1 Juan', shortName: '1 Jn', testament: 'NT' },
  { id: '2JN', name: '2 Juan', shortName: '2 Jn', testament: 'NT' },
  { id: '3JN', name: '3 Juan', shortName: '3 Jn', testament: 'NT' },
  { id: 'JUD', name: 'Judas', shortName: 'Jud', testament: 'NT' },
  { id: 'REV', name: 'Apocalipsis', shortName: 'Apoc', testament: 'NT' },
];

const CANON_MAP = new Map(CANON_BOOKS.map((b, idx) => [b.id, { ...b, order: idx + 1 }]));

/**
 * Lista curada de referencias reales para "Versículo para hoy".
 * El texto se extrae 100% literalmente del JSON auditado (nunca generado por IA).
 */
const CURATED_DAILY_REFS = [
  { bookId: 'PSA', chapter: 23, verse: 1 },
  { bookId: 'JHN', chapter: 14, verse: 27 },
  { bookId: 'ISA', chapter: 41, verse: 10 },
  { bookId: 'MAT', chapter: 11, verse: 28 },
  { bookId: 'PHP', chapter: 4, verse: 6 },
  { bookId: 'PSA', chapter: 46, verse: 1 },
  { bookId: 'JER', chapter: 29, verse: 11 },
  { bookId: 'ROM', chapter: 8, verse: 28 },
  { bookId: 'PRO', chapter: 3, verse: 5 },
  { bookId: 'PSA', chapter: 121, verse: 1 },
  { bookId: 'JOS', chapter: 1, verse: 9 },
  { bookId: 'PSA', chapter: 91, verse: 1 },
  { bookId: 'JHN', chapter: 3, verse: 16 },
  { bookId: 'ISA', chapter: 40, verse: 31 },
  { bookId: 'PSA', chapter: 27, verse: 1 },
  { bookId: 'PSA', chapter: 16, verse: 11 },
  { bookId: 'PSA', chapter: 118, verse: 24 },
  { bookId: 'PSA', chapter: 34, verse: 18 },
  { bookId: 'MAT', chapter: 6, verse: 34 },
  { bookId: 'ROM', chapter: 15, verse: 13 },
  { bookId: 'PSA', chapter: 55, verse: 22 },
  { bookId: 'ISA', chapter: 26, verse: 3 },
  { bookId: '1PE', chapter: 5, verse: 7 },
  { bookId: 'PSA', chapter: 119, verse: 105 },
  { bookId: 'JHN', chapter: 16, verse: 33 },
  { bookId: 'PSA', chapter: 139, verse: 1 },
  { bookId: 'PHP', chapter: 4, verse: 13 },
  { bookId: 'NUM', chapter: 6, verse: 24 },
  { bookId: 'PSA', chapter: 37, verse: 5 },
  { bookId: 'HEB', chapter: 13, verse: 8 },
  { bookId: 'REV', chapter: 21, verse: 4 },
];

/**
 * Lector ZIP minimalista sin dependencias externas (soporta Stored=0 y Deflate=8).
 */
function readZipEntries(buffer) {
  const EOCD_SIG = 0x06054b50;
  const CD_SIG = 0x02014b50;
  const LFH_SIG = 0x04034b50;

  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Archivo ZIP inválido: no se encontró End of Central Directory.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  const entries = [];
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(ptr) !== CD_SIG) {
      throw new Error(`Entrada inválida en Central Directory en offset ${ptr}.`);
    }
    const compressionMethod = buffer.readUInt16LE(ptr + 10);
    const compressedSize = buffer.readUInt32LE(ptr + 20);
    const uncompressedSize = buffer.readUInt32LE(ptr + 24);
    const fileNameLength = buffer.readUInt16LE(ptr + 28);
    const extraLength = buffer.readUInt16LE(ptr + 30);
    const commentLength = buffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = buffer.readUInt32LE(ptr + 42);

    const name = buffer.subarray(ptr + 46, ptr + 46 + fileNameLength).toString('utf8');
    ptr += 46 + fileNameLength + extraLength + commentLength;

    if (name.endsWith('/')) continue;

    if (buffer.readUInt32LE(localHeaderOffset) !== LFH_SIG) {
      throw new Error(`Local File Header inválido para ${name}.`);
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = buffer.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (compressionMethod === 0) {
      data = rawData;
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(rawData);
    } else {
      throw new Error(`Método de compresión ZIP no soportado (${compressionMethod}) en ${name}.`);
    }

    if (data.length !== uncompressedSize) {
      throw new Error(`Tamaño descomprimido inesperado en ${name}: ${data.length} vs ${uncompressedSize}.`);
    }

    entries.push({ name, data });
  }

  return entries;
}

async function downloadOfficialZip(forceDownload = false) {
  await fs.mkdir(CACHE_DIR, { recursive: true });

  if (!forceDownload) {
    try {
      const stat = await fs.stat(ZIP_PATH);
      if (stat.size > 100_000) {
        console.log(`Usando archivo ZIP oficial en caché: ${ZIP_PATH} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
        return await fs.readFile(ZIP_PATH);
      }
    } catch {
      // No existe en caché todavía
    }
  }

  let lastError = null;
  for (const url of SOURCE_URLS) {
    console.log(`Descargando spaonbv oficial desde: ${url}`);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        headers: {
          'User-Agent': 'EspacioDePaz-BibleAudit/1.0 (+https://open.bible)',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const arrBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (buf.length < 100_000 || buf.readUInt16LE(0) !== 0x4b50) {
        throw new Error(`El archivo recibido (${buf.length} bytes) no parece ser un ZIP válido.`);
      }
      await fs.writeFile(ZIP_PATH, buf);
      console.log(`Descarga completada: ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
      return buf;
    } catch (err) {
      lastError = err;
      console.warn(`Fallo al descargar desde ${url}: ${err.message}`);
    }
  }

  throw new Error(`No se pudo descargar spaonbv_usfm.zip. Último error: ${lastError?.message}`);
}

/**
 * Limpia un bloque inline USFM (notas al pie, referencias cruzadas, atributos y etiquetas de carácter).
 */
function stripInlineUsfm(rawText) {
  let text = rawText;

  // 1. Eliminar bloques completos de notas al pie, notas finales, referencias cruzadas, figuras y citas inline
  text = text.replace(/\\fe\s[\s\S]*?\\fe\*/g, ' ');
  text = text.replace(/\\f\s[\s\S]*?\\f\*/g, ' ');
  text = text.replace(/\\x\s[\s\S]*?\\x\*/g, ' ');
  text = text.replace(/\\fig\s[\s\S]*?\\fig\*/g, ' ');
  text = text.replace(/\\rq\s[\s\S]*?\\rq\*/g, ' ');

  // 2. Desenvolver marcadores de palabra con atributos: \w texto|strong="..."\w* -> texto
  text = text.replace(/\\\+?w\s+([^\\|]*?)\|[^\\]*?\\\+?w\*/g, '$1');

  // 3. Desenvolver cualquier otro marcador con atributo |... antes de su cierre
  text = text.replace(/\\\+?[a-z]+[0-9]?\s+([^\\|]*?)\|[^\\]*?\\\+?[a-z]+[0-9]?\*/g, '$1');

  // 4. Eliminar marcadores de cierre de estilo de carácter (\wj*, \nd*, \+add*, etc.)
  text = text.replace(/\\\+?[a-z]+[0-9]?\*/g, '');

  // 5. Eliminar marcadores de apertura de estilo de carácter (\wj , \nd , \qs , \+it , etc.)
  text = text.replace(/\\\+?[a-z]+[0-9]?(?=\s|$)/g, '');

  // 6. Limpiar separadores especiales USFM (~ espacio duro, // salto poético opcional)
  text = text.replace(/~/g, ' ');
  text = text.replace(/\/\//g, ' ');

  // 7. Normalizar espacios en blanco
  text = text
    .replace(/\r?\n/g, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?»”)\]])/g, '$1')
    .replace(/([¡¿«“(\[])\s+/g, '$1')
    .trim();

  return text;
}

/**
 * Marcadores de línea USFM que NO forman parte del texto del versículo
 * (encabezados, títulos de sección, referencias paralelas, introducciones, etc.).
 */
const SKIP_LINE_MARKERS = new Set([
  'id', 'ide', 'sts', 'rem', 'h', 'h1', 'h2', 'h3',
  'toc1', 'toc2', 'toc3', 'toca1', 'toca2', 'toca3',
  'imt', 'imt1', 'imt2', 'imt3', 'imt4', 'imte', 'imte1', 'imte2',
  'is', 'is1', 'is2', 'is3',
  'ip', 'ipi', 'im', 'imi', 'ipq', 'imq', 'ipr', 'iq', 'iq1', 'iq2', 'iq3', 'ib',
  'ili', 'ili1', 'ili2', 'iot', 'io', 'io1', 'io2', 'io3', 'io4', 'iex', 'ie',
  'mt', 'mt1', 'mt2', 'mt3', 'mt4', 'mte', 'mte1', 'mte2',
  'ms', 'ms1', 'ms2', 'ms3', 'mr',
  's', 's1', 's2', 's3', 's4', 'sr', 'r', 'd', 'sp', 'sd', 'sd1', 'sd2', 'sd3', 'sd4',
  'cl', 'cp', 'cd', 'qa', 'restore', 'lit', 'pb', 'usfm',
]);

/**
 * Parsea un archivo USFM completo y retorna { bookId, sourceTitle, chapters }.
 */
function parseUsfmBook(content, fileName) {
  // Quitar BOM si existe
  const cleanContent = content.replace(/^\uFEFF/, '');

  // Eliminar notas multilínea antes de dividir por líneas, para no cortar \f ... \f* a mitad de línea
  const withoutMultilineNotes = cleanContent
    .replace(/\\fe\s[\s\S]*?\\fe\*/g, '')
    .replace(/\\f\s[\s\S]*?\\f\*/g, '')
    .replace(/\\x\s[\s\S]*?\\x\*/g, '')
    .replace(/\\fig\s[\s\S]*?\\fig\*/g, '')
    .replace(/\\rq\s[\s\S]*?\\rq\*/g, '');

  const lines = withoutMultilineNotes.split(/\r?\n/);

  let bookId = null;
  let sourceTitle = null;
  let currentChapter = 0;
  let currentVerseKey = null;
  let inVerse = false;

  /** @type {Map<number, Array<{ number: string, sortNum: number, rawParts: string[] }>>} */
  const chaptersMap = new Map();
  /** @type {Map<string, { number: string, sortNum: number, rawParts: string[] }>} */
  let currentChapterVerseMap = null;

  function appendToCurrentVerse(snippet) {
    if (!inVerse || !currentChapter || !currentVerseKey || !currentChapterVerseMap) return;
    const trimmed = snippet.trim();
    if (!trimmed) return;
    const entry = currentChapterVerseMap.get(currentVerseKey);
    if (entry) {
      entry.rawParts.push(trimmed);
    }
  }

  function startVerse(verseToken, restText) {
    if (!currentChapter) {
      throw new Error(`Versículo \\v ${verseToken} encontrado antes de cualquier capítulo \\c en ${fileName}`);
    }
    const cleanToken = verseToken.trim();
    // Validar formato de número de versículo (ej: "1", "1-2", "1a")
    const numMatch = cleanToken.match(/^(\d+)(?:-(\d+))?([a-z])?$/i);
    if (!numMatch) {
      throw new Error(`Número de versículo inesperado "${cleanToken}" en ${bookId || fileName} cap. ${currentChapter}`);
    }
    const sortNum = Number.parseInt(numMatch[1], 10);

    if (currentChapterVerseMap.has(cleanToken)) {
      throw new Error(`Referencia duplicada detectada durante el parseo: ${bookId} ${currentChapter}:${cleanToken}`);
    }

    const entry = {
      number: cleanToken,
      sortNum,
      rawParts: [],
    };
    currentChapterVerseMap.set(cleanToken, entry);
    chaptersMap.get(currentChapter).push(entry);
    currentVerseKey = cleanToken;
    inVerse = true;

    if (restText && restText.trim()) {
      entry.rawParts.push(restText.trim());
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Verificar si la línea comienza con un marcador USFM
    const markerMatch = line.match(/^\\([a-z0-9]+)(?:\s+(.*))?$/i);

    if (markerMatch) {
      const marker = markerMatch[1].toLowerCase();
      const rest = (markerMatch[2] || '').trim();

      if (marker === 'id') {
        const idToken = rest.split(/\s+/)[0]?.toUpperCase();
        bookId = idToken || null;
        continue;
      }

      if (marker === 'h' || marker === 'toc2') {
        if (!sourceTitle && rest) {
          sourceTitle = stripInlineUsfm(rest);
        }
        continue;
      }

      if (marker === 'c') {
        const chNum = Number.parseInt(rest.split(/\s+/)[0], 10);
        if (!Number.isInteger(chNum) || chNum <= 0) {
          throw new Error(`Número de capítulo inválido "\\c ${rest}" en ${bookId || fileName}`);
        }
        if (chaptersMap.has(chNum)) {
          throw new Error(`Capítulo duplicado ${bookId} ${chNum}`);
        }
        currentChapter = chNum;
        currentVerseKey = null;
        inVerse = false;
        chaptersMap.set(chNum, []);
        currentChapterVerseMap = new Map();
        continue;
      }

      if (SKIP_LINE_MARKERS.has(marker)) {
        // Si es un título de sección (\s, \ms, \r, \d, etc.), pausamos la continuación de versículo
        // para que líneas sin marcador debajo de un subtítulo no se peguen al versículo anterior.
        inVerse = false;
        continue;
      }

      if (marker === 'v') {
        // Una línea puede contener uno o incluso varios \v inline (poco común, pero lo soportamos)
        const segments = line.split(/(?=\\v\s+)/);
        for (const seg of segments) {
          const vm = seg.trim().match(/^\\v\s+(\S+)(?:\s+([\s\S]*))?$/);
          if (vm) {
            startVerse(vm[1], vm[2] || '');
          } else if (seg.trim()) {
            appendToCurrentVerse(seg);
          }
        }
        continue;
      }

      // Marcadores de párrafo/poesía (\p, \q, \q1, \q2, \m, \pi, \li1, \b, \nb, etc.)
      // Pueden contener \v inline en la misma línea (ej: "\q1 \v 2 texto...")
      if (/\\v\s+/.test(rest)) {
        const parts = rest.split(/(?=\\v\s+)/);
        for (const part of parts) {
          const trimmedPart = part.trim();
          const vm = trimmedPart.match(/^\\v\s+(\S+)(?:\s+([\s\S]*))?$/);
          if (vm) {
            startVerse(vm[1], vm[2] || '');
          } else if (trimmedPart) {
            appendToCurrentVerse(trimmedPart);
          }
        }
      } else if (rest) {
        appendToCurrentVerse(rest);
      }
      continue;
    }

    // Línea de texto plano sin marcador inicial: puede tener \v inline o continuar el versículo actual
    if (/\\v\s+/.test(line)) {
      const parts = line.split(/(?=\\v\s+)/);
      for (const part of parts) {
        const trimmedPart = part.trim();
        const vm = trimmedPart.match(/^\\v\s+(\S+)(?:\s+([\s\S]*))?$/);
        if (vm) {
          startVerse(vm[1], vm[2] || '');
        } else if (trimmedPart) {
          appendToCurrentVerse(trimmedPart);
        }
      }
    } else {
      appendToCurrentVerse(line);
    }
  }

  // Construir arreglo ordenado de capítulos y limpiar textos
  const sortedChapterNums = [...chaptersMap.keys()].sort((a, b) => a - b);
  const chapters = sortedChapterNums.map((chNum) => {
    const rawVerses = chaptersMap.get(chNum);
    const verses = rawVerses.map((v) => ({
      v: v.number,
      t: stripInlineUsfm(v.rawParts.join(' ')),
    }));
    return {
      chapter: chNum,
      verses,
    };
  });

  return { bookId, sourceTitle, chapters };
}

/**
 * Audita rigurosamente toda la Biblia generada y devuelve un reporte detallado.
 */
function auditBible(books) {
  const errors = [];
  const warnings = [];
  const seenRefs = new Set();

  let totalChapters = 0;
  let totalVerses = 0;
  let emptyVerses = 0;
  let missingChapters = 0;
  let duplicateRefs = 0;
  let corruptedEntries = 0;
  let bridgedVerses = 0;

  // 1. Verificar exactamente 66 libros del canon estándar
  if (books.length !== 66) {
    errors.push(`Se esperaban exactamente 66 libros, pero se encontraron ${books.length}.`);
  }

  const otCount = books.filter((b) => b.testament === 'AT').length;
  const ntCount = books.filter((b) => b.testament === 'NT').length;
  if (otCount !== 39 || ntCount !== 27) {
    errors.push(`Distribución incorrecta de testamentos: AT=${otCount} (esperado 39), NT=${ntCount} (esperado 27).`);
  }

  const foundIds = new Set(books.map((b) => b.id));
  for (const canon of CANON_BOOKS) {
    if (!foundIds.has(canon.id)) {
      errors.push(`Falta el libro canónico: ${canon.id} (${canon.name}).`);
    }
  }

  // Patrones de corrupción o etiquetas USFM sin limpiar
  const CORRUPTION_PATTERNS = [
    { name: 'barra invertida / etiqueta USFM', regex: /\\/ },
    { name: 'carácter de reemplazo UTF-8 (U+FFFD)', regex: /\uFFFD/ },
    { name: 'carácter de control', regex: /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/ },
    { name: 'pipe de atributo USFM sin limpiar', regex: /\|/ },
    { name: 'asterisco de cierre USFM sospechoso', regex: /[a-z0-9]\*/i },
  ];

  const bookStats = [];

  for (const book of books) {
    const chCount = book.chapters.length;
    totalChapters += chCount;
    let bookVerseCount = 0;

    if (chCount === 0) {
      errors.push(`Libro ${book.id} (${book.name}) no tiene capítulos.`);
    }

    // Comprobar secuencia de capítulos 1..N sin huecos
    for (let i = 0; i < chCount; i++) {
      const expectedChapter = i + 1;
      const actualChapter = book.chapters[i].chapter;
      if (actualChapter !== expectedChapter) {
        missingChapters++;
        errors.push(`Secuencia de capítulos rota en ${book.id}: esperado capítulo ${expectedChapter}, encontrado ${actualChapter}.`);
      }

      const chapterObj = book.chapters[i];
      if (!chapterObj.verses || chapterObj.verses.length === 0) {
        errors.push(`Capítulo sin versículos: ${book.id} ${actualChapter}.`);
      }

      for (const verse of chapterObj.verses) {
        bookVerseCount++;
        totalVerses++;

        const refKey = `${book.id} ${actualChapter}:${verse.v}`;
        if (seenRefs.has(refKey)) {
          duplicateRefs++;
          errors.push(`Referencia duplicada: ${refKey}`);
        } else {
          seenRefs.add(refKey);
        }

        if (verse.v.includes('-')) {
          bridgedVerses++;
        }

        if (!verse.t || verse.t.trim().length === 0) {
          emptyVerses++;
          errors.push(`Versículo vacío: ${refKey}`);
        } else {
          for (const pattern of CORRUPTION_PATTERNS) {
            if (pattern.regex.test(verse.t)) {
              corruptedEntries++;
              errors.push(`Posible corrupción (${pattern.name}) en ${refKey}: "${verse.t.slice(0, 120)}"`);
            }
          }
        }
      }
    }

    bookStats.push({
      order: book.order,
      id: book.id,
      name: book.name,
      testament: book.testament,
      chapters: chCount,
      verses: bookVerseCount,
    });
  }

  if (bridgedVerses > 0) {
    warnings.push(
      `Nota editorial de spaonbv: existen ${bridgedVerses} versículos combinados en rango (ej. "1-2"), propios de la traducción dinámica ONBV.`
    );
  }

  return {
    ok: errors.length === 0,
    totalBooks: books.length,
    otCount,
    ntCount,
    totalChapters,
    totalVerses,
    emptyVerses,
    missingChapters,
    duplicateRefs,
    corruptedEntries,
    bridgedVerses,
    bookStats,
    errors,
    warnings,
  };
}

function getVerseText(booksById, bookId, chapterNum, verseNum) {
  const book = booksById.get(bookId);
  if (!book) return null;
  const chapter = book.chapters.find((c) => c.chapter === chapterNum);
  if (!chapter) return null;

  const exact = chapter.verses.find((v) => v.v === String(verseNum));
  if (exact) {
    return { verseLabel: exact.v, text: exact.t };
  }

  // Soportar caso de versículo combinado en rango (ej. "1-2" contiene al 1)
  const ranged = chapter.verses.find((v) => {
    const m = v.v.match(/^(\d+)-(\d+)$/);
    if (!m) return false;
    const start = Number.parseInt(m[1], 10);
    const end = Number.parseInt(m[2], 10);
    return verseNum >= start && verseNum <= end;
  });
  if (ranged) {
    return { verseLabel: ranged.v, text: ranged.t };
  }
  return null;
}

async function main() {
  const forceDownload = process.argv.includes('--force');

  console.log('====================================================================');
  console.log('  CONVERSIÓN Y AUDITORÍA BÍBLICA: Biblica® Open Nueva Biblia Viva');
  console.log('  Traducción ID: spaonbv | Licencia: CC BY-SA 4.0');
  console.log('====================================================================\n');

  const zipBuffer = await downloadOfficialZip(forceDownload);
  const entries = readZipEntries(zipBuffer);
  console.log(`Entradas encontradas en el ZIP: ${entries.length}`);

  const usfmEntries = entries.filter((e) => /\.(usfm|sfm)$/i.test(e.name));
  console.log(`Archivos USFM/SFM detectados: ${usfmEntries.length}\n`);

  if (usfmEntries.length === 0) {
    throw new Error('El archivo ZIP no contiene archivos .usfm/.sfm.');
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parsedById = new Map();
  const ignoredNonCanon = [];

  for (const entry of usfmEntries) {
    let text;
    try {
      text = decoder.decode(entry.data);
    } catch (err) {
      throw new Error(`Error de codificación UTF-8 en ${entry.name}: ${err.message}`);
    }

    const parsed = parseUsfmBook(text, entry.name);
    if (!parsed.bookId) {
      ignoredNonCanon.push(entry.name);
      continue;
    }

    const canonMeta = CANON_MAP.get(parsed.bookId);
    if (!canonMeta) {
      ignoredNonCanon.push(`${entry.name} (${parsed.bookId})`);
      continue;
    }

    if (parsedById.has(parsed.bookId)) {
      throw new Error(`Libro duplicado en ZIP: ${parsed.bookId} (${entry.name})`);
    }

    parsedById.set(parsed.bookId, {
      order: canonMeta.order,
      id: canonMeta.id,
      name: canonMeta.name,
      shortName: canonMeta.shortName,
      sourceTitle: parsed.sourceTitle || canonMeta.name,
      testament: canonMeta.testament,
      chapters: parsed.chapters,
    });
  }

  if (ignoredNonCanon.length > 0) {
    console.log(`Archivos auxiliares/no canónicos omitidos: ${ignoredNonCanon.join(', ')}\n`);
  }

  // Ordenar según el canon estándar de 66 libros
  const orderedBooks = CANON_BOOKS.map((c) => parsedById.get(c.id)).filter(Boolean);

  // Ejecutar auditoría completa
  const audit = auditBible(orderedBooks);

  // Imprimir tabla de libros
  console.log('--- CONTEO POR LIBRO (66 LIBROS CANÓNICOS) ---');
  console.log(' #  | ID  | Test | Libro                | Capítulos | Versículos');
  console.log('----+-----+------+----------------------+-----------+-----------');
  for (const row of audit.bookStats) {
    const num = String(row.order).padStart(2, ' ');
    const id = row.id.padEnd(3, ' ');
    const test = row.testament.padEnd(4, ' ');
    const name = row.name.padEnd(20, ' ');
    const ch = String(row.chapters).padStart(9, ' ');
    const vs = String(row.verses).padStart(10, ' ');
    console.log(` ${num} | ${id} | ${test} | ${name} | ${ch} | ${vs}`);
  }
  console.log('----+-----+------+----------------------+-----------+-----------');
  console.log(
    `TOTAL: ${audit.totalBooks} libros (${audit.otCount} AT + ${audit.ntCount} NT) | ` +
    `${audit.totalChapters} capítulos | ${audit.totalVerses} versículos\n`
  );

  console.log('--- INTEGRIDAD Y LIMPIEZA ---');
  console.log(`• Total de libros:            ${audit.totalBooks} (esperado: 66)`);
  console.log(`• Versículos vacíos:          ${audit.emptyVerses} (esperado: 0)`);
  console.log(`• Capítulos faltantes:        ${audit.missingChapters} (esperado: 0)`);
  console.log(`• Referencias duplicadas:     ${audit.duplicateRefs} (esperado: 0)`);
  console.log(`• Etiquetas/corrupción:       ${audit.corruptedEntries} (esperado: 0)`);
  if (audit.warnings.length > 0) {
    for (const w of audit.warnings) {
      console.log(`• Aviso:                      ${w}`);
    }
  }
  console.log('');

  if (!audit.ok) {
    console.error('❌ LA AUDITORÍA FALLÓ CON LOS SIGUIENTES ERRORES:');
    for (const err of audit.errors.slice(0, 50)) {
      console.error(`  - ${err}`);
    }
    if (audit.errors.length > 50) {
      console.error(`  ... y ${audit.errors.length - 50} errores más.`);
    }
    process.exit(1);
  }

  // Muestras textuales literales obligatorias
  const samples = [
    { label: 'Génesis 1:1', bookId: 'GEN', chapter: 1, verse: 1 },
    { label: 'Salmo 23:1', bookId: 'PSA', chapter: 23, verse: 1 },
    { label: 'Juan 3:16', bookId: 'JHN', chapter: 3, verse: 16 },
    { label: 'Apocalipsis 22:21', bookId: 'REV', chapter: 22, verse: 21 },
  ];

  console.log('--- MUESTRAS TEXTUALES LITERALES (spaonbv) ---');
  for (const sample of samples) {
    const found = getVerseText(parsedById, sample.bookId, sample.chapter, sample.verse);
    if (!found) {
      console.error(`❌ No se encontró la muestra obligatoria: ${sample.label}`);
      process.exit(1);
    }
    console.log(`[${sample.label}] (${sample.bookId} ${sample.chapter}:${found.verseLabel})`);
    console.log(`  "${found.text}"\n`);
  }

  // Guardar archivos JSON estructurados
  await fs.rm(OUT_BOOKS_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_BOOKS_DIR, { recursive: true });
  await fs.mkdir(path.dirname(OUT_DAILY_PATH), { recursive: true });

  for (const book of orderedBooks) {
    const outPath = path.join(OUT_BOOKS_DIR, `${book.id}.json`);
    const payload = {
      id: book.id,
      name: book.name,
      shortName: book.shortName,
      testament: book.testament,
      chapters: book.chapters,
    };
    await fs.writeFile(outPath, JSON.stringify(payload), 'utf8');
  }

  const booksIndex = {
    translationId: 'spaonbv',
    translationName: 'Biblica® Open Nueva Biblia Viva 2008',
    license: 'CC BY-SA 4.0',
    copyright: '© 2006, 2008 Biblica, Inc.',
    totalBooks: audit.totalBooks,
    totalChapters: audit.totalChapters,
    totalVerses: audit.totalVerses,
    books: audit.bookStats.map((stat) => {
      const book = parsedById.get(stat.id);
      return {
        order: stat.order,
        id: stat.id,
        name: stat.name,
        shortName: book.shortName,
        testament: stat.testament,
        chapters: stat.chapters,
        verses: stat.verses,
      };
    }),
  };

  await fs.writeFile(OUT_INDEX_PATH, JSON.stringify(booksIndex, null, 2), 'utf8');

  // Generar lista local de versículos curados para "Versículo para hoy" (0 llamadas de red)
  const dailyVerses = CURATED_DAILY_REFS.map((ref) => {
    const book = parsedById.get(ref.bookId);
    const found = getVerseText(parsedById, ref.bookId, ref.chapter, ref.verse);
    if (!book || !found) {
      throw new Error(`Referencia curada inválida en daily-verses: ${ref.bookId} ${ref.chapter}:${ref.verse}`);
    }
    const displayBook = book.id === 'PSA' ? 'Salmo' : book.name;
    return {
      bookId: book.id,
      bookName: book.name,
      chapter: ref.chapter,
      verse: found.verseLabel,
      reference: `${displayBook} ${ref.chapter}:${found.verseLabel}`,
      text: found.text,
    };
  });

  await fs.writeFile(OUT_DAILY_PATH, JSON.stringify(dailyVerses, null, 2), 'utf8');

  console.log('--- ARCHIVOS GENERADOS ---');
  console.log(`✓ Índice de libros:       ${path.relative(ROOT_DIR, OUT_INDEX_PATH)}`);
  console.log(`✓ Libros individuales:    ${path.relative(ROOT_DIR, OUT_BOOKS_DIR)}/*.json (66 archivos)`);
  console.log(`✓ Versículos para hoy:    ${path.relative(ROOT_DIR, OUT_DAILY_PATH)} (${dailyVerses.length} referencias verificadas)`);
  console.log('\n✅ AUDITORÍA COMPLETA EN VERDE.');
}

main().catch((err) => {
  console.error('\n❌ ERROR FATAL:', err.message);
  process.exit(1);
});
