import { APP_CONFIG, type ThemeId } from '../config/app.config.ts';
import { cleanIsolatedVerseText } from '../utils/verseFormat.ts';
import { detectWordTone, type WordToneId, type WordToneProfile } from '../utils/wordTone.ts';

/**
 * Datos estrictamente públicos y seguros para compartir en WhatsApp y Estados.
 * REGLA CRÍTICA DE PRIVACIDAD: esta interfaz y todas las funciones de este módulo
 * NUNCA aceptan ni incluyen mensajes personales del usuario, repreguntas, notas privadas
 * ni información de depuración (Origen, debugError, ?debug=1).
 */
export interface PublicSharePayload {
  reference: string;
  verseText: string;
  whatsappSummary?: string;
  shortReflection?: string;
  tone?: string;
  intent?: string;
  fallbackId?: string;
  siteUrl?: string;
}

export type ShareCardFormat = 'story' | 'square';

export const TRUNCATION_SUFFIX = '… (lee el pasaje completo en la app)';
const CANONICAL_PUBLIC_URL = 'https://espacio-de-paz.vercel.app';
const DOVE_MARK_ASSET_PATH = '/icons/dove-mark.png';

/**
 * Patrones de textos genéricos tipo SEO / plantilla que NUNCA deben aparecer
 * como si fueran una reflexión humana real.
 */
const ROBOTIC_SEO_PATTERNS: readonly RegExp[] = [
  /^descubre\s+el\s+contexto\b/i,
  /significado\s+profundo\s+de\b[\s\S]*para\s+tu\s+vida\s+diaria/i,
  /^un\s+pasaje\s+para\s+meditar\s+hoy\s*:/i,
  /^t[oó]mate\s+un\s+momento\s+con\s+este\s+vers[ií]culo\s+dentro\s+de\s+su\s+cap[ií]tulo\s+completo/i,
];

function stripDebugArtifacts(raw: string): string {
  return raw
    .replace(/\bOrigen\s*:[^\n]*/gi, '')
    .replace(/\bDetalle\s*:[^\n]*/gi, '')
    .replace(/\bdebugError\s*:[^\n]*/gi, '')
    .replace(/[?&]debug=(1|true)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Limpia referencias bíblicas para compartir, quitando sufijos técnicos como `· ONBV`.
 */
export function cleanShareReference(raw: string): string {
  return stripDebugArtifacts(raw)
    .replace(/\s*[·|•\-–—]\s*ONBV(?:\s*2008)?\b/gi, '')
    .replace(/\s*\(\s*ONBV(?:\s*2008)?\s*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRoboticSeoSummary(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  return ROBOTIC_SEO_PATTERNS.some((rx) => rx.test(clean));
}

function trimCleanLine(raw: string, maxChars: number): string {
  const clean = stripDebugArtifacts(raw);
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSentence = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? ')
  );
  if (lastSentence >= Math.floor(maxChars * 0.48)) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const endPunct = Math.max(
    slice.lastIndexOf('.'),
    slice.lastIndexOf('!'),
    slice.lastIndexOf('?')
  );
  if (endPunct >= Math.floor(maxChars * 0.6)) {
    return slice.slice(0, endPunct + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 24 ? slice.slice(0, lastSpace) : slice).trim().replace(/[,;:\-–—]+$/, '')}…`;
}

function sanitizeShareUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return CANONICAL_PUBLIC_URL;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    // Compartir siempre la URL raíz limpia, sin ?debug=1 ni parámetros temporales
    return `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, '');
  } catch {
    return (
      trimmed
        .replace(/[?#].*$/, '')
        .replace(/\/+$/, '') || CANONICAL_PUBLIC_URL
    );
  }
}

/**
 * Normaliza y devuelve únicamente los 4 campos públicos permitidos para compartir,
 * descartando cualquier campo privado, texto SEO robótico o dato de depuración.
 */
export function sanitizePublicSharePayload(raw: PublicSharePayload): {
  reference: string;
  verseText: string;
  whatsappSummary: string;
  siteUrl: string;
} {
  const reference =
    typeof raw.reference === 'string' ? cleanShareReference(raw.reference) : '';
  const verseText =
    typeof raw.verseText === 'string'
      ? cleanIsolatedVerseText(stripDebugArtifacts(raw.verseText))
      : '';

  const summaryCandidate =
    typeof raw.whatsappSummary === 'string' ? stripDebugArtifacts(raw.whatsappSummary) : '';
  const reflectionCandidate =
    typeof raw.shortReflection === 'string' ? stripDebugArtifacts(raw.shortReflection) : '';

  let chosenReflection = '';
  if (summaryCandidate && !isRoboticSeoSummary(summaryCandidate)) {
    chosenReflection = summaryCandidate;
  } else if (reflectionCandidate && !isRoboticSeoSummary(reflectionCandidate)) {
    chosenReflection = reflectionCandidate;
  }
  const whatsappSummary = chosenReflection ? trimCleanLine(chosenReflection, 150) : '';

  const envSiteUrl = APP_CONFIG.siteUrl.trim().replace(/\/+$/, '');
  const browserOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    /^https:\/\//i.test(window.location.origin) &&
    !/^https:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(window.location.origin)
      ? window.location.origin.trim().replace(/\/+$/, '')
      : '';

  const fallbackOrigin = envSiteUrl || browserOrigin || CANONICAL_PUBLIC_URL;
  const chosenUrl =
    typeof raw.siteUrl === 'string' && raw.siteUrl.trim() ? raw.siteUrl.trim() : fallbackOrigin;
  const siteUrl = sanitizeShareUrl(chosenUrl);

  return { reference, verseText, whatsappSummary, siteUrl };
}

export function resolveShareTone(raw: PublicSharePayload): WordToneProfile {
  const safe = sanitizePublicSharePayload(raw);
  const publicReflectionContext =
    typeof raw.shortReflection === 'string' && !isRoboticSeoSummary(raw.shortReflection)
      ? stripDebugArtifacts(raw.shortReflection)
      : undefined;
  return detectWordTone({
    tone: typeof raw.tone === 'string' ? raw.tone : undefined,
    intent: typeof raw.intent === 'string' ? raw.intent : undefined,
    fallbackId: typeof raw.fallbackId === 'string' ? raw.fallbackId : undefined,
    reference: safe.reference,
    verseText: safe.verseText,
    reflection: publicReflectionContext,
    whatsappSummary: safe.whatsappSummary,
  });
}

/**
 * Construye mensaje de WhatsApp limpio y sin emoji huérfano:
 *
 * [Emoji principal] *Espacio de Paz*
 *
 * "[Versículo]"
 * — [Referencia limpia, sin · ONBV]
 *
 * [SOLO si hay reflexión humana real: 1–2 líneas]
 *
 * [Frase corta acorde al tono] [Emoji secundario opcional]
 *
 * https://espacio-de-paz.vercel.app
 */
export function buildWhatsAppChatText(raw: PublicSharePayload): string {
  const safe = sanitizePublicSharePayload(raw);
  const tone = resolveShareTone(raw);
  const blocks: string[] = [];

  blocks.push(`${tone.primaryEmoji} *${APP_CONFIG.appName}*`);

  if (safe.verseText) {
    const briefVerse = trimCleanLine(safe.verseText, 240);
    const quoteBlock = safe.reference
      ? `"${briefVerse}"\n— ${safe.reference}`
      : `"${briefVerse}"`;
    blocks.push(quoteBlock);
  }

  if (safe.whatsappSummary) {
    blocks.push(safe.whatsappSummary);
  }

  const closingLine = tone.secondaryEmoji
    ? `${tone.closingPrompt} ${tone.secondaryEmoji}`
    : tone.closingPrompt;
  blocks.push(closingLine);

  blocks.push(safe.siteUrl);

  return blocks.join('\n\n');
}

/**
 * Construye el caption de Estado en una sola línea limpia (máx. ~55 caracteres)
 * para que WhatsApp nunca corte con "Leer más" ni tape el diseño de la tarjeta:
 * `[Emoji] [Referencia sin · ONBV] · espacio-de-paz.vercel.app`
 */
export function buildStatusCaptionText(raw: PublicSharePayload): string {
  const safe = sanitizePublicSharePayload(raw);
  const tone = resolveShareTone(raw);
  const displayHost = safe.siteUrl.replace(/^https?:\/\//i, '');
  const label = safe.reference || APP_CONFIG.appName;
  const full = `${tone.primaryEmoji} ${label} · ${displayHost}`;

  if (full.length <= 58) return full;

  const maxLabelLen = Math.max(10, 58 - (`${tone.primaryEmoji}  · ${displayHost}`).length);
  const compactLabel =
    label.length > maxLabelLen ? `${label.slice(0, maxLabelLen - 1).trim()}…` : label;
  return `${tone.primaryEmoji} ${compactLabel} · ${displayHost}`;
}

export function buildWhatsAppDeepLink(raw: PublicSharePayload): string {
  const text = buildWhatsAppChatText(raw);
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export type TextWidthMeasurer = (text: string, fontSize: number) => number;

/**
 * Ajusta texto en múltiples líneas respetando palabras con tildes y puntuación española.
 */
export function wrapTextLinesWithMeasurer(
  text: string,
  maxWidth: number,
  fontSize: number,
  measureWidth: TextWidthMeasurer
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureWidth(candidate, fontSize) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface FittedSerifResult {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  truncated: boolean;
}

/**
 * Calcula el tamaño óptimo serif y, si un pasaje extremo aún excede el área segura
 * en el tamaño mínimo, recorta limpiamente en límite de palabra/oración agregando
 * `… (lee el pasaje completo en la app)` para impedir cualquier solapamiento.
 */
export function fitSerifBlock(
  text: string,
  maxWidth: number,
  maxHeight: number,
  maxFontSize: number,
  minFontSize: number,
  measureWidth: TextWidthMeasurer
): FittedSerifResult {
  for (let size = maxFontSize; size >= minFontSize; size -= 2) {
    const lines = wrapTextLinesWithMeasurer(text, maxWidth, size, measureWidth);
    const lineHeight = Math.round(size * 1.46);
    if (lines.length * lineHeight <= maxHeight) {
      return { fontSize: size, lineHeight, lines, truncated: false };
    }
  }

  const lineHeight = Math.round(minFontSize * 1.4);
  const maxLines = Math.max(2, Math.floor(maxHeight / lineHeight));
  const cleanCore = text.replace(/^“|”$/g, '').trim();
  const words = cleanCore.split(/\s+/).filter(Boolean);

  let low = 1;
  let high = words.length;
  let bestLines: string[] = [];

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const partial = words
      .slice(0, mid)
      .join(' ')
      .replace(/[,;:\-–—]+$/, '');
    const candidateText = `${partial}${TRUNCATION_SUFFIX}`;
    const candidateLines = wrapTextLinesWithMeasurer(
      candidateText,
      maxWidth,
      minFontSize,
      measureWidth
    );

    if (candidateLines.length <= maxLines) {
      bestLines = candidateLines;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (bestLines.length === 0) {
    bestLines = wrapTextLinesWithMeasurer(
      TRUNCATION_SUFFIX,
      maxWidth,
      minFontSize,
      measureWidth
    ).slice(0, maxLines);
  }

  return {
    fontSize: minFontSize,
    lineHeight,
    lines: bestLines,
    truncated: true,
  };
}

export interface GeneratedCardResult {
  blob: Blob;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  filename: string;
}

interface StoryEditorialPalette {
  gradTop: string;
  gradMid: string;
  gradBottom: string;
  haloInner: string;
  haloMid: string;
  accent: string;
  divider: string;
}

const STORY_TONE_PALETTES: Record<WordToneId, StoryEditorialPalette> = {
  paz: {
    gradTop: '#0F1526',
    gradMid: '#162434',
    gradBottom: '#101826',
    haloInner: 'rgba(136, 178, 168, 0.22)',
    haloMid: 'rgba(216, 176, 108, 0.08)',
    accent: '#9EC2B8',
    divider: 'rgba(158, 194, 184, 0.36)',
  },
  fuerza: {
    gradTop: '#121527',
    gradMid: '#212238',
    gradBottom: '#131625',
    haloInner: 'rgba(224, 168, 104, 0.24)',
    haloMid: 'rgba(224, 168, 104, 0.08)',
    accent: '#E3B072',
    divider: 'rgba(227, 176, 114, 0.36)',
  },
  gratitud: {
    gradTop: '#101527',
    gradMid: '#1F2841',
    gradBottom: '#131A2D',
    haloInner: 'rgba(232, 192, 112, 0.26)',
    haloMid: 'rgba(232, 192, 112, 0.09)',
    accent: '#E4BF73',
    divider: 'rgba(228, 191, 115, 0.38)',
  },
  amor: {
    gradTop: '#141427',
    gradMid: '#251D31',
    gradBottom: '#151525',
    haloInner: 'rgba(218, 152, 140, 0.22)',
    haloMid: 'rgba(216, 176, 108, 0.08)',
    accent: '#DFA094',
    divider: 'rgba(223, 160, 148, 0.36)',
  },
  guia: {
    gradTop: '#0E1527',
    gradMid: '#192740',
    gradBottom: '#10192C',
    haloInner: 'rgba(160, 188, 216, 0.22)',
    haloMid: 'rgba(216, 176, 108, 0.08)',
    accent: '#B5C8DC',
    divider: 'rgba(181, 200, 220, 0.36)',
  },
  general: {
    gradTop: '#101527',
    gradMid: '#1C2640',
    gradBottom: '#11182A',
    haloInner: 'rgba(218, 178, 108, 0.22)',
    haloMid: 'rgba(218, 178, 108, 0.07)',
    accent: '#D8B06C',
    divider: 'rgba(216, 176, 108, 0.36)',
  },
};

let cachedDoveImagePromise: Promise<HTMLImageElement | null> | null = null;

function loadDoveMarkImage(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (cachedDoveImagePromise) return cachedDoveImagePromise;

  cachedDoveImagePromise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeoutId = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timeoutId);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timeoutId);
      cachedDoveImagePromise = null;
      resolve(null);
    };
    img.src = DOVE_MARK_ASSET_PATH;
  });

  return cachedDoveImagePromise;
}

async function waitForLoraFontSafe(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 58px "Lora"'),
        document.fonts.load('italic 400 32px "Lora"'),
        document.fonts.load('500 28px "Lora"'),
        document.fonts.ready,
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 650)),
    ]);
  } catch {
    // Continuar con respaldo serif si el navegador bloquea Font Loading API
  }
}

function drawSubtleGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const tile = 128;
  const noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = tile;
  noiseCanvas.height = tile;
  const nctx = noiseCanvas.getContext('2d');
  if (!nctx) return;

  const imgData = nctx.createImageData(tile, tile);
  const data = imgData.data;
  let seed = 133791;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed >>> 24;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 8; // ~3% de opacidad sutil
  }
  nctx.putImageData(imgData, 0, 0);

  const pattern = ctx.createPattern(noiseCanvas, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawTrackedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  trackingPx: number
): void {
  if (trackingPx <= 0 || text.length <= 1) {
    ctx.fillText(text, cx, y);
    return;
  }
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((acc, w) => acc + w, 0) + trackingPx * (chars.length - 1);

  let x = cx - totalWidth / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], x, y);
    x += widths[i] + trackingPx;
  }
  ctx.textAlign = prevAlign;
}

function drawEditorialDivider(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  halfLen: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - halfLen, y);
  ctx.lineTo(cx - 12, y);
  ctx.moveTo(cx + 12, y);
  ctx.lineTo(cx + halfLen, y);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, y - 4.5);
  ctx.lineTo(cx + 4.5, y);
  ctx.lineTo(cx, y + 4.5);
  ctx.lineTo(cx - 4.5, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Genera localmente en el navegador la tarjeta editorial 9:16 edge-to-edge (1080×1920)
 * respetando estrictamente zonas seguras de WhatsApp Status:
 * - Top 0–250px: libre de texto y líneas
 * - Bottom 1560–1920px (últimos 360px): libre de texto y firma (firma en y = 1440–1520px)
 */
export async function generateShareCardImage(
  raw: PublicSharePayload,
  format: ShareCardFormat = 'story',
  _theme?: ThemeId
): Promise<GeneratedCardResult> {
  const [, doveImg] = await Promise.all([waitForLoraFontSafe(), loadDoveMarkImage()]);

  const safe = sanitizePublicSharePayload(raw);
  const tone = resolveShareTone(raw);
  const editorial = STORY_TONE_PALETTES[tone.id];
  const serifStack = '"Lora", "Iowan Old Style", Georgia, serif';
  const sansStack = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  const width = 1080;
  const height = format === 'story' ? 1920 : 1080;
  const cx = width / 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para generar la imagen.');
  }

  // 1. Fondo degradado vertical edge-to-edge adaptado al tono semántico
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, editorial.gradTop);
  bgGrad.addColorStop(0.52, editorial.gradMid);
  bgGrad.addColorStop(1, editorial.gradBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Halo radial ambiental suave centrado en el bloque editorial
  const haloCy = format === 'story' ? 760 : 480;
  const haloGrad = ctx.createRadialGradient(cx, haloCy, 24, cx, haloCy, width * 0.72);
  haloGrad.addColorStop(0, editorial.haloInner);
  haloGrad.addColorStop(0.48, editorial.haloMid);
  haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 0, width, height);

  // 3. Grano sutil procedural (~3% opacidad)
  drawSubtleGrain(ctx, width, height);

  // 4. Zonas seguras obligatorias para WhatsApp Status (y = 265 .. 1380 para bloque central, firma en 1455..1510)
  const safeTop = format === 'story' ? 275 : 88;
  const safeContentBottom = format === 'story' ? 1385 : 880;
  const textMaxWidth = 840;

  const hasRealReflection = Boolean(safe.verseText && safe.whatsappSummary);
  const mainQuote = safe.verseText || safe.whatsappSummary || APP_CONFIG.tagline;

  const measureSerif: TextWidthMeasurer = (sample, size) => {
    ctx.font = `400 ${size}px ${serifStack}`;
    return ctx.measureText(sample).width;
  };
  const measureSans: TextWidthMeasurer = (sample, size) => {
    ctx.font = `400 ${size}px ${sansStack}`;
    return ctx.measureText(sample).width;
  };

  const reflectionLines = hasRealReflection
    ? wrapTextLinesWithMeasurer(safe.whatsappSummary, 780, 30, measureSans).slice(0, 3)
    : [];

  const doveSize = doveImg ? (format === 'story' ? 104 : 84) : 0;
  const doveBlockH = doveImg ? doveSize + 36 : 0;
  const topDividerH = 26;
  const openQuoteH = 52;
  const refBlockH = safe.reference ? 72 : 16;
  const reflBlockH = reflectionLines.length > 0 ? 44 + reflectionLines.length * 44 : 0;
  const closingBlockH = 74;

  const availableZoneH = safeContentBottom - safeTop;
  const maxQuoteH = Math.max(
    220,
    availableZoneH - doveBlockH - topDividerH - openQuoteH - refBlockH - reflBlockH - closingBlockH
  );

  // Versículo en serif #FBF5F0 (50–68px ideal, bajando suavemente solo para citas muy largas)
  const maxVerseFont = format === 'story' ? 66 : 48;
  const minVerseFont = format === 'story' ? 32 : 24;
  const fitted = fitSerifBlock(
    mainQuote,
    textMaxWidth,
    maxQuoteH,
    maxVerseFont,
    minVerseFont,
    measureSerif
  );

  const quoteBlockH = fitted.lines.length * fitted.lineHeight;
  const totalBlockH =
    doveBlockH + topDividerH + openQuoteH + quoteBlockH + refBlockH + reflBlockH + closingBlockH;

  let cursorY = safeTop + Math.max(0, (availableZoneH - totalBlockH) / 2);

  // 5. Paloma dorada real integrada limpiamente sobre el bloque central (sin bordes ni caja)
  if (doveImg) {
    const doveGlow = ctx.createRadialGradient(
      cx,
      cursorY + doveSize / 2,
      8,
      cx,
      cursorY + doveSize / 2,
      doveSize * 0.95
    );
    doveGlow.addColorStop(0, 'rgba(226, 186, 114, 0.22)');
    doveGlow.addColorStop(1, 'rgba(226, 186, 114, 0)');
    ctx.fillStyle = doveGlow;
    ctx.fillRect(cx - doveSize, cursorY - doveSize * 0.5, doveSize * 2, doveSize * 2);

    ctx.drawImage(doveImg, cx - doveSize / 2, cursorY, doveSize, doveSize);
    cursorY += doveSize + 36;
  }

  // 6. Línea divisoria fina discreta sobre el bloque central
  drawEditorialDivider(ctx, cx, cursorY, 72, editorial.divider);
  cursorY += topDividerH;

  // 7. Comilla tipográfica “ translúcida
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = editorial.accent;
  ctx.globalAlpha = 0.28;
  ctx.font = `400 108px ${serifStack}`;
  ctx.fillText('“', cx, cursorY + 74);
  ctx.restore();
  cursorY += openQuoteH;

  // 8. Versículo en serif #FBF5F0 con interlineado cómodo
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FBF5F0';
  ctx.font = `400 ${fitted.fontSize}px ${serifStack}`;
  cursorY += fitted.fontSize;

  for (const line of fitted.lines) {
    ctx.fillText(line, cx, cursorY);
    cursorY += fitted.lineHeight;
  }

  // 9. Referencia en versalitas con color de acento (sin · ONBV)
  if (safe.reference) {
    cursorY += 26;
    ctx.fillStyle = editorial.accent;
    ctx.font = `600 26px ${sansStack}`;
    drawTrackedCenteredText(ctx, safe.reference.toUpperCase(), cx, cursorY, 4.2);
    cursorY += 46;
  }

  // 10. Reflexión humana real (SOLO si existe)
  if (reflectionLines.length > 0) {
    cursorY += 20;
    ctx.fillStyle = 'rgba(251, 245, 240, 0.80)';
    ctx.font = `400 30px ${sansStack}`;
    for (const rLine of reflectionLines) {
      ctx.fillText(rLine, cx, cursorY);
      cursorY += 44;
    }
    cursorY += 18;
  }

  // 11. Frase de cierre acorde al tono en cursiva
  cursorY += 34;
  ctx.fillStyle = editorial.accent;
  ctx.font = `italic 400 31px ${serifStack}`;
  ctx.fillText(tone.closingPrompt, cx, cursorY);

  // 12. Firma discreta en zona segura (y = 1440–1520px en 9:16; últimos 360px totalmente libres)
  const footerDividerY = format === 'story' ? 1420 : 922;
  drawEditorialDivider(ctx, cx, footerDividerY, 54, editorial.divider);

  const brandY = format === 'story' ? 1468 : 968;
  ctx.fillStyle = 'rgba(251, 245, 240, 0.82)';
  ctx.font = `500 22px ${serifStack}`;
  drawTrackedCenteredText(ctx, APP_CONFIG.appName.toUpperCase(), cx, brandY, 6.2);

  const urlY = format === 'story' ? 1506 : 1004;
  const displayUrl = safe.siteUrl.replace(/^https?:\/\//i, '');
  ctx.fillStyle = 'rgba(216, 176, 108, 0.78)';
  ctx.font = `400 21px ${sansStack}`;
  ctx.fillText(displayUrl, cx, urlY);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('No se pudo exportar la imagen PNG.'));
    }, 'image/png');
  });

  const filename =
    format === 'story' ? 'espacio-de-paz-estado-9x16.png' : 'espacio-de-paz-tarjeta-1x1.png';
  const file = new File([blob], filename, { type: 'image/png' });
  const previewUrl = URL.createObjectURL(blob);

  return { blob, file, previewUrl, width, height, filename };
}

export function canShareFileNatively(file: File): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
