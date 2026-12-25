export type ThemeId = 'day' | 'night';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  background: string;
  backgroundDeep: string;
  surface: string;
  surfaceSubtle: string;
  text: string;
  textMuted: string;
  accent: string;
  sage: string;
  accentSoft: string;
  border: string;
  themeColorMeta: string;
}

export interface AppConfig {
  /**
   * TODO: Reemplazar el nombre provisional "Espacio de Paz" por el nombre
   * definitivo de la aplicación en este único punto de configuración.
   * También actualizar `name`/`short_name` en `public/manifest.webmanifest`
   * y los metadatos estáticos de `index.html` si cambia el nombre final.
   */
  appName: string;
  shortName: string;
  tagline: string;
  /**
   * TODO: Reemplazar por la URL definitiva de producción al desplegar.
   */
  siteUrl: string;
  language: string;
  audioEnabled: boolean;
  themes: Record<ThemeId, ThemePalette>;
  openGraph: {
    title: string;
    description: string;
    type: 'website';
    image: string;
    imageAlt: string;
    locale: string;
  };
  bible: {
    translationId: string;
    translationName: string;
    shortAbbreviation: string;
    copyrightHolder: string;
    copyrightNotice: string;
    licenseName: string;
    licenseUrl: string;
    biblicaUrl: string;
    openBibleUrl: string;
    eBibleUrl: string;
    attributionText: string;
    canonNote: string;
    nonProfitNote: string;
    privacyNote: string;
    pastoralNote: string;
  };
  typography: {
    minFontScale: number;
    maxFontScale: number;
    defaultFontScale: number;
    stepFontScale: number;
  };
}

// TODO: Cambiar este nombre provisional cuando se defina el nombre definitivo.
const PROVISIONAL_APP_NAME = 'Espacio de Paz';
// TODO: Configurar VITE_SITE_URL en Vercel al publicar; si no está definida, la app usa automáticamente window.location.origin.
const ENV_SITE_URL =
  typeof import.meta !== 'undefined' &&
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SITE_URL;
const BASE_SITE_URL = (ENV_SITE_URL || '').trim().replace(/\/+$/, '');

export const APP_CONFIG: AppConfig = {
  appName: PROVISIONAL_APP_NAME,
  shortName: PROVISIONAL_APP_NAME,
  tagline: 'Acompañamiento sereno y lectura bíblica en español',
  siteUrl: BASE_SITE_URL,
  language: 'es',
  audioEnabled: true,
  themes: {
    day: {
      id: 'day',
      label: 'Mañana tibia',
      background: '#F6F1E7',
      backgroundDeep: '#EFE8DA',
      surface: '#FDFBF7',
      surfaceSubtle: '#EFE8DB',
      text: '#2A241F',
      textMuted: '#6B6056',
      accent: '#9A6F32',
      sage: '#5E6F61',
      accentSoft: '#EDE4D3',
      border: '#E4DACB',
      themeColorMeta: '#F6F1E7',
    },
    night: {
      id: 'night',
      label: 'Noche en calma',
      background: '#10141B',
      backgroundDeep: '#151B24',
      surface: '#1A202B',
      surfaceSubtle: '#212836',
      text: '#EFE9DC',
      textMuted: '#9BA1AE',
      accent: '#D8B06C',
      sage: '#7E9A96',
      accentSoft: '#252D3B',
      border: 'rgba(239, 233, 220, 0.09)',
      themeColorMeta: '#10141B',
    },
  },
  openGraph: {
    title: `${PROVISIONAL_APP_NAME} · Lectura bíblica y acompañamiento en español`,
    description:
      'Un espacio sereno, gratuito y sin anuncios para leer la Biblia en español y recibir una palabra de aliento, incluso sin conexión.',
    type: 'website',
    image: BASE_SITE_URL ? `${BASE_SITE_URL}/og-card.png` : '/og-card.png',
    imageAlt: `${PROVISIONAL_APP_NAME} — Lectura bíblica y acompañamiento en español`,
    locale: 'es_ES',
  },
  bible: {
    translationId: 'spaonbv',
    translationName: 'Biblica® Open Nueva Biblia Viva 2008',
    shortAbbreviation: 'ONBV 2008',
    copyrightHolder: 'Biblica, Inc.',
    copyrightNotice: '© 2006, 2008 Biblica, Inc.',
    licenseName: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/deed.es',
    biblicaUrl: 'https://www.biblica.com',
    openBibleUrl: 'https://open.bible',
    eBibleUrl: 'https://ebible.org/find/details.php?id=spaonbv',
    attributionText:
      'Texto bíblico tomado de Biblica® Open Nueva Biblia Viva 2008 (ONBV), © 2006, 2008 Biblica, Inc., disponible bajo licencia Creative Commons Atribución-CompartirIgual 4.0 Internacional (CC BY-SA 4.0).',
    canonNote:
      'Esta primera versión contiene los 66 libros del canon estándar (Antiguo y Nuevo Testamento) y no incluye los 7 libros deuterocanónicos.',
    nonProfitNote:
      'Es un proyecto gratuito y sin fines de lucro, sin registro, sin anuncios ni seguimiento comercial.',
    privacyNote:
      'La aplicación no almacena mensajes personales ni tiene base de datos de usuarios; tus notas y versículos guardados permanecen solo en este dispositivo. El texto que escribas para recibir una palabra se procesa únicamente de forma temporal mediante un proveedor externo de inteligencia artificial para generar la respuesta (por lo que se recomienda no incluir datos sensibles como direcciones, documentos o contraseñas).',
    pastoralNote:
      'Esta herramienta no sustituye la oración personal, la comunidad ni el acompañamiento pastoral o profesional.',
  },
  typography: {
    minFontScale: 0.85,
    maxFontScale: 1.45,
    defaultFontScale: 1.0,
    stepFontScale: 0.1,
  },
};
