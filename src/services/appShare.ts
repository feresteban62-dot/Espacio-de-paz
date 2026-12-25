import { APP_CONFIG } from '../config/app.config.ts';
import { generateQrMatrix, type QrMatrix } from '../utils/qrCode.ts';

/**
 * Utilidades estrictamente públicas para compartir la aplicación completa y generar
 * el cartel QR imprimible de forma 100 % local (cero llamadas de red, cero datos personales).
 */

export const SHARE_APP_TITLE =
  'Ayúdanos a compartir esta bonita forma de acercarnos a Dios.';
export const SHARE_APP_SUBTITLE =
  'Muéstralo para que lo escaneen o imprímelo para tu grupo o iglesia.';
export const SHARE_APP_POSTER_TAGLINE =
  'Un rincón tranquilo para leer la Biblia y encontrar calma.';

export interface ShareUrlContext {
  envSiteUrl?: string;
  windowOrigin?: string;
}

function normalizePublicUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  return `https://${cleaned}`;
}

/**
 * Resuelve la URL real de la aplicación SIN inventar dominios ficticios:
 * 1. `VITE_SITE_URL` (si está definida y no vacía)
 * 2. `window.location.origin` cuando se ejecuta en navegador
 */
export function buildShareAppUrl(context?: ShareUrlContext): string {
  const envRaw =
    context && 'envSiteUrl' in context
      ? context.envSiteUrl
      : typeof import.meta !== 'undefined'
        ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SITE_URL
        : APP_CONFIG.siteUrl;

  if (typeof envRaw === 'string' && envRaw.trim()) {
    return normalizePublicUrl(envRaw);
  }

  const originRaw =
    context && 'windowOrigin' in context
      ? context.windowOrigin
      : typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';

  if (typeof originRaw === 'string' && originRaw.trim() && originRaw.trim() !== 'null') {
    return normalizePublicUrl(originRaw);
  }

  return '';
}

export function resolvePublicAppUrl(overrideUrl?: string): string {
  if (typeof overrideUrl === 'string' && overrideUrl.trim()) {
    return normalizePublicUrl(overrideUrl);
  }
  return buildShareAppUrl();
}

export function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url.trim());
}

/**
 * Devuelve una versión limpia de la URL para mostrar visualmente (sin protocolo ni barra final).
 */
export function formatDisplayUrl(fullUrl: string): string {
  return fullUrl
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

/**
 * Construye el mensaje cálido y humano para invitar a un familiar o amigo.
 * NUNCA lee portapapeles ni incluye mensajes personales del usuario ni notas privadas.
 */
export function buildShareAppMessage(siteUrl?: string): string {
  const url = resolvePublicAppUrl(siteUrl);
  const base =
    'Te comparto este rincón tranquilo por si algún día te provoca leer la Biblia con calma o buscar una palabra que te acompañe. Es gratis, sin registro y sin anuncios:';
  return url ? `${base} ${url}` : base.replace(/:$/, '.');
}

export function buildAppWhatsAppUrl(siteUrl?: string): string {
  return `https://wa.me/?text=${encodeURIComponent(buildShareAppMessage(siteUrl))}`;
}

export const buildShareAppWhatsAppLink = buildAppWhatsAppUrl;

export interface GeneratedPosterResult {
  blob: Blob;
  previewUrl: string;
  fileName: string;
}

async function resolvePosterSerifFamily(): Promise<string> {
  const fallback = "'Iowan Old Style', Georgia, 'Times New Roman', serif";
  if (typeof document === 'undefined' || !('fonts' in document)) {
    return fallback;
  }
  try {
    await document.fonts.ready;
    if (document.fonts.check('500 32px Lora')) {
      return `Lora, ${fallback}`;
    }
  } catch {
    // Respaldo seguro
  }
  return fallback;
}

function wrapPosterLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Dibuja un QR local nítido siempre con fondo #FFFFFF limpio (sin doble borde interno),
 * buena zona de silencio y módulos #2A241F para escaneo rápido e impresión B/N.
 */
export function drawQrMatrixOnCanvas(
  ctx: CanvasRenderingContext2D,
  qr: QrMatrix,
  boxX: number,
  boxY: number,
  boxSize: number,
  quietModules = 4
): void {
  const totalModules = qr.size + quietModules * 2;
  const modulePx = Math.floor(boxSize / totalModules);
  const renderedSize = modulePx * totalModules;
  const startX = Math.round(boxX + (boxSize - renderedSize) / 2);
  const startY = Math.round(boxY + (boxSize - renderedSize) / 2);

  // Recuadro blanco puro limpio (cero doble borde)
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRectPath(ctx, boxX, boxY, boxSize, boxSize, 24);
  ctx.fill();

  ctx.fillStyle = '#2A241F';
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        ctx.fillRect(
          startX + (c + quietModules) * modulePx,
          startY + (r + quietModules) * modulePx,
          modulePx,
          modulePx
        );
      }
    }
  }
}

/**
 * Genera localmente en <canvas> el cartel vertical imprimible (1200×1600 px, 3:4)
 * en paleta clara Mañana tibia de bajo consumo de tinta.
 */
export async function generatePrintableQrPoster(
  siteUrl?: string
): Promise<GeneratedPosterResult> {
  const fullUrl = resolvePublicAppUrl(siteUrl);
  if (!fullUrl) {
    throw new Error('No se encontró una URL válida para generar el cartel QR.');
  }
  const displayUrl = formatDisplayUrl(fullUrl);
  const qr = generateQrMatrix(fullUrl);

  const width = 1200;
  const height = 1600;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No fue posible inicializar el lienzo para crear el cartel.');
  }

  const serifFamily = await resolvePosterSerifFamily();
  const sansFamily = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  // Fondo claro de bajo consumo de tinta (Mañana tibia)
  ctx.fillStyle = '#F6F1E7';
  ctx.fillRect(0, 0, width, height);

  // Hoja interior papel alabastro con borde fino
  const sheetMargin = 54;
  const sheetX = sheetMargin;
  const sheetY = sheetMargin;
  const sheetW = width - sheetMargin * 2;
  const sheetH = height - sheetMargin * 2;

  ctx.fillStyle = '#FDFBF7';
  drawRoundedRectPath(ctx, sheetX, sheetY, sheetW, sheetH, 32);
  ctx.fill();

  ctx.strokeStyle = '#E4DACB';
  ctx.lineWidth = 3;
  ctx.stroke();

  const centerX = width / 2;

  // Adorno dorado superior
  ctx.strokeStyle = '#9A6F32';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - 110, 152);
  ctx.lineTo(centerX - 18, 152);
  ctx.moveTo(centerX + 18, 152);
  ctx.lineTo(centerX + 110, 152);
  ctx.stroke();

  ctx.fillStyle = '#9A6F32';
  ctx.save();
  ctx.translate(centerX, 152);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-6, -6, 12, 12);
  ctx.restore();

  // Nombre de la app (desde app.config.ts)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2A241F';
  ctx.font = `500 66px ${serifFamily}`;
  ctx.fillText(APP_CONFIG.appName, centerX, 238);

  // Frase cálida en Lora
  ctx.fillStyle = '#5E5349';
  ctx.font = `italic 400 36px ${serifFamily}`;
  const taglineLines = wrapPosterLines(ctx, SHARE_APP_POSTER_TAGLINE, 820);
  let tagY = 324;
  for (const line of taglineLines) {
    ctx.fillText(line, centerX, tagY);
    tagY += 50;
  }

  // Bloque QR grande y nítido (620×620 sobre blanco puro)
  const qrBoxSize = 620;
  const qrBoxX = Math.round((width - qrBoxSize) / 2);
  const qrBoxY = Math.max(460, tagY + 46);
  drawQrMatrixOnCanvas(ctx, qr, qrBoxX, qrBoxY, qrBoxSize, 4);

  // Indicaciones breves debajo del QR
  const hintY = qrBoxY + qrBoxSize + 82;
  ctx.fillStyle = '#2A241F';
  ctx.font = `600 34px ${sansFamily}`;
  ctx.fillText('Apunta la cámara de tu teléfono', centerX, hintY);

  ctx.fillStyle = '#5E6F61';
  ctx.font = `500 26px ${sansFamily}`;
  ctx.fillText('Gratis · Sin registro · Sin anuncios', centerX, hintY + 58);

  // Separador fino antes de la URL
  ctx.strokeStyle = '#E4DACB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - 180, hintY + 116);
  ctx.lineTo(centerX + 180, hintY + 116);
  ctx.stroke();

  // URL limpia autoajustada para que nunca desborde incluso en dominios *.vercel.app largos
  let urlFontSize = 30;
  ctx.fillStyle = '#9A6F32';
  while (urlFontSize > 18) {
    ctx.font = `600 ${urlFontSize}px ${sansFamily}`;
    if (ctx.measureText(displayUrl).width <= sheetW - 120) break;
    urlFontSize -= 2;
  }
  ctx.fillText(displayUrl, centerX, hintY + 174);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('No se pudo exportar el cartel PNG.'));
    }, 'image/png');
  });

  const slug = APP_CONFIG.appName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  return {
    blob,
    previewUrl: URL.createObjectURL(blob),
    fileName: `cartel-qr-${slug || 'espacio-de-paz'}.png`,
  };
}
