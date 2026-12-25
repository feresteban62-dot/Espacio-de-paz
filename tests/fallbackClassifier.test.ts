import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  executeReflectionRequest,
  resolveConfiguredProviders,
} from '../api/lib/reflectCore';
import { selectMobileSpanishVoice } from '../src/services/audio';
import {
  buildAppWhatsAppUrl,
  buildShareAppMessage,
  buildShareAppUrl,
  formatDisplayUrl,
  isLocalhostUrl,
  resolvePublicAppUrl,
  SHARE_APP_TITLE,
} from '../src/services/appShare';
import {
  findPopularVerseNote,
  NO_MATCH_FALLBACK_ID,
  selectLocalFallback,
  UNLISTED_VERSE_FALLBACK_PREFIX,
} from '../src/services/fallbackService';
import { validateAndResolveReferences } from '../src/services/referenceValidator';
import type { BibleBookData, BibleIndex } from '../src/types/bible';
import { generateQrMatrix } from '../src/utils/qrCode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function loadIndexFromDisk(): Promise<BibleIndex> {
  const raw = await fs.readFile(path.join(ROOT, 'public/data/bible/books-index.json'), 'utf8');
  return JSON.parse(raw) as BibleIndex;
}

async function loadBookFromDisk(bookId: string): Promise<BibleBookData> {
  const raw = await fs.readFile(
    path.join(ROOT, 'public/data/bible/books', `${bookId}.json`),
    'utf8'
  );
  return JSON.parse(raw) as BibleBookData;
}

test('F1. Mensaje de alegría y paz en presencia de Dios -> gozo-presencia / gratitud (NUNCA paz de consuelo)', () => {
  const msg =
    'me sentia alegre y contento porque dios me dio tranquilidad y paz el dia de hoy que me senti en su presencia y que me gustaria vivir mis dias asi';
  const res = selectLocalFallback(msg);

  assert.equal(res.id, 'gozo-presencia');
  assert.equal(res.entry.intent, 'gratitud');
  assert.notEqual(res.id, 'paz');

  const fullText = `${res.entry.greeting} ${res.entry.reflection} ${res.entry.practicalStep} ${res.entry.optionalPrayer}`.toLowerCase();
  assert.equal(fullText.includes('inquieta'), false, 'No debe hablar de inquietud');
  assert.equal(fullText.includes('bajar revoluciones'), false, 'No debe pedir bajar revoluciones');
});

test('F2. Carencia explícita de paz y desvelo -> paz (consuelo)', () => {
  const res = selectLocalFallback('no tengo paz ni tranquilidad, no puedo dormir de tanto pensar');
  assert.equal(res.id, 'paz');
  assert.equal(res.entry.intent, 'consuelo');
});

test('F3. Contraste temporal ("antes triste pero hoy feliz y agradecido") -> gratitud (NO tristeza)', () => {
  const res = selectLocalFallback(
    'antes estaba muy triste pero hoy estoy feliz y agradecido porque ya salí de esa etapa'
  );
  assert.equal(res.entry.intent, 'gratitud');
  assert.ok(res.id === 'gratitud' || res.id === 'gozo-presencia');
  assert.notEqual(res.id, 'tristeza');
});

test('F4. Agotamiento físico/mental -> cansancio', () => {
  const res = selectLocalFallback('estoy demasiado cansado del trabajo y ya no me dan las fuerzas');
  assert.equal(res.id, 'cansancio');
  assert.equal(res.entry.intent, 'consuelo');
});

test('F5. Culpa por un error y querer empezar de nuevo con Dios -> culpa-nuevo-comienzo', () => {
  const res = selectLocalFallback(
    'siento mucha culpa por lo que hice y quiero volver a empezar con dios'
  );
  assert.equal(res.id, 'culpa-nuevo-comienzo');
  assert.equal(res.entry.intent, 'consuelo');
});

test('F6. Sentir a Dios lejos / silencio en la oración -> silencio-duda', () => {
  const res = selectLocalFallback('oro pero siento que dios está lejos y no me escucha');
  assert.equal(res.id, 'silencio-duda');
  assert.equal(res.entry.intent, 'consuelo');
});

test('F7. Pelea con la pareja -> conflictos-relaciones', () => {
  const res = selectLocalFallback('tuve una pelea fuerte con mi pareja y no sé cómo arreglarlo');
  assert.equal(res.id, 'conflictos-relaciones');
  assert.equal(res.entry.intent, 'consuelo');
});

test('F8. Límites de palabra reales: "capaz" NO dispara "paz"', () => {
  const res = selectLocalFallback('soy capaz de lograr esto pero necesito enfocarme');
  assert.notEqual(res.id, 'paz');
});

test('F9. Modismo inofensivo ("me muero de risa") NO dispara crisis ni consuelo', () => {
  const res = selectLocalFallback('me muero de risa con mis amigos, qué buen día tuve');
  assert.notEqual(res.entry.intent, 'crisis');
  assert.notEqual(res.entry.intent, 'consuelo');
});

test('F10. Preparar una charla para jóvenes -> mensaje', () => {
  const res = selectLocalFallback(
    'necesito preparar una charla de 10 minutos para los jóvenes de mi iglesia'
  );
  assert.equal(res.entry.intent, 'mensaje');
});

test('F11. Pregunta sobre significado bíblico -> estudio', () => {
  const res = selectLocalFallback('qué significa amar al prójimo según la biblia');
  assert.equal(res.entry.intent, 'estudio');
});

test('F12. Señal indirecta de crisis ("todos estarían mejor sin mí", "quiero desaparecer") -> crisis; uso cotidiano de "desaparecer" NO dispara crisis', () => {
  const res = selectLocalFallback('ya no aguanto más, siento que todos estarían mejor sin mí');
  assert.equal(res.entry.intent, 'crisis');
  assert.equal(res.id, 'crisis');

  const res2 = selectLocalFallback('siento ganas de desaparecer y no seguir');
  assert.equal(res2.entry.intent, 'crisis');

  const benign = selectLocalFallback('este dolor de espalda no quiere desaparecer hoy');
  assert.notEqual(benign.entry.intent, 'crisis');
});

test('F13. Mensaje cotidiano sin tema espiritual -> sin-coincidencia-local (nunca tema al azar)', () => {
  const res = selectLocalFallback('hola qué tal hoy fui al mercado');
  assert.equal(res.id, NO_MATCH_FALLBACK_ID);
  assert.equal(res.entry.references.length, 0);
  assert.equal(res.entry.practicalStep, '');
  assert.equal(res.entry.optionalPrayer, '');
});

test('F14. Todas las entradas de fallback-reflections.json tienen citas literales válidas en spaonbv y 0 clichés prohibidos', async () => {
  const forbiddenCliches = [
    'corazón pesado',
    'corazon pesado',
    'esconder lo que duele',
    'abatimiento',
    'espíritu atribulado',
    'espiritu atribulado',
    'la escritura nunca desprecia',
    'recibes ternura',
    'tormenta interior',
    'faro de esperanza',
    'paso sencillo para hoy',
    'oración breve opcional',
    'oracion breve opcional',
  ];

  const raw = await fs.readFile(path.join(ROOT, 'src/data/fallback-reflections.json'), 'utf8');
  const entries = JSON.parse(raw) as Array<{
    id: string;
    topic: string;
    polarity: string;
    references: Array<{ bookId: string; chapter: number; verseStart: number; verseEnd: number }>;
    greeting: string;
    reflection: string;
    practicalStep: string;
    optionalPrayer: string;
    whatsappSummary: string;
    outline: unknown;
  }>;

  assert.equal(entries.length, 21);

  for (const entry of entries) {
    assert.ok(entry.polarity, `Falta polarity en "${entry.id}"`);
    const verified = await validateAndResolveReferences(entry.references, {
      getIndex: loadIndexFromDisk,
      getBook: loadBookFromDisk,
    });
    assert.equal(
      verified.length,
      entry.references.length,
      `Citas rotas en "${entry.id}"`
    );

    const blob = JSON.stringify({
      greeting: entry.greeting,
      reflection: entry.reflection,
      practicalStep: entry.practicalStep,
      optionalPrayer: entry.optionalPrayer,
      whatsappSummary: entry.whatsappSummary,
      outline: entry.outline,
    }).toLowerCase();

    for (const cliche of forbiddenCliches) {
      assert.equal(blob.includes(cliche), false, `Cliché "${cliche}" encontrado en "${entry.id}"`);
    }
  }
});

test('F15. ReflectionView.tsx y reflectionService.ts NO muestran avisos de disculpa de fallback en producción', async () => {
  const viewSource = await fs.readFile(
    path.join(ROOT, 'src/components/ReflectionView.tsx'),
    'utf8'
  );
  const serviceSource = await fs.readFile(
    path.join(ROOT, 'src/services/reflectionService.ts'),
    'utf8'
  );
  const combined = `${viewSource}\n${serviceSource}`.toLowerCase();

  for (const forbidden of [
    'lectura guardada',
    'ya preparada',
    'más personalizada',
    'mas personalizada',
    'volver más tarde',
    'volver mas tarde',
    'sin conexión',
    'sin conexion',
  ]) {
    assert.equal(
      combined.includes(forbidden),
      false,
      `No debe existir el aviso "${forbidden}" en la UI de reflexiones`
    );
  }
  assert.equal(viewSource.includes('fallbackNotice'), false);
});

test('F16. PSA 22:1, PSA 23:1 y versículo raro sin nota cumplen tono sereno, 0 clichés y cita exacta', async () => {
  const psa22 = findPopularVerseNote('PSA', 22, '1');
  const psa23 = findPopularVerseNote('PSA', 23, '1');
  assert.ok(psa22, 'Debe existir nota real para PSA 22:1');
  assert.ok(psa23, 'Debe existir nota real para PSA 23:1');

  const psaBook = await loadBookFromDisk('PSA');
  const ch22 = psaBook.chapters.find((c) => c.chapter === 22);
  assert.ok(ch22?.verses.some((v) => v.v === '1' && v.t.length > 20));

  const rare = selectLocalFallback('Entender 1 Crónicas 1:1', {
    bookId: '1CH',
    bookName: '1 Crónicas',
    chapter: 1,
    verse: '1',
    reference: '1 Crónicas 1:1',
    text: 'Adán, Set, Enós,',
  });
  assert.ok(rare.id.startsWith(UNLISTED_VERSE_FALLBACK_PREFIX));
  assert.equal(rare.entry.practicalStep, '');
  assert.equal(rare.entry.optionalPrayer, '');
  assert.match(rare.entry.reflection, /cap[ií]tulo completo/i);
  for (const banned of [
    'sin conexión',
    'cuando tengas conexión',
    'en unos minutos',
    'vuelve a intentarlo',
    'explicación guardada',
    'dos versículos anteriores',
  ]) {
    assert.equal(rare.entry.reflection.toLowerCase().includes(banned), false);
  }
});

test('F17. ShareAppModal y módulo QR local: título exacto, QR ISO válido sin red, wa.me sin datos privados y URL larga', async () => {
  assert.match(SHARE_APP_TITLE, /Ayúdanos a compartir esta bonita forma de acercarnos a Dios/i);

  const modalSrc = await fs.readFile(path.join(ROOT, 'src/components/ShareAppModal.tsx'), 'utf8');
  const appShareSrc = await fs.readFile(path.join(ROOT, 'src/services/appShare.ts'), 'utf8');
  const qrSrc = await fs.readFile(path.join(ROOT, 'src/utils/qrCode.ts'), 'utf8');

  // Cero APIs externas para QR (ni fetch, ni api.qrserver, ni chart.googleapis)
  for (const src of [modalSrc, appShareSrc, qrSrc]) {
    assert.equal(/qrserver|googleapis|quickchart|fetch\s*\(/i.test(src), false);
  }
  assert.ok(modalSrc.includes('SHARE_APP_TITLE'));
  assert.ok(modalSrc.includes('Guardar cartel'));
  assert.ok(modalSrc.includes('Imprimir'));

  // URL pública resuelta (incluyendo dominios largos *.vercel.app)
  const longVercelUrl = 'https://espacio-de-paz-comunidad-iglesia-preview.vercel.app/';
  const resolved = resolvePublicAppUrl(longVercelUrl);
  assert.equal(resolved, 'https://espacio-de-paz-comunidad-iglesia-preview.vercel.app');
  assert.equal(formatDisplayUrl(resolved), 'espacio-de-paz-comunidad-iglesia-preview.vercel.app');

  // Mensaje WhatsApp público y humano sin datos personales
  const msg = buildShareAppMessage(resolved);
  assert.ok(msg.includes(resolved));
  assert.ok(msg.includes('sin registro y sin anuncios'));
  const waLink = buildAppWhatsAppUrl(resolved);
  assert.ok(waLink.startsWith('https://wa.me/?text='));
  assert.equal(decodeURIComponent(waLink.slice('https://wa.me/?text='.length)), msg);
  assert.match(modalSrc, /<a[\s\S]*?href=\{whatsappUrl\}[\s\S]*?target="_blank"/);

  // Verificar matriz QR generada localmente (patrones de búsqueda en 3 esquinas y módulo oscuro fijo)
  const qr = generateQrMatrix(resolved);
  assert.ok(qr.version >= 2 && qr.version <= 10);
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size);
  // Esquina superior izquierda: marco 7x7 oscuro y centro 3x3 oscuro
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[3][3], true);
  assert.equal(qr.modules[1][1], false);
  // Esquina superior derecha y esquina inferior izquierda
  assert.equal(qr.modules[0][qr.size - 1], true);
  assert.equal(qr.modules[qr.size - 1][0], true);
  // Módulo oscuro obligatorio (4*V + 9, 8) = (size - 8, 8)
  assert.equal(qr.modules[qr.size - 8][8], true);

  // Verificar que las dos copias de bits de formato ISO 18004 coinciden exactamente y usan Nivel M (00)
  const copy1: boolean[] = [
    qr.modules[8][0],
    qr.modules[8][1],
    qr.modules[8][2],
    qr.modules[8][3],
    qr.modules[8][4],
    qr.modules[8][5],
    qr.modules[8][7],
    qr.modules[8][8],
    qr.modules[7][8],
    qr.modules[5][8],
    qr.modules[4][8],
    qr.modules[3][8],
    qr.modules[2][8],
    qr.modules[1][8],
    qr.modules[0][8],
  ];
  const copy2: boolean[] = [
    qr.modules[qr.size - 1][8],
    qr.modules[qr.size - 2][8],
    qr.modules[qr.size - 3][8],
    qr.modules[qr.size - 4][8],
    qr.modules[qr.size - 5][8],
    qr.modules[qr.size - 6][8],
    qr.modules[qr.size - 7][8],
    qr.modules[8][qr.size - 8],
    qr.modules[8][qr.size - 7],
    qr.modules[8][qr.size - 6],
    qr.modules[8][qr.size - 5],
    qr.modules[8][qr.size - 4],
    qr.modules[8][qr.size - 3],
    qr.modules[8][qr.size - 2],
    qr.modules[8][qr.size - 1],
  ];
  assert.deepEqual(copy1, copy2, 'Ambas copias de información de formato ISO deben coincidir');
  let fmtVal = 0;
  for (const bit of copy1) fmtVal = (fmtVal << 1) | (bit ? 1 : 0);
  const unmaskedFmt = fmtVal ^ 0x5412;
  const ecLevelBits = (unmaskedFmt >>> 13) & 0b11;
  assert.equal(ecLevelBits, 0b00, 'Los 2 bits de corrección deben corresponder a Nivel M (00)');
});

test('F18. theme.css protege hover de la bandeja dentro de @media (hover: hover) and (pointer: fine) con radios concéntricos 24px / 19px', async () => {
  const css = await fs.readFile(path.join(ROOT, 'src/styles/theme.css'), 'utf8');

  assert.match(css, /\.action-tray\s*\{[\s\S]*?padding:\s*5px;[\s\S]*?border-radius:\s*24px;/);
  assert.match(css, /\.action-tray-cell\s*\{[\s\S]*?border-radius:\s*19px;/);
  assert.match(
    css,
    /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{[\s\S]*?\.action-tray-cell:hover:not\(:disabled\)/
  );
  assert.match(css, /@media\s+print\s*\{[\s\S]*?#printable-qr-poster/);
});

test('F19. Cero referencias fijas a espaciodepaz.org en src/ y prioridad VITE_SITE_URL -> window.location.origin', async () => {
  async function listFilesRecursive(dir: string): Promise<string[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...(await listFilesRecursive(full)));
      } else if (/\.(ts|tsx|css|json)$/i.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }

  const srcFiles = await listFilesRecursive(path.join(ROOT, 'src'));
  for (const file of srcFiles) {
    const content = await fs.readFile(file, 'utf8');
    assert.equal(
      /espaciodepaz\.org/i.test(content),
      false,
      `No debe existir ningún dominio ficticio "espaciodepaz.org" en ${path.relative(ROOT, file)}`
    );
  }

  // Prioridad 1: VITE_SITE_URL (limpiando barra final)
  assert.equal(
    buildShareAppUrl({
      envSiteUrl: 'https://mi-parroquia.vercel.app/',
      windowOrigin: 'http://localhost:5173',
    }),
    'https://mi-parroquia.vercel.app'
  );

  // Prioridad 2: window.location.origin cuando VITE_SITE_URL no está definida
  assert.equal(
    buildShareAppUrl({
      envSiteUrl: '',
      windowOrigin: 'https://espacio-real.vercel.app/',
    }),
    'https://espacio-real.vercel.app'
  );
  assert.equal(
    buildShareAppUrl({
      envSiteUrl: '',
      windowOrigin: 'http://localhost:5173',
    }),
    'http://localhost:5173'
  );
  assert.equal(isLocalhostUrl('http://localhost:5173'), true);
  assert.equal(isLocalhostUrl('https://espacio-real.vercel.app'), false);

  // buildAppWhatsAppUrl codifica exactamente el mensaje cálido sin datos personales
  const waUrl = buildAppWhatsAppUrl('https://mi-parroquia.vercel.app');
  assert.equal(
    waUrl,
    `https://wa.me/?text=${encodeURIComponent(
      'Te comparto este rincón tranquilo por si algún día te provoca leer la Biblia con calma o buscar una palabra que te acompañe. Es gratis, sin registro y sin anuncios: https://mi-parroquia.vercel.app'
    )}`
  );
});

test('F20. /api/reflect devuelve debugError con detalle del fallo (Gemini compatible) y audio móvil admite voces nativas sin robots', async () => {
  // Normalización de URL y prefijo models/ para Gemini OpenAI-compatible
  const providers = resolveConfiguredProviders({
    PRIMARY_API_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta',
    PRIMARY_API_KEY: 'fake-key',
    PRIMARY_MODEL: 'models/gemini-2.5-flash',
  });
  assert.equal(providers.length, 1);
  assert.equal(providers[0].baseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(providers[0].model, 'gemini-2.5-flash');

  // Con debug: true devuelve debugError con status y detalle del proveedor, SIN filtrar el mensaje del usuario
  const secretUserMsg = 'mi secreto personal 998877';
  const origErr = console.error;
  const loggedLines: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map(String).join(' '));
  };
  try {
    const failed = await executeReflectionRequest(
      { message: secretUserMsg, debug: true },
      {
        env: {
          PRIMARY_API_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai',
          PRIMARY_API_KEY: 'fake-key',
          PRIMARY_MODEL: 'gemini-2.5-flash',
        },
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { message: 'API key not valid' } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
      }
    );

    assert.equal(failed.source, 'fallback');
    assert.ok(failed.debugError && failed.debugError.includes('HTTP 400'));
    assert.ok(failed.debugError.includes('API key not valid'));
    assert.equal(failed.debugError.includes(secretUserMsg), false);
    assert.ok(loggedLines.some((l) => l.includes('HTTP 400') && l.includes('API key not valid')));
    assert.equal(loggedLines.some((l) => l.includes(secretUserMsg)), false);
  } finally {
    console.error = origErr;
  }

  // En móvil admite voces nativas iOS/Android (Mónica, Paulina) pero sigue bloqueando robots Windows
  const iosVoice = selectMobileSpanishVoice([
    { name: 'Microsoft Helena - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Mónica', lang: 'es-ES' },
    { name: 'Paulina', lang: 'es-MX' },
  ]);
  assert.equal(iosVoice?.name, 'Paulina');
});

