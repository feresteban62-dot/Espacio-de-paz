/**
 * Detección de plataforma y navegadores internos (TikTok, Instagram, Facebook)
 * para ofrecer instalación guiada de la PWA sin popups invasivos.
 */

export type InAppBrowserKind = 'tiktok' | 'instagram' | 'facebook' | null;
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

/**
 * Función pura de detección basada en User-Agent y estado standalone
 * (fácil de probar con tests unitarios).
 */
export function detectPlatformFromUA(userAgent: string, isStandalone: boolean): PlatformInfo {
  const ua = userAgent || '';

  // 1. Detectar navegadores internos de redes sociales
  let inAppBrowser: InAppBrowserKind = null;
  if (/tiktok|bytedancewebview|musical_ly/i.test(ua)) {
    inAppBrowser = 'tiktok';
  } else if (/instagram/i.test(ua)) {
    inAppBrowser = 'instagram';
  } else if (/fban|fbav|fb_iab|fbiab/i.test(ua)) {
    inAppBrowser = 'facebook';
  }

  // 2. Detectar sistema operativo
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const os: PlatformOS = isAndroid ? 'android' : isIos ? 'ios' : 'desktop';

  // 3. Safari real en iOS (no Chrome/Firefox/Edge en iOS ni WebView de red social)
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
    Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  // Soporte para iPadOS moderno que se reporta como Macintosh con pantalla táctil
  let ua = navigator.userAgent || '';
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) {
    ua = `${ua} iPad`;
  }

  return detectPlatformFromUA(ua, isStandalone);
}
