import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BACKUP_TIMEOUT_MS,
  executeReflectionRequest,
  MAX_COMPLETION_TOKENS,
  PRIMARY_TIMEOUT_MS,
} from '../api/lib/reflectCore.ts';
import {
  executeTtsRequest,
  InMemoryTtsCache,
  MAX_TTS_TEXT_LENGTH,
  resolveTtsConfig,
  TTS_TIMEOUT_MS,
  wrapPcm16AsWav,
} from '../api/lib/ttsCore.ts';
import ttsHandler from '../api/tts.ts';
import {
  CLOUD_TTS_FETCH_TIMEOUT_MS,
  CLOUD_TTS_FIRST_CHUNK_CHARS,
  CLOUD_TTS_NEXT_CHUNK_CHARS,
  DEFAULT_SPEECH_PITCH,
  DEFAULT_SPEECH_RATE,
  formatReferenceForSpeech,
  isHighQualitySpanishVoice,
  listUsableSpanishVoices,
  resolveAudioStrategy,
  selectBestSpanishVoice,
  selectMobileSpanishVoice,
  splitTextForCloudTts,
  splitTextIntoSpeechChunks,
  truncateForCloudTts,
} from '../src/services/audio.ts';
import {
  findPopularVerseNote,
  isLikelyCrisisMessage,
  selectLocalFallback,
} from '../src/services/fallbackService.ts';
import { extractLiteralPassageFromBook } from '../src/services/referenceValidator.ts';
import { CLIENT_TIMEOUT_MS } from '../src/services/reflectionService.ts';
import {
  buildStatusCaptionText,
  buildWhatsAppChatText,
  buildWhatsAppDeepLink,
  fitSerifBlock,
  sanitizePublicSharePayload,
  TRUNCATION_SUFFIX,
  type PublicSharePayload,
} from '../src/services/whatsappShare.ts';
import type { BibleBookData } from '../src/types/bible.ts';
import {
  buildAndroidChromeIntentUrl,
  detectPlatformFromUA,
  stripDebugQueryFromUrl,
} from '../src/utils/platform.ts';
import { parseQrSearchParams } from '../src/utils/qrLinks.ts';
import { cleanIsolatedVerseText } from '../src/utils/verseFormat.ts';
import { detectWordTone } from '../src/utils/wordTone.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

test('8. Audio sereno: fragmenta textos largos, bloquea voces robóticas y admite solo voces naturales', () => {
  const longChapter = [
    'Salmo 23.',
    'El Señor es mi pastor, nada me falta. En verdes praderas me hace descansar; me conduce junto a arroyos tranquilos y renueva mis fuerzas.',
    'Aunque pase por el valle más oscuro, no temeré peligro alguno, porque tú estás a mi lado; tu vara de pastor me reconforta, me cuida en todo momento y prepara un banquete delante de todos los que me rodean con abundancia y misericordia cada día de mi vida.',
  ];

  const chunks = splitTextIntoSpeechChunks(longChapter, 110);
  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(chunk.length > 0 && chunk.length <= 110);
  }
  const rejoined = chunks.join(' ');
  assert.match(rejoined, /Salmo 23\./);
  assert.match(rejoined, /misericordia cada día de mi vida\./);

  // Bloqueo estricto de voces robóticas heredadas de Windows o sin indicador natural
  const onlyRobotic = [
    { name: 'Microsoft Helena - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Microsoft Sabina - Spanish (Mexico)', lang: 'es-MX' },
    { name: 'Microsoft Pablo - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Microsoft Laura - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Generic Spanish Voice', lang: 'es-VE' },
  ];
  for (const v of onlyRobotic) {
    assert.equal(isHighQualitySpanishVoice(v), false, `Debe bloquear voz robótica: ${v.name}`);
  }
  assert.equal(selectBestSpanishVoice(onlyRobotic), null);

  // Admisión de voces naturales/neuronales y prioridad es-VE > es-US > es-MX > es-419 > es-ES
  const bestVe = selectBestSpanishVoice([
    ...onlyRobotic,
    { name: 'Microsoft Elvira Online (Natural) - Spanish (Spain)', lang: 'es-ES' },
    { name: 'Google US Español', lang: 'es-US' },
    { name: 'Microsoft Paola Online (Natural) - Spanish (Venezuela)', lang: 'es-VE' },
  ]);
  assert.equal(bestVe?.lang, 'es-VE');

  const bestUs = selectBestSpanishVoice([
    { name: 'Microsoft Elvira Online (Natural)', lang: 'es-ES' },
    { name: 'Google US Español', lang: 'es-US' },
  ]);
  assert.equal(bestUs?.name, 'Google US Español');
});

test('9. Detección de navegadores internos (TikTok, Instagram, Facebook), Android Chrome, iOS Safari y standalone', () => {
  const tiktok = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 13; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 BytedanceWebview/d8a21c6 TikTok',
    false
  );
  assert.equal(tiktok.inAppBrowser, 'tiktok');
  assert.equal(tiktok.os, 'android');
  assert.equal(tiktok.isAndroidChromium, false);

  const instagram = detectPlatformFromUA(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 Instagram 312.0.0.17.110',
    false
  );
  assert.equal(instagram.inAppBrowser, 'instagram');
  assert.equal(instagram.os, 'ios');
  assert.equal(instagram.isIosSafari, false);

  const facebook = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 [FBAN/FB4A;FBAV/440.0.0.0]',
    false
  );
  assert.equal(facebook.inAppBrowser, 'facebook');

  const androidChrome = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36',
    false
  );
  assert.equal(androidChrome.inAppBrowser, null);
  assert.equal(androidChrome.os, 'android');
  assert.equal(androidChrome.isAndroidChromium, true);

  const iosSafari = detectPlatformFromUA(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    false
  );
  assert.equal(iosSafari.inAppBrowser, null);
  assert.equal(iosSafari.os, 'ios');
  assert.equal(iosSafari.isIosSafari, true);

  const installed = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/121.0.0.0 Mobile Safari/537.36',
    true
  );
  assert.equal(installed.isStandalone, true);
});

test('10. Privacidad WhatsApp: jamás incluye mensajes personales, notas privadas ni repreguntas; SW ignora /api/*', async () => {
  const secretUserInput = 'SECRETO_PERSONAL_MI_DIRECCION_Y_PROBLEMA_PRIVADO';
  const secretPrivateNote = 'NOTA_PRIVADA_DEL_DIARIO_NUNCA_COMPARTIR';

  const taintedInput = {
    reference: 'Salmo 23:1',
    verseText: 'El Señor es mi pastor, nada me falta.',
    whatsappSummary: 'Hoy puedes descansar confiando en que Dios te cuida.',
    siteUrl: 'https://mi-espacio.vercel.app',
    userMessage: secretUserInput,
    privateNote: secretPrivateNote,
    history: [{ user: secretUserInput, assistant: 'ok' }],
  } as unknown as PublicSharePayload;

  const cleanPayload = sanitizePublicSharePayload(taintedInput);
  assert.deepEqual(Object.keys(cleanPayload).sort(), [
    'reference',
    'siteUrl',
    'verseText',
    'whatsappSummary',
  ]);

  const chatText = buildWhatsAppChatText(taintedInput);
  const deepLink = buildWhatsAppDeepLink(taintedInput);

  assert.match(chatText, /El Señor es mi pastor, nada me falta\./);
  assert.match(chatText, /Salmo 23:1/);
  assert.equal(chatText.includes(secretUserInput), false);
  assert.equal(chatText.includes(secretPrivateNote), false);
  assert.equal(deepLink.includes(encodeURIComponent(secretUserInput)), false);
  assert.ok(deepLink.startsWith('https://wa.me/?text='));

  const swSource = await fs.readFile(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.match(swSource, /edp-shell-v7/);
  assert.match(swSource, /\/fonts\/lora-latin-400-normal\.woff2/);
  assert.match(swSource, /url\.pathname\.startsWith\(['"]\/api\/['"]\)\)\s*return;/);
  assert.match(swSource, /url\.pathname\.startsWith\(['"]\/audio\/['"]\)/);
});

test('11. cleanIsolatedVerseText limpia » huérfanas y preserva comillas «…» balanceadas', () => {
  const jhn316 =
    '»Dios amó tanto al mundo, que dio a su único Hijo, para que todo el que cree en él no se pierda, sino tenga vida eterna.';
  assert.equal(
    cleanIsolatedVerseText(jhn316),
    'Dios amó tanto al mundo, que dio a su único Hijo, para que todo el que cree en él no se pierda, sino tenga vida eterna.'
  );

  const jos19 =
    'Sí, esfuérzate y sé valiente, no temas ni desmayes, porque el Señor tu Dios estará contigo dondequiera que vayas».';
  assert.equal(
    cleanIsolatedVerseText(jos19),
    'Sí, esfuérzate y sé valiente, no temas ni desmayes, porque el Señor tu Dios estará contigo dondequiera que vayas.'
  );

  const balanced =
    'Respondió: «Debe bastarte mi amor. Mi poder se manifiesta más cuando la gente es débil».';
  assert.equal(cleanIsolatedVerseText(balanced), balanced);
});

test('12. formatReferenceForSpeech convierte citas bíblicas a lectura hablada natural', () => {
  assert.equal(
    formatReferenceForSpeech('1CO 13:4-7'),
    'Primera de Corintios, capítulo 13, versículos 4 al 7'
  );
  assert.equal(
    formatReferenceForSpeech('1 Corintios 13:4-7'),
    'Primera de Corintios, capítulo 13, versículos 4 al 7'
  );
  assert.equal(formatReferenceForSpeech('PSA 23:1'), 'Salmo 23, versículo 1');
  assert.equal(formatReferenceForSpeech('Salmos 23:1'), 'Salmo 23, versículo 1');
  assert.equal(formatReferenceForSpeech('JHN 3:16'), 'Juan, capítulo 3, versículo 16');
});

test('13. Detección de frases indirectas de crisis en fallbackService.ts', () => {
  const indirectPhrases = [
    'Ya no le encuentro sentido a vivir así',
    'Siento que soy una carga para mi familia',
    'A veces quisiera no despertar mañana',
    'De verdad ya no quiero seguir aquí',
    'Me gustaría desaparecer y no molestar más',
    'Ya no aguanto más vivir con este dolor',
  ];

  for (const phrase of indirectPhrases) {
    assert.equal(isLikelyCrisisMessage(phrase), true);
    const fb = selectLocalFallback(phrase);
    assert.equal(fb.entry.intent, 'crisis');
  }
});

test('14. fitSerifBlock evita desbordes o solapamiento con el pasaje más largo de spaonbv (1CH 12:24-37)', async () => {
  const rawBook = await fs.readFile(path.join(ROOT, 'public/data/bible/books/1CH.json'), 'utf8');
  const book = JSON.parse(rawBook) as BibleBookData;
  const ch12 = book.chapters.find((c) => c.chapter === 12);
  const longest = ch12?.verses.find((v) => v.v === '24-37');
  assert.ok(longest && longest.t.length > 1000);

  const approxMeasure = (txt: string, size: number) => txt.length * size * 0.55;
  const maxWidth = 776;
  const maxHeight = 420;
  const fitted = fitSerifBlock(`“${longest.t}”`, maxWidth, maxHeight, 44, 20, approxMeasure);

  assert.equal(fitted.truncated, true);
  assert.ok(fitted.lines.length * fitted.lineHeight <= maxHeight);
  assert.ok(fitted.lines.join(' ').includes(TRUNCATION_SUFFIX));
});

test('15. Parser de enlaces directos QR (/?p=PSA-23, /?v=biblia e inválidos)', () => {
  assert.deepEqual(parseQrSearchParams('?p=PSA-23'), {
    view: 'bible',
    bookId: 'PSA',
    chapter: 23,
  });
  assert.deepEqual(parseQrSearchParams('?p=1co-13'), {
    view: 'bible',
    bookId: '1CO',
    chapter: 13,
  });
  assert.deepEqual(parseQrSearchParams('?v=biblia'), { view: 'bible' });

  assert.equal(parseQrSearchParams('?p=LIBRO-999'), null);
  assert.equal(parseQrSearchParams('?p=GEN-0'), null);
  assert.equal(parseQrSearchParams('?p=invalido'), null);
  assert.equal(parseQrSearchParams(''), null);
});

test('16. Timeouts alineados (primary + backup < cliente), max_tokens=1400 y vercel.json (reflect + tts + /audio/)', async () => {
  assert.equal(PRIMARY_TIMEOUT_MS, 8_000);
  assert.equal(BACKUP_TIMEOUT_MS, 10_000);
  assert.equal(CLIENT_TIMEOUT_MS, 24_000);
  assert.ok(PRIMARY_TIMEOUT_MS + BACKUP_TIMEOUT_MS < CLIENT_TIMEOUT_MS);
  assert.equal(MAX_COMPLETION_TOKENS, 1400);

  let sentBody: Record<string, unknown> = {};
  const mockFetch: typeof fetch = async (_url, init) => {
    sentBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                intent: 'consuelo',
                greeting: 'Hola.',
                references: [{ bookId: 'PSA', chapter: 23, verseStart: 1, verseEnd: 1 }],
                reflection: 'Reflexión de prueba.',
                practicalStep: '',
                outline: { title: '', hook: '', points: [], closing: '' },
                optionalPrayer: '',
                whatsappSummary: 'Paz hoy.',
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await executeReflectionRequest(
    { message: 'Necesito paz.' },
    {
      env: {
        PRIMARY_API_BASE_URL: 'https://api.groq.com/openai/v1',
        PRIMARY_API_KEY: 'key',
        PRIMARY_MODEL: 'model',
      },
      fetchImpl: mockFetch,
    }
  );
  assert.equal(res.ok, true);
  assert.equal(sentBody.max_tokens, 1400);

  const vercelCfg = JSON.parse(await fs.readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(vercelCfg?.functions?.['api/reflect.ts']?.maxDuration >= 20);
  assert.equal(vercelCfg?.functions?.['api/tts.ts']?.maxDuration, 30);
  assert.equal(TTS_TIMEOUT_MS, 26_000);
  assert.equal(CLOUD_TTS_FETCH_TIMEOUT_MS, 28_000);
  assert.ok(TTS_TIMEOUT_MS < CLOUD_TTS_FETCH_TIMEOUT_MS);
  assert.match(vercelCfg?.rewrites?.[0]?.source ?? '', /audio\//);
  assert.match(vercelCfg?.rewrites?.[0]?.source ?? '', /fonts\//);
});

test('17. Prioridad de audio híbrido: personalizada -> cloud TTS; fallback -> MP3; voz natural -> none', () => {
  // Reflexión personalizada prioriza Cloud TTS sobre MP3 estático
  assert.equal(
    resolveAudioStrategy({
      kind: 'personalized_reflection',
      cloudTtsAvailable: true,
      hasStaticMp3: true,
      hasNaturalBrowserVoice: true,
    }),
    'cloud_tts'
  );
  // Si no hay nube, personalizada pasa a voz natural (nunca a un MP3 repetido)
  assert.equal(
    resolveAudioStrategy({
      kind: 'personalized_reflection',
      cloudTtsAvailable: false,
      hasStaticMp3: true,
      hasNaturalBrowserVoice: true,
    }),
    'browser_natural'
  );
  // Si tampoco hay voz natural, oculta botón ('none')
  assert.equal(
    resolveAudioStrategy({
      kind: 'personalized_reflection',
      cloudTtsAvailable: false,
      hasStaticMp3: true,
      hasNaturalBrowserVoice: false,
    }),
    'none'
  );

  // Reflexión de respaldo prioriza MP3 estático antes que nube o navegador
  assert.equal(
    resolveAudioStrategy({
      kind: 'fallback_reflection',
      cloudTtsAvailable: true,
      hasStaticMp3: true,
      hasNaturalBrowserVoice: true,
    }),
    'static_mp3'
  );
  assert.equal(
    resolveAudioStrategy({
      kind: 'fallback_reflection',
      cloudTtsAvailable: true,
      hasStaticMp3: false,
      hasNaturalBrowserVoice: true,
    }),
    'cloud_tts'
  );
  assert.equal(
    resolveAudioStrategy({
      kind: 'fallback_reflection',
      cloudTtsAvailable: false,
      hasStaticMp3: false,
      hasNaturalBrowserVoice: true,
    }),
    'browser_natural'
  );
  assert.equal(
    resolveAudioStrategy({
      kind: 'fallback_reflection',
      cloudTtsAvailable: false,
      hasStaticMp3: false,
      hasNaturalBrowserVoice: false,
    }),
    'none'
  );

  // Capítulo bíblico: solo voz natural o none
  assert.equal(
    resolveAudioStrategy({
      kind: 'bible_chapter',
      cloudTtsAvailable: true,
      hasStaticMp3: false,
      hasNaturalBrowserVoice: false,
    }),
    'none'
  );
});

test('18. Seguridad y contrato de api/tts.ts y api/lib/ttsCore.ts (métodos, límite 1600, sin claves, cero logs)', async () => {
  const createMockRes = () => {
    let statusCode = 200;
    let jsonBody: unknown = null;
    const headers: Record<string, string> = {};
    const res = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(payload: unknown) {
        jsonBody = payload;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      get result() {
        return { statusCode, jsonBody, headers };
      },
    };
    return res;
  };

  // Rechaza DELETE con 405
  const resDelete = createMockRes();
  await ttsHandler({ method: 'DELETE' }, resDelete);
  assert.equal(resDelete.result.statusCode, 405);

  // Rechaza GET sin ?status=1 con 405
  const resGetPlain = createMockRes();
  await ttsHandler({ method: 'GET', url: '/api/tts' }, resGetPlain);
  assert.equal(resGetPlain.result.statusCode, 405);

  // Permite GET ?status=1 devolviendo available: false limpio sin claves
  const resStatus = createMockRes();
  await ttsHandler({ method: 'GET', url: '/api/tts?status=1', query: { status: '1' } }, resStatus);
  assert.equal(resStatus.result.statusCode, 200);
  assert.deepEqual(resStatus.result.jsonBody, { ok: true, available: false });

  // Rechaza texto > 1600 caracteres con 400
  const tooLong = await executeTtsRequest(
    { text: 'x'.repeat(MAX_TTS_TEXT_LENGTH + 1) },
    { env: {} }
  );
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.status, 400);

  // Sin claves configuradas -> 200 { ok: true, available: false }
  const unconfigured = await executeTtsRequest({ text: 'Texto corto de prueba.' }, { env: {} });
  assert.equal(unconfigured.ok, true);
  assert.equal(unconfigured.available, false);
  assert.equal(unconfigured.status, 200);

  // Proveedor openai_compatible simulado devuelve audio/mpeg y aprovecha caché por hash (0 llamadas duplicadas)
  const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03]);
  const ttsCache = new InMemoryTtsCache(10, 1024 * 1024);
  let ttsFetchCount = 0;
  const openAiEnv = {
    TTS_PROVIDER: 'openai_compatible',
    TTS_API_BASE_URL: 'https://api.openai.com/v1',
    TTS_API_KEY: 'key',
    TTS_MODEL: 'tts-1',
    TTS_VOICE: 'nova',
  };
  const openAiFetch: typeof fetch = async () => {
    ttsFetchCount++;
    return new Response(fakeMp3, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };
  const openAiRes = await executeTtsRequest(
    { text: 'Paz para hoy.' },
    { env: openAiEnv, fetchImpl: openAiFetch, cache: ttsCache }
  );
  assert.equal(openAiRes.ok, true);
  assert.equal(openAiRes.available, true);
  assert.equal(openAiRes.cached, false);
  assert.equal(openAiRes.contentType, 'audio/mpeg');
  assert.equal(openAiRes.audioBuffer?.byteLength, 4);
  assert.equal(ttsFetchCount, 1);

  const openAiHit = await executeTtsRequest(
    { text: 'Paz   para hoy.' },
    { env: openAiEnv, fetchImpl: openAiFetch, cache: ttsCache }
  );
  assert.equal(openAiHit.ok, true);
  assert.equal(openAiHit.cached, true);
  assert.equal(ttsFetchCount, 1, 'Segunda llamada con texto equivalente debe servirse desde caché por hash');

  // Parámetros serenos de lectura local y selección de voces suaves en móvil
  assert.ok(DEFAULT_SPEECH_RATE >= 0.92 && DEFAULT_SPEECH_RATE <= 0.95);
  assert.ok(DEFAULT_SPEECH_PITCH >= 0.94 && DEFAULT_SPEECH_PITCH <= 0.97);
  const mobileVoices = [
    { name: 'Microsoft Helena - Spanish (Spain)', lang: 'es-ES', voiceURI: 'helena' },
    { name: 'Spanish (Spain)', lang: 'es-ES', voiceURI: 'es-basic' },
    { name: 'Paulina', lang: 'es-MX', voiceURI: 'paulina' },
    { name: 'Mónica', lang: 'es-ES', voiceURI: 'monica' },
  ];
  assert.equal(selectMobileSpanishVoice(mobileVoices)?.name, 'Paulina');
  const usableMobile = listUsableSpanishVoices(mobileVoices, true);
  assert.equal(usableMobile.length, 3);
  assert.equal(usableMobile.some((u) => u.option.voiceURI === 'helena'), false);

  // Gemini TTS: normaliza /openai y models/, reutiliza PRIMARY_API_KEY de Gemini si TTS_MODEL está definido
  const geminiCfg = resolveTtsConfig({
    PRIMARY_API_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    PRIMARY_API_KEY: 'gemini-key',
    TTS_PROVIDER: 'gemini',
    TTS_API_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    TTS_MODEL: 'models/gemini-2.5-flash-preview-tts',
    TTS_VOICE: 'Aoede',
  });
  assert.ok(geminiCfg);
  assert.equal(geminiCfg.provider, 'gemini');
  assert.equal(geminiCfg.baseUrl, 'https://generativelanguage.googleapis.com/v1beta');
  assert.equal(geminiCfg.model, 'gemini-2.5-flash-preview-tts');
  assert.equal(geminiCfg.apiKey, 'gemini-key');

  // Con debug: true devuelve detalle corto del fallo TTS sin loggear el texto
  const failedTts = await executeTtsRequest(
    { text: 'Paz para hoy.', debug: true },
    {
      env: openAiEnv,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
    }
  );
  assert.equal(failedTts.available, false);
  assert.ok(failedTts.debugError && failedTts.debugError.includes('HTTP 429'));
  assert.ok(failedTts.debugError.includes('Quota exceeded'));

  // Recorte limpio y fragmentación en bloques cortos para Gemini TTS (primer bloque rápido <= 360)
  const trimmed = truncateForCloudTts('Primera frase tranquila. Segunda frase demasiado larga para el corte.', 35);
  assert.equal(trimmed, 'Primera frase tranquila.');

  const longReflection = [
    'Qué alegría leer esto y compartir contigo un momento de paz hoy.',
    'Salmo 23, versículo 1. El Señor es mi pastor, nada me falta. En verdes praderas me hace descansar y me conduce junto a arroyos tranquilos.',
    'Cuando nos detenemos a respirar y agradecer, la mente descansa y vuelve a enfocarse en lo que realmente importa durante la jornada diaria.',
    'Para hoy. Tómate cinco minutos tranquilos sin pantallas para agradecer por una persona cercana y encomendar el resto de tu semana.',
    'Oración. Señor, gracias por caminar conmigo hoy y darme calma en medio de cada actividad. Amén.',
  ];
  const cloudBlocks = splitTextForCloudTts(longReflection);
  assert.ok(cloudBlocks.length >= 2 && cloudBlocks.length <= 4);
  assert.ok(cloudBlocks[0].length <= CLOUD_TTS_FIRST_CHUNK_CHARS);
  for (let i = 1; i < cloudBlocks.length; i++) {
    assert.ok(cloudBlocks[i].length <= CLOUD_TTS_NEXT_CHUNK_CHARS);
  }

  // Envoltorio PCM -> WAV produce cabecera RIFF/WAVE válida
  const wav = wrapPcm16AsWav(new Uint8Array([0, 0, 1, 0]), 24000, 1);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');

  // Cero console.log/warn/error en api/tts.ts y api/lib/ttsCore.ts
  const ttsFile = await fs.readFile(path.join(ROOT, 'api/tts.ts'), 'utf8');
  const ttsCoreFile = await fs.readFile(path.join(ROOT, 'api/lib/ttsCore.ts'), 'utf8');
  assert.equal(/console\.(log|warn|error|info|debug)/.test(ttsFile + ttsCoreFile), false);
});

test('19. Las 21 entradas de fallback-reflections.json tienen IDs únicos y CERO clichés prohibidos', async () => {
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
  const entries = JSON.parse(raw) as Array<Record<string, unknown>>;
  assert.equal(entries.length, 21);

  const ids = new Set<string>();
  for (const entry of entries) {
    assert.equal(typeof entry.id, 'string');
    ids.add(String(entry.id));

    const combined = JSON.stringify({
      greeting: entry.greeting,
      reflection: entry.reflection,
      practicalStep: entry.practicalStep,
      optionalPrayer: entry.optionalPrayer,
      whatsappSummary: entry.whatsappSummary,
      outline: entry.outline,
    }).toLowerCase();

    for (const cliche of forbiddenCliches) {
      assert.equal(
        combined.includes(cliche),
        false,
        `Se encontró el cliché prohibido "${cliche}" en la reflexión "${entry.id}"`
      );
    }
  }
  assert.equal(ids.size, 21, 'Todos los IDs deben ser únicos');
});

test('20. PSA 22:1, PSA 23:1 y todos los versículos de daily-verses.json tienen nota real en popular-verses-notes.json (0 clichés y citas verificadas)', async () => {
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

  const dailyRaw = await fs.readFile(path.join(ROOT, 'src/data/daily-verses.json'), 'utf8');
  const dailyVerses = JSON.parse(dailyRaw) as Array<{
    bookId: string;
    chapter: number;
    verse: string;
    reference: string;
    text: string;
  }>;

  assert.ok(dailyVerses.length >= 30);

  // Confirmar PSA 22:1 y PSA 23:1 explícitamente
  const psa22 = findPopularVerseNote('PSA', 22, '1');
  assert.ok(psa22, 'PSA 22:1 debe tener nota real en popular-verses-notes.json');
  assert.ok(psa22.reflection.trim().length > 40);
  const psa23 = findPopularVerseNote('PSA', 23, '1');
  assert.ok(psa23, 'PSA 23:1 debe tener nota real en popular-verses-notes.json');

  const bookCache = new Map<string, BibleBookData>();
  for (const dv of dailyVerses) {
    const note = findPopularVerseNote(dv.bookId, dv.chapter, dv.verse);
    assert.ok(note, `Falta nota curada en popular-verses-notes.json para ${dv.reference}`);
    assert.ok(note.greeting.trim().length > 5);
    assert.ok(note.reflection.trim().length > 40);
    assert.ok(note.practicalStep.trim().length > 10);
    assert.ok(note.optionalPrayer.trim().length > 10);
    assert.ok(note.whatsappSummary.trim().length > 10);

    // Verificar que la cita existe literalmente en spaonbv
    let book = bookCache.get(dv.bookId);
    if (!book) {
      book = JSON.parse(
        await fs.readFile(path.join(ROOT, 'public/data/bible/books', `${dv.bookId}.json`), 'utf8')
      ) as BibleBookData;
      bookCache.set(dv.bookId, book);
    }
    const startNum = Number.parseInt(dv.verse.split('-')[0], 10);
    const passage = extractLiteralPassageFromBook(book, dv.chapter, startNum, startNum);
    assert.ok(passage && passage.text.trim().length > 0, `Cita inválida en spaonbv: ${dv.reference}`);

    // Verificar 0 clichés prohibidos
    const blob = `${note.greeting} ${note.reflection} ${note.practicalStep} ${note.optionalPrayer} ${note.whatsappSummary}`.toLowerCase();
    for (const cliche of forbiddenCliches) {
      assert.equal(blob.includes(cliche), false, `Cliché "${cliche}" encontrado en ${dv.reference}`);
    }
  }
});

test('21. Versículo raro sin nota offline devuelve invitación serena del capítulo completo (sin avisos de conexión ni versículos anteriores)', () => {
  const rare = selectLocalFallback('Entender 1 Crónicas 1:1', {
    bookId: '1CH',
    bookName: '1 Crónicas',
    chapter: 1,
    verse: '1',
    reference: '1 Crónicas 1:1',
    text: 'Adán, Set, Enós,',
  });

  assert.equal(rare.entry.intent, 'estudio');
  assert.equal(rare.entry.practicalStep, '');
  assert.equal(rare.entry.optionalPrayer, '');
  assert.match(rare.entry.reflection, /cap[ií]tulo completo/i);
  for (const forbidden of [
    'sin conexión',
    'sin conexion',
    'cuando tengas conexión',
    'cuando tengas conexion',
    'en unos minutos',
    'vuelve a intentarlo',
    'versículos anteriores',
    'versiculos anteriores',
  ]) {
    assert.equal(
      rare.entry.reflection.toLowerCase().includes(forbidden),
      false,
      `No debe mencionar "${forbidden}" en versículo sin nota`
    );
  }
});

test('22. PWA estricta (manifest id/icons, WebViews WhatsApp/Telegram/wv, Chrome Intent) y tono dinámico de WhatsApp/Estados', async () => {
  // Manifest estrictamente instalable en Chrome Android con fondo oscuro exacto de dove-dark
  const manifest = JSON.parse(
    await fs.readFile(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8')
  ) as {
    id?: string;
    start_url?: string;
    scope?: string;
    display?: string;
    background_color?: string;
    theme_color?: string;
    icons?: Array<{ sizes?: string; purpose?: string }>;
  };
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#101527');
  assert.equal(manifest.theme_color, '#101527');
  assert.ok(manifest.icons?.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(manifest.icons?.some((i) => i.sizes === '192x192' && i.purpose === 'maskable'));
  assert.ok(manifest.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));

  // Navegadores embebidos: WhatsApp, Telegram y WebView genérico Android (; wv)
  const waAndroid = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.2',
    false
  );
  assert.equal(waAndroid.inAppBrowser, 'whatsapp');
  assert.equal(waAndroid.os, 'android');

  const tgAndroid = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 Telegram-Android',
    false
  );
  assert.equal(tgAndroid.inAppBrowser, 'telegram');

  const genericWv = detectPlatformFromUA(
    'Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.6167.143 Mobile Safari/537.36',
    false
  );
  assert.equal(genericWv.inAppBrowser, 'webview');

  // Enlace Android Chrome Intent limpia ?debug=1
  assert.equal(
    stripDebugQueryFromUrl('https://espacio-de-paz.vercel.app/?debug=1'),
    'https://espacio-de-paz.vercel.app'
  );
  assert.equal(
    buildAndroidChromeIntentUrl('https://espacio-de-paz.vercel.app/?debug=1'),
    'intent://espacio-de-paz.vercel.app#Intent;scheme=https;package=com.android.chrome;end'
  );

  // Helper de tema/tono (los 6 tonos exactos)
  assert.equal(detectWordTone({ fallbackId: 'paz' }).closingPrompt, 'Respira hondo hoy.');
  assert.equal(detectWordTone({ fallbackId: 'cansancio' }).closingPrompt, 'Un paso a la vez, no estás solo/a.');
  assert.equal(detectWordTone({ intent: 'gratitud' }).closingPrompt, 'Hoy toca agradecer lo bueno.');
  assert.equal(detectWordTone({ fallbackId: 'familia' }).closingPrompt, 'Que esto abrace tu corazón hoy.');
  assert.equal(detectWordTone({ fallbackId: 'sabiduria' }).closingPrompt, 'Que tengas claridad en tu camino.');
  assert.equal(
    detectWordTone({
      reference: 'Génesis 1:1',
      verseText: 'En el principio creó Dios los cielos y la tierra.',
    }).closingPrompt,
    '¿Cómo te llega esto hoy?'
  );

  // Burbuja dinámica de WhatsApp y caption de Estado (sin debug, sin · ONBV, sin texto SEO robótico)
  const payload: PublicSharePayload = {
    reference: 'Filipenses 4:6-7 · ONBV',
    verseText: 'No se preocupen por nada; más bien, oren y pídanle a Dios todo lo que necesiten.',
    whatsappSummary: 'Soltar lo que pesa en oración trae calma verdadera. Origen: primary Detalle: test',
    fallbackId: 'paz',
    siteUrl: 'https://espacio-de-paz.vercel.app/?debug=1',
  };
  const waMsg = buildWhatsAppChatText(payload);
  assert.match(waMsg, /^🕊️ \*Espacio de Paz\*/);
  assert.match(waMsg, /— Filipenses 4:6-7(?:\n|$)/);
  assert.equal(/ONBV/i.test(waMsg), false);
  assert.match(waMsg, /Respira hondo hoy\. 🌿/);
  assert.match(waMsg, /\n\nhttps:\/\/espacio-de-paz\.vercel\.app$/);
  assert.equal(/Origen:|Detalle:|debugError|\?debug=/i.test(waMsg), false);

  const caption = buildStatusCaptionText(payload);
  assert.equal(caption, '🕊️ Filipenses 4:6-7 · espacio-de-paz.vercel.app');
  assert.equal(caption.includes('\n'), false);
  assert.ok(caption.length <= 58);
  assert.equal(/ONBV|Origen:|Detalle:|debugError|\?debug=/i.test(caption), false);

  // Versículo suelto o con plantilla SEO robótica omite por completo el párrafo de reflexión
  const seoTaintedVerse: PublicSharePayload = {
    reference: 'Salmo 23:1 · ONBV',
    verseText: 'El Señor es mi pastor, nada me falta.',
    whatsappSummary: 'Descubre el contexto y el significado profundo de Salmo 23:1 para tu vida diaria.',
    siteUrl: 'https://espacio-de-paz.vercel.app',
  };
  const cleanVerseMsg = buildWhatsAppChatText(seoTaintedVerse);
  assert.equal(/Descubre el contexto/i.test(cleanVerseMsg), false);
  assert.equal(cleanVerseMsg.split('\n\n').length, 4);
});
