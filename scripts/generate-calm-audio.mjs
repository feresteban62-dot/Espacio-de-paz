#!/usr/bin/env node
/**
 * Genera una sola vez los archivos de audio de respaldo (`public/audio/reflections/<id>.mp3`)
 * a partir de `src/data/fallback-reflections.json` usando la misma API oficial `TTS_*` del `.env`
 * local (fetch nativo de Node, cero librerías pesadas) y actualiza `public/audio/manifest.json`.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const FALLBACKS_PATH = path.join(ROOT, 'src', 'data', 'fallback-reflections.json');
const BOOKS_DIR = path.join(ROOT, 'public', 'data', 'bible', 'books');
const AUDIO_DIR = path.join(ROOT, 'public', 'audio');
const REFLECTIONS_AUDIO_DIR = path.join(AUDIO_DIR, 'reflections');
const MANIFEST_PATH = path.join(AUDIO_DIR, 'manifest.json');

async function loadLocalEnv() {
  const env = { ...process.env };
  for (const filename of ['.env', '.env.local']) {
    try {
      const content = await fs.readFile(path.join(ROOT, filename), 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && !env[key]) {
          env[key] = val;
        }
      }
    } catch {
      // Archivo opcional no existe
    }
  }
  return env;
}

function cleanIsolatedQuote(raw) {
  let text = String(raw || '').trim().replace(/^»+\s*/, '');
  const openCount = (text.match(/«/g) || []).length;
  const closeCount = (text.match(/»/g) || []).length;
  if (openCount === 0 && closeCount > 0) {
    text = text.replace(/»([.,;:!?…]*)$/, '$1');
  }
  if (closeCount === 0 && openCount === 1 && text.startsWith('«')) {
    text = text.replace(/^«\s*/, '');
  }
  return text.trim();
}

async function resolvePassageText(ref) {
  const bookRaw = await fs.readFile(path.join(BOOKS_DIR, `${ref.bookId}.json`), 'utf8');
  const book = JSON.parse(bookRaw);
  const ch = book.chapters.find((c) => c.chapter === ref.chapter);
  if (!ch) return null;

  const matched = ch.verses.filter((v) => {
    const m = v.v.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return false;
    const s = Number(m[1]);
    const e = m[2] ? Number(m[2]) : s;
    return s <= ref.verseEnd && e >= ref.verseStart;
  });
  if (matched.length === 0) return null;

  const displayBook = book.id === 'PSA' ? 'Salmo' : book.name;
  const versePart =
    ref.verseStart === ref.verseEnd
      ? `versículo ${ref.verseStart}`
      : `versículos ${ref.verseStart} al ${ref.verseEnd}`;
  const spokenRef =
    book.id === 'PSA'
      ? `Salmo ${ref.chapter}, ${versePart}`
      : `${displayBook}, capítulo ${ref.chapter}, ${versePart}`;

  return `${spokenRef}. ${cleanIsolatedQuote(matched.map((m) => m.t).join(' '))}`;
}

async function buildSpokenScript(entry) {
  const parts = [];
  if (entry.greeting) parts.push(entry.greeting);

  for (const ref of entry.references || []) {
    const text = await resolvePassageText(ref);
    if (text) parts.push(text);
  }

  if (entry.reflection) parts.push(entry.reflection);
  if (entry.practicalStep) parts.push(`Para hoy. ${entry.practicalStep}`);
  if (entry.optionalPrayer) parts.push(`Oración. ${entry.optionalPrayer}`);

  return parts.join('\n\n').slice(0, 1580);
}

function wrapPcm16AsWav(pcmBytes, sampleRate = 24000, channels = 1) {
  const headerSize = 44;
  const totalSize = headerSize + pcmBytes.length;
  const out = Buffer.alloc(totalSize);
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(totalSize - 8, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(byteRate, 28);
  out.writeUInt16LE(blockAlign, 32);
  out.writeUInt16LE(bitsPerSample, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(pcmBytes.length, 40);
  pcmBytes.copy(out, headerSize);
  return out;
}

async function synthesizeAudio(text, cfg) {
  if (cfg.provider === 'gemini') {
    const endpoint = `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const generationConfig = { responseModalities: ['AUDIO'] };
    if (cfg.voice) {
      generationConfig.speechConfig = {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voice } },
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Lee con voz serena, pausada y cálida en español latinoamericano:\n\n${text}`,
              },
            ],
          },
        ],
        generationConfig,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} desde proveedor Gemini TTS`);
    }
    const json = await res.json();
    const inlineData = json?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
      ?.inlineData;
    if (!inlineData?.data) throw new Error('Respuesta Gemini sin audio.');

    const rawBytes = Buffer.from(inlineData.data, 'base64');
    const mime = (inlineData.mimeType || 'audio/mpeg').toLowerCase();
    if (mime.includes('l16') || mime.includes('pcm')) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
      return {
        buffer: wrapPcm16AsWav(rawBytes, Number.isFinite(sampleRate) ? sampleRate : 24000, 1),
        ext: 'wav',
      };
    }
    return { buffer: rawBytes, ext: mime.includes('wav') ? 'wav' : 'mp3' };
  }

  const payload = {
    model: cfg.model,
    input: text,
    response_format: 'mp3',
    speed: 0.94,
  };
  if (cfg.voice) payload.voice = cfg.voice;

  const res = await fetch(`${cfg.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} desde proveedor TTS`);
  }
  const arrBuf = await res.arrayBuffer();
  return { buffer: Buffer.from(arrBuf), ext: 'mp3' };
}

async function main() {
  const env = await loadLocalEnv();
  const provider = (env.TTS_PROVIDER || '').trim().toLowerCase();
  const baseUrl = (env.TTS_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.TTS_API_KEY || '').trim();
  const model = (env.TTS_MODEL || '').trim();
  const voice = (env.TTS_VOICE || '').trim();

  if (!apiKey || !model || (!provider && !baseUrl)) {
    console.log('====================================================================');
    console.log('  Generador de audios de respaldo — Espacio de Paz');
    console.log('====================================================================');
    console.log('\nAún no hay credenciales TTS configuradas en tu archivo `.env` local.');
    console.log('Para generar los audios de respaldo con voz neuronal oficial:');
    console.log('  1. Copia `.env.example` a `.env` (ignorado por Git).');
    console.log('  2. Define: TTS_PROVIDER, TTS_API_BASE_URL, TTS_API_KEY, TTS_MODEL y TTS_VOICE.');
    console.log('  3. Vuelve a ejecutar: npm run audio:generate\n');
    console.log('Sin cambios realizados. La app funciona normalmente sin estos MP3.');
    return;
  }

  const resolvedProvider =
    provider === 'gemini' || provider === 'openai_compatible'
      ? provider
      : baseUrl.includes('generativelanguage.googleapis.com')
        ? 'gemini'
        : 'openai_compatible';

  const resolvedBaseUrl =
    baseUrl ||
    (resolvedProvider === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : '');

  if (!resolvedBaseUrl) {
    console.log('Falta definir TTS_API_BASE_URL en `.env`. Operación cancelada limpiamente.');
    return;
  }

  const cfg = {
    provider: resolvedProvider,
    baseUrl: resolvedBaseUrl,
    apiKey,
    model,
    voice,
  };

  await fs.mkdir(REFLECTIONS_AUDIO_DIR, { recursive: true });
  const entries = JSON.parse(await fs.readFile(FALLBACKS_PATH, 'utf8'));
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    reflections: {},
  };

  console.log(`Generando ${entries.length} audios de respaldo (${cfg.provider} / ${cfg.model})...\n`);

  for (const entry of entries) {
    const script = await buildSpokenScript(entry);
    const { buffer, ext } = await synthesizeAudio(script, cfg);
    const fileName = `${entry.id}.${ext}`;
    const outPath = path.join(REFLECTIONS_AUDIO_DIR, fileName);
    await fs.writeFile(outPath, buffer);
    manifest.reflections[entry.id] = `/audio/reflections/${fileName}`;
    console.log(`✓ ${entry.id} -> public/audio/reflections/${fileName} (${(buffer.length / 1024).toFixed(1)} KB)`);
  }

  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`\n✓ Manifiesto actualizado: public/audio/manifest.json`);
}

main().catch((err) => {
  console.error('\nNo se pudo completar la generación de audio:', err.message);
  process.exit(1);
});
