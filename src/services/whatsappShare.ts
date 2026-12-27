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
  closingAccent: string;
  divider: string;
}

/**
 * Paletas nocturnas ricas (#162038 -> #1F2D4A) sin negros aplastados ni grano
 * para resistir la compresión JPEG de WhatsApp Status sin bloques ni borrosidad.
 */
const STORY_TONE_PALETTES: Record<WordToneId, StoryEditorialPalette> = {
  paz: {
    gradTop: '#152238',
    gradMid: '#1E314C',
    gradBottom: '#16263E',
    haloInner: 'rgba(154, 206, 194, 0.14)',
    haloMid: 'rgba(154, 206, 194, 0.05)',
    accent: '#B6DED3',
    closingAccent: '#C9EAE1',
    divider: 'rgba(182, 222, 211, 0.42)',
  },
  fuerza: {
    gradTop: '#162038',
    gradMid: '#212F4D',
    gradBottom: '#18243E',
    haloInner: 'rgba(232, 188, 122, 0.14)',
    haloMid: 'rgba(232, 188, 122, 0.05)',
    accent: '#F0CC8E',
    closingAccent: '#F6DCA9',
    divider: 'rgba(240, 204, 142, 0.44)',
  },
  gratitud: {
    gradTop: '#162139',
    gradMid: '#213150',
    gradBottom: '#182540',
    haloInner: 'rgba(238, 200, 122, 0.15)',
    haloMid: 'rgba(238, 200, 122, 0.05)',
    accent: '#F2D28E',
    closingAccent: '#F8E0AA',
    divider: 'rgba(242, 210, 142, 0.44)',
  },
  amor: {
    gradTop: '#192038',
    gradMid: '#272C4B',
    gradBottom: '#1B223C',
    haloInner: 'rgba(228, 170, 158, 0.13)',
    haloMid: 'rgba(228, 170, 158, 0.04)',
    accent: '#F0BEB3',
    closingAccent: '#F7D2C9',
    divider: 'rgba(240, 190, 179, 0.42)',
  },
  guia: {
    gradTop: '#152038',
    gradMid: '#1F304E',
    gradBottom: '#17243E',
    haloInner: 'rgba(176, 206, 236, 0.14)',
    haloMid: 'rgba(176, 206, 236, 0.05)',
    accent: '#CCE0F4',
    closingAccent: '#DCEBFB',
    divider: 'rgba(204, 224, 244, 0.42)',
  },
  general: {
    gradTop: '#162038',
    gradMid: '#1F2D4A',
    gradBottom: '#17233C',
    haloInner: 'rgba(232, 198, 134, 0.13)',
    haloMid: 'rgba(232, 198, 134, 0.04)',
    accent: '#E8CA8C',
    closingAccent: '#F2DBA8',
    divider: 'rgba(232, 202, 140, 0.42)',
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
        document.fonts.load('400 62px "Lora"'),
        document.fonts.load('italic 400 37px "Lora"'),
        document.fonts.load('500 27px "Lora"'),
        document.fonts.ready,
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 1200)),
    ]);
  } catch {
    // Continuar con respaldo serif si el navegador bloquea Font Loading API
  }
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
  ctx.lineWidth = 1.8;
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
 * Genera localmente en el navegador la tarjeta editorial 9:16 edge-to-edge (1080×1920 exactos)
 * optimizada para nitidez máxima y resistencia a la compresión de WhatsApp Status:
 * - Cero ruido/grano procedural (evita borrosidad y manchas JPEG)
 * - Zonas seguras obligatorias: Top 0–250px y Bottom 1560–1920px libres (firma en y = 1456–1496px)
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

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Degradado vertical azul noche rico y amplio (sin negros aplastados ni escalones)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, editorial.gradTop);
  bgGrad.addColorStop(0.5, editorial.gradMid);
  bgGrad.addColorStop(1, editorial.gradBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Halo radial ambiental muy amplio y suave (sin mancha blanca concentrada tras las alas)
  const haloCy = format === 'story' ? 760 : 480;
  const haloGrad = ctx.createRadialGradient(cx, haloCy, 0, cx, haloCy, width * 0.88);
  haloGrad.addColorStop(0, editorial.haloInner);
  haloGrad.addColorStop(0.42, editorial.haloMid);
  haloGrad.addColorStop(0.78, 'rgba(0, 0, 0, 0)');
  haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 0, width, height);

  // 3. Zonas seguras obligatorias para WhatsApp Status (bloque central en y = 265..1378, firma en 1456..1496)
  const safeTop = format === 'story' ? 265 : 88;
  const safeContentBottom = format === 'story' ? 1378 : 872;
  const textMaxWidth = 860;

  const hasRealReflection = Boolean(safe.verseText && safe.whatsappSummary);
  const mainQuote = safe.verseText || safe.whatsappSummary || APP_CONFIG.tagline;

  const measureSerif: TextWidthMeasurer = (sample, size) => {
    ctx.font = `400 ${size}px ${serifStack}`;
    return ctx.measureText(sample).width;
  };
  const measureReflectionSans: TextWidthMeasurer = (sample, size) => {
    ctx.font = `500 ${size}px ${sansStack}`;
    return ctx.measureText(sample).width;
  };

  const reflectionFontSize = 35;
  const reflectionLineHeight = 48;
  const reflectionLines = hasRealReflection
    ? wrapTextLinesWithMeasurer(
        safe.whatsappSummary,
        836,
        reflectionFontSize,
        measureReflectionSans
      ).slice(0, 3)
    : [];

  const doveSize = doveImg ? (format === 'story' ? 108 : 84) : 0;
  const doveBlockH = doveImg ? doveSize + 30 : 0;
  const topDividerH = 24;
  const openQuoteH = 48;
  const refBlockH = safe.reference ? 70 : 14;
  const reflBlockH =
    reflectionLines.length > 0 ? 34 + reflectionLines.length * reflectionLineHeight : 0;
  const closingBlockH = 78;

  const availableZoneH = safeContentBottom - safeTop;
  const maxQuoteH = Math.max(
    220,
    availableZoneH - doveBlockH - topDividerH - openQuoteH - refBlockH - reflBlockH - closingBlockH
  );

  // Versículo principal en serif #FAF6EE puro (52–70px ideal, bajando suavemente solo en pasajes extensos)
  const maxVerseFont = format === 'story' ? 70 : 50;
  const minVerseFont = format === 'story' ? 34 : 24;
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

  // 4. Paloma dorada nítida directamente sobre el fondo limpio (sin halo concentrado tras las alas)
  if (doveImg) {
    ctx.drawImage(doveImg, cx - doveSize / 2, cursorY, doveSize, doveSize);
    cursorY += doveSize + 30;
  }

  // 5. Línea divisoria fina discreta sobre el bloque central
  drawEditorialDivider(ctx, cx, cursorY, 74, editorial.divider);
  cursorY += topDividerH;

  // 6. Comilla tipográfica “ translúcida
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = editorial.accent;
  ctx.globalAlpha = 0.28;
  ctx.font = `400 106px ${serifStack}`;
  ctx.fillText('“', cx, cursorY + 72);
  ctx.restore();
  cursorY += openQuoteH;

  // 7. Versículo principal en serif #FAF6EE puro
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FAF6EE';
  ctx.font = `400 ${fitted.fontSize}px ${serifStack}`;
  cursorY += fitted.fontSize;

  for (const line of fitted.lines) {
    ctx.fillText(line, cx, cursorY);
    cursorY += fitted.lineHeight;
  }

  // 8. Referencia firme (29px, peso 600, acento luminoso, sin · ONBV)
  if (safe.reference) {
    cursorY += 28;
    ctx.fillStyle = editorial.accent;
    ctx.font = `600 29px ${sansStack}`;
    drawTrackedCenteredText(ctx, safe.reference.toUpperCase(), cx, cursorY, 3.2);
    cursorY += 42;
  }

  // 9. Reflexión corta humana real (SOLO si existe: 35px, peso 500, #FAF6EE al 92 %)
  if (reflectionLines.length > 0) {
    cursorY += 24;
    ctx.fillStyle = 'rgba(250, 246, 238, 0.92)';
    ctx.font = `500 ${reflectionFontSize}px ${sansStack}`;
    for (const rLine of reflectionLines) {
      ctx.fillText(rLine, cx, cursorY);
      cursorY += reflectionLineHeight;
    }
    cursorY += 10;
  }

  // 10. Frase de cierre en cursiva real Lora (37px, alto contraste)
  cursorY += 34;
  ctx.fillStyle = editorial.closingAccent;
  ctx.font = `italic 400 37px ${serifStack}`;
  ctx.fillText(tone.closingPrompt, cx, cursorY);

  // 11. Firma inferior firme y legible en zona segura (y = 1456–1496px; últimos 360px libres)
  const footerDividerY = format === 'story' ? 1408 : 914;
  drawEditorialDivider(ctx, cx, footerDividerY, 58, editorial.divider);

  const brandY = format === 'story' ? 1456 : 962;
  ctx.fillStyle = 'rgba(250, 246, 238, 0.92)';
  ctx.font = `500 27px ${serifStack}`;
  drawTrackedCenteredText(ctx, APP_CONFIG.appName.toUpperCase(), cx, brandY, 5.0);

  const urlY = format === 'story' ? 1496 : 1002;
  const displayUrl = safe.siteUrl.replace(/^https?:\/\//i, '');
  ctx.fillStyle = 'rgba(250, 246, 238, 0.85)';
  ctx.font = `500 25px ${sansStack}`;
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
