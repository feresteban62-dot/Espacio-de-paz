/**
 * Detección de plataforma y navegadores internos/embebidos (WhatsApp, TikTok, Instagram,
 * Facebook, Telegram y WebViews genéricos) para ofrecer instalación nativa o guiada de la PWA.
 */

export type InAppBrowserKind =
  | 'whatsapp'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'telegram'
  | 'webview'
  | null;
export type PlatformOS = 'android' | 'ios' | 'desktop';

export interface PlatformInfo {
  isStandalone: boolean;
  inAppBrowser: InAppBrowserKind;
  os: PlatformOS;
  isIosSafari: boolean;
  isAndroidChromium: boolean;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface EarlyInstallWindow extends Window {
  __edpDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  __edpAppInstalled?: boolean;
  __edpInstallListenerBound?: boolean;
}

/**
 * Registra captura temprana de `beforeinstallprompt` y `appinstalled` antes de montar React.
 */
export function initEarlyInstallPromptCapture(): void {
  if (typeof window === 'undefined') return;
  const win = window as EarlyInstallWindow;
  if (win.__edpInstallListenerBound) return;
  win.__edpInstallListenerBound = true;

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    win.__edpDeferredInstallPrompt = ev as BeforeInstallPromptEvent;
  });

  window.addEventListener('appinstalled', () => {
    win.__edpDeferredInstallPrompt = null;
    win.__edpAppInstalled = true;
  });
}

export function getEarlyDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window === 'undefined') return null;
  return (window as EarlyInstallWindow).__edpDeferredInstallPrompt ?? null;
}

export function clearEarlyDeferredInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  (window as EarlyInstallWindow).__edpDeferredInstallPrompt = null;
}

export function isEarlyAppInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as EarlyInstallWindow).__edpAppInstalled);
}

/**
 * Limpia parámetros de depuración (?debug=1 / ?debug=true) de una URL antes de abrirla o copiarla.
 */
export function stripDebugQueryFromUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'https://espacio-de-paz.vercel.app';
  try {
    const parsed = new URL(trimmed);
    parsed.searchParams.delete('debug');
    const clean = parsed.toString();
    return clean.endsWith('/') && parsed.pathname === '/' && !parsed.search && !parsed.hash
      ? clean.slice(0, -1)
      : clean;
  } catch {
    return trimmed
      .replace(/([?&])debug=(1|true)(&|$)/gi, (_m, sep: string, _v: string, tail: string) =>
        sep === '?' && tail === '&' ? '?' : tail === '&' ? '&' : ''
      )
      .replace(/[?&]$/, '');
  }
}

/**
 * Construye el enlace Android Intent para abrir directamente la URL actual en Google Chrome
 * desde un navegador embebido (WhatsApp, Instagram, Facebook, Telegram, WebView).
 */
export function buildAndroidChromeIntentUrl(rawUrl: string): string {
  const cleanUrl = stripDebugQueryFromUrl(rawUrl);
  const schemeMatch = cleanUrl.match(/^(https?):\/\/(.+)$/i);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : 'https';
  const withoutScheme = schemeMatch ? schemeMatch[2] : cleanUrl.replace(/^\/+/, '');
  return `intent://${withoutScheme}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}

/**
 * Función pura de detección basada en User-Agent y estado standalone
 * (fácil de probar con tests unitarios).
 */
export function detectPlatformFromUA(userAgent: string, isStandalone: boolean): PlatformInfo {
  const ua = userAgent || '';

  // 1. Detectar sistema operativo
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const os: PlatformOS = isAndroid ? 'android' : isIos ? 'ios' : 'desktop';

  // 2. Detectar navegadores internos/embebidos (WhatsApp, TikTok, Instagram, Facebook, Telegram, WebView)
  let inAppBrowser: InAppBrowserKind = null;
  if (/whatsapp/i.test(ua)) {
    inAppBrowser = 'whatsapp';
  } else if (/tiktok|bytedancewebview|musical_ly/i.test(ua)) {
    inAppBrowser = 'tiktok';
  } else if (/instagram/i.test(ua)) {
    inAppBrowser = 'instagram';
  } else if (/fban|fbav|fb_iab|fbiab|messenger/i.test(ua)) {
    inAppBrowser = 'facebook';
  } else if (/telegram/i.test(ua)) {
    inAppBrowser = 'telegram';
  } else if (
    isAndroid &&
    /(;\s*wv\)|version\/[\d.]+.*chrome\/[\d.]+.*mobile)/i.test(ua) &&
    !/samsungbrowser|firefox|edga|opr\//i.test(ua)
  ) {
    inAppBrowser = 'webview';
  } else if (
    isIos &&
    /applewebkit/i.test(ua) &&
    !/safari/i.test(ua) &&
    !/crios|fxios|edgios|opios/i.test(ua)
  ) {
    inAppBrowser = 'webview';
  }

  // 3. Safari real en iOS (no Chrome/Firefox/Edge en iOS ni WebView embebido)
  const isIosSafari =
    isIos &&
    inAppBrowser === null &&
    /safari/i.test(ua) &&
    !/crios|fxios|edgios|opios/i.test(ua);

  // 4. Chrome / Brave / Chromium en Android fuera de WebView interno
  const isAndroidChromium =
    isAndroid &&
    inAppBrowser === null &&
    /chrome|brave|chromium/i.test(ua) &&
    !/firefox|samsungbrowser/i.test(ua);

  return {
    isStandalone,
    inAppBrowser,
    os,
    isIosSafari,
    isAndroidChromium,
  };
}

/**
 * Detecta la plataforma real del navegador actual.
 */
export function detectCurrentPlatform(): PlatformInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isStandalone: false,
      inAppBrowser: null,
      os: 'desktop',
      isIosSafari: false,
      isAndroidChromium: false,
    };
  }

  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(navWithStandalone.standalone) ||
    Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    isEarlyAppInstalled();

  // Soporte para iPadOS moderno que se reporta como Macintosh con pantalla táctil
  let ua = navigator.userAgent || '';
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) {
    ua = `${ua} iPad`;
  }

  return detectPlatformFromUA(ua, isStandalone);
}
