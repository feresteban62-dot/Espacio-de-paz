import { APP_CONFIG, type ThemeId } from '../config/app.config.ts';
import { cleanIsolatedVerseText } from '../utils/verseFormat.ts';

/**
 * Datos estrictamente públicos y seguros para compartir en WhatsApp.
 * REGLA CRÍTICA DE PRIVACIDAD: esta interfaz y todas las funciones de este módulo
 * NUNCA aceptan ni incluyen mensajes personales del usuario, repreguntas ni notas privadas.
 */
export interface PublicSharePayload {
  reference: string;
  verseText: string;
  whatsappSummary?: string;
  siteUrl?: string;
}

export type ShareCardFormat = 'story' | 'square';

export const TRUNCATION_SUFFIX = '… (lee el pasaje completo en la app)';

/**
 * Normaliza y devuelve únicamente los campos permitidos para compartir públicamente,
 * descartando cualquier campo privado accidental en tiempo de ejecución.
 */
export function sanitizePublicSharePayload(raw: PublicSharePayload): {
  reference: string;
  verseText: string;
  whatsappSummary: string;
  siteUrl: string;
} {
  const reference = typeof raw.reference === 'string' ? raw.reference.trim() : '';
  const verseText =
    typeof raw.verseText === 'string' ? cleanIsolatedVerseText(raw.verseText) : '';
  const whatsappSummary =
    typeof raw.whatsappSummary === 'string' ? raw.whatsappSummary.trim().slice(0, 160) : '';

  const envSiteUrl = APP_CONFIG.siteUrl.trim().replace(/\/+$/, '');
  const browserOrigin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    /^https?:\/\//i.test(window.location.origin)
      ? window.location.origin.trim().replace(/\/+$/, '')
      : '';

  const fallbackOrigin = envSiteUrl || browserOrigin;

  const siteUrl = (typeof raw.siteUrl === 'string' && raw.siteUrl.trim()
    ? raw.siteUrl.trim()
    : fallbackOrigin
  ).replace(/\/+$/, '');

  return { reference, verseText, whatsappSummary, siteUrl };
}

/**
 * Construye texto bien formateado para grupos o chats de WhatsApp:
 * solo versículo literal verificado (limpio para cita aislada) + frase esperanzadora general + URL.
 */
export function buildWhatsAppChatText(raw: PublicSharePayload): string {
  const { reference, verseText, whatsappSummary, siteUrl } = sanitizePublicSharePayload(raw);
  const parts: string[] = [];

  if (verseText) {
    parts.push(`“${verseText}”`);
    if (reference) {
      parts.push(`— ${reference} (${APP_CONFIG.bible.shortAbbreviation})`);
    }
  }

  if (whatsappSummary) {
    parts.push(whatsappSummary);
  }

  parts.push(siteUrl ? `${APP_CONFIG.appName}: ${siteUrl}` : APP_CONFIG.appName);

  return parts.join('\n\n');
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
    const lineHeight = Math.round(size * 1.48);
    if (lines.length * lineHeight <= maxHeight) {
      return { fontSize: size, lineHeight, lines, truncated: false };
    }
  }

  // Fallback seguro en minFontSize: recortar limpiamente al espacio disponible
  const lineHeight = Math.round(minFontSize * 1.42);
  const maxLines = Math.max(2, Math.floor(maxHeight / lineHeight));
  const cleanCore = text.replace(/^“|”$/g, '').trim();
  const words = cleanCore.split(/\s+/).filter(Boolean);

  // Búsqueda binaria sobre la cantidad de palabras que caben con el sufijo de continuación
  let low = 1;
  let high = words.length;
  let bestLines: string[] = [];

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const partial = words
      .slice(0, mid)
      .join(' ')
      .replace(/[,;:\-–—]+$/, '');
    const candidateText = `“${partial}${TRUNCATION_SUFFIX}”`;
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
      `“${TRUNCATION_SUFFIX}”`,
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

function drawOpenBookEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  accentColor: string,
  haloColor: string
) {
  ctx.save();
  ctx.fillStyle = haloColor;
  ctx.beginPath();
  ctx.arc(cx, cy, 56 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 4.2 * scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const topY = cy - 6 * scale;
  const botY = cy + 26 * scale;
  const leftX = cx - 32 * scale;
  const rightX = cx + 32 * scale;

  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.bezierCurveTo(cx - 11 * scale, topY - 7 * scale, leftX + 9 * scale, topY - 7 * scale, leftX, topY - 2 * scale);
  ctx.lineTo(leftX, botY - 2 * scale);
  ctx.bezierCurveTo(leftX + 9 * scale, botY - 7 * scale, cx - 11 * scale, botY - 7 * scale, cx, botY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.bezierCurveTo(cx + 11 * scale, topY - 7 * scale, rightX - 9 * scale, topY - 7 * scale, rightX, topY - 2 * scale);
  ctx.lineTo(rightX, botY - 2 * scale);
  ctx.bezierCurveTo(rightX - 9 * scale, botY - 7 * scale, cx + 11 * scale, botY - 7 * scale, cx, botY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx, botY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy - 34 * scale);
  ctx.lineTo(cx, cy - 24 * scale);
  ctx.moveTo(cx - 19 * scale, cy - 29 * scale);
  ctx.lineTo(cx - 14 * scale, cy - 21 * scale);
  ctx.moveTo(cx + 19 * scale, cy - 29 * scale);
  ctx.lineTo(cx + 14 * scale, cy - 21 * scale);
  ctx.stroke();

  ctx.restore();
}

export interface GeneratedCardResult {
  blob: Blob;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  filename: string;
}

async function waitForLoraFontSafe(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 44px "Lora"'),
        document.fonts.load('500 30px "Lora"'),
        document.fonts.ready,
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 450)),
    ]);
  } catch {
    // Continuar con respaldo serif si el navegador bloquea Font Loading API
  }
}

/**
 * Genera localmente en el navegador una tarjeta PNG elegante en <canvas>:
 * - 'story': 1080×1920 (9:16 para Estados de WhatsApp)
 * - 'square': 1080×1080 (1:1 para grupos o chats)
 */
export async function generateShareCardImage(
  raw: PublicSharePayload,
  format: ShareCardFormat,
  theme: ThemeId
): Promise<GeneratedCardResult> {
  await waitForLoraFontSafe();

  const safe = sanitizePublicSharePayload(raw);
  const palette = APP_CONFIG.themes[theme];
  const serifStack = '"Lora", "Iowan Old Style", Georgia, serif';

  const width = 1080;
  const height = format === 'story' ? 1920 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para generar la imagen.');
  }

  // Fondo degradado suave acorde a Mañana tibia / Noche en calma
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, palette.background);
  bgGrad.addColorStop(1, palette.backgroundDeep);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Halo radial superior muy tenue
  const orbGrad = ctx.createRadialGradient(width / 2, height * 0.16, 20, width / 2, height * 0.16, width * 0.62);
  orbGrad.addColorStop(0, theme === 'night' ? 'rgba(216, 176, 108, 0.12)' : 'rgba(214, 168, 96, 0.14)');
  orbGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orbGrad;
  ctx.fillRect(0, 0, width, height);

  const marginX = 64;
  const marginY = format === 'story' ? 110 : 64;
  const cardW = width - marginX * 2;
  const cardH = height - marginY * 2;

  ctx.fillStyle = palette.surface;
  ctx.fillRect(marginX, marginY, cardW, cardH);

  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 3;
  ctx.strokeRect(marginX, marginY, cardW, cardH);

  ctx.fillStyle = palette.accent;
  ctx.fillRect(marginX, marginY, cardW, 10);

  const emblemY = format === 'story' ? marginY + 150 : marginY + 108;
  drawOpenBookEmblem(ctx, width / 2, emblemY, format === 'story' ? 1.1 : 0.92, palette.accent, palette.accentSoft);

  const mainQuote = safe.verseText
    ? `“${safe.verseText}”`
    : `“${safe.whatsappSummary || APP_CONFIG.tagline}”`;

  const textPaddingX = 88;
  const textMaxWidth = cardW - textPaddingX * 2;
  const hasSummaryBelow = Boolean(safe.verseText && safe.whatsappSummary && format === 'story');

  const contentTop = emblemY + (format === 'story' ? 130 : 92);
  const footerReserve = format === 'story' ? 255 : 200;
  const summaryReserve = hasSummaryBelow ? 185 : 0;
  const refReserve = safe.reference ? 96 : 24;
  const maxQuoteHeight = Math.max(
    200,
    marginY + cardH - footerReserve - summaryReserve - refReserve - contentTop
  );

  const measureSerif: TextWidthMeasurer = (sample, size) => {
    ctx.font = `400 ${size}px ${serifStack}`;
    return ctx.measureText(sample).width;
  };

  const fitted = fitSerifBlock(
    mainQuote,
    textMaxWidth,
    maxQuoteHeight,
    format === 'story' ? 56 : 44,
    format === 'story' ? 22 : 20,
    measureSerif
  );

  const totalBlockHeight =
    fitted.lines.length * fitted.lineHeight +
    (safe.reference ? 64 : 0) +
    (hasSummaryBelow ? 115 : 0);

  const availableCenterZone = marginY + cardH - footerReserve - contentTop;
  let cursorY =
    contentTop + Math.max(0, (availableCenterZone - totalBlockHeight) / 2) + fitted.fontSize;

  ctx.fillStyle = palette.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `400 ${fitted.fontSize}px ${serifStack}`;

  for (const line of fitted.lines) {
    ctx.fillText(line, width / 2, cursorY);
    cursorY += fitted.lineHeight;
  }

  if (safe.reference) {
    cursorY += 26;
    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${format === 'story' ? 32 : 28}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.fillText(`${safe.reference} · ONBV`, width / 2, cursorY);
  }

  if (hasSummaryBelow) {
    cursorY += 68;
    ctx.fillStyle = palette.textMuted;
    const sumMeasurer: TextWidthMeasurer = (sample, size) => {
      ctx.font = `400 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      return ctx.measureText(sample).width;
    };
    const sumLines = wrapTextLinesWithMeasurer(
      safe.whatsappSummary,
      textMaxWidth - 40,
      28,
      sumMeasurer
    ).slice(0, 3);
    ctx.font = `400 28px system-ui, -apple-system, "Segoe UI", sans-serif`;
    for (const sLine of sumLines) {
      ctx.fillText(sLine, width / 2, cursorY);
      cursorY += 40;
    }
  }

  const footerDividerY = marginY + cardH - (format === 'story' ? 175 : 136);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 140, footerDividerY);
  ctx.lineTo(width / 2 + 140, footerDividerY);
  ctx.stroke();

  ctx.fillStyle = palette.text;
  ctx.font = `500 ${format === 'story' ? 30 : 26}px ${serifStack}`;
  ctx.fillText(APP_CONFIG.appName, width / 2, footerDividerY + 56);

  const displayUrl = safe.siteUrl.replace(/^https?:\/\//i, '');
  ctx.fillStyle = palette.textMuted;
  ctx.font = `400 ${format === 'story' ? 24 : 22}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText(displayUrl, width / 2, footerDividerY + 98);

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
