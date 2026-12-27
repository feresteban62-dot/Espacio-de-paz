import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AboutView } from './components/AboutView';
import { BibleReaderView } from './components/BibleReaderView';
import { BottomNav } from './components/BottomNav';
import { Header } from './components/Header';
import { HomeView } from './components/HomeView';
import { CloseIcon } from './components/Icons';
import { ReflectionView } from './components/ReflectionView';
import { SanctuaryBackdrop } from './components/SanctuaryBackdrop';
import { SavedView } from './components/SavedView';
import { ShareAppModal } from './components/ShareAppModal';
import { WhatsAppShareModal } from './components/WhatsAppShareModal';
import { APP_CONFIG, type ThemeId } from './config/app.config';
import { audioReader } from './services/audio';
import { getBibleIndex } from './services/bibleService';
import { requestReflection } from './services/reflectionService';
import {
  loadFontScale,
  loadLastReading,
  loadSavedItems,
  loadTheme,
  makeVerseKey,
  persistSavedItems,
  saveFontScale,
  saveLastReading,
  saveTheme,
} from './services/storage';
import type { PublicSharePayload } from './services/whatsappShare';
import type { AppView, ReadingLocation, SavedItem } from './types/bible';
import type {
  ConversationTurn,
  VerifiedReflection,
  VerseUnderstandContext,
} from './types/reflection';
import {
  clearEarlyDeferredInstallPrompt,
  detectCurrentPlatform,
  getEarlyDeferredInstallPrompt,
  type BeforeInstallPromptEvent,
  type PlatformInfo,
} from './utils/platform';
import { parseQrSearchParams } from './utils/qrLinks';
import { cleanIsolatedVerseText } from './utils/verseFormat';

interface NoticeState {
  title: string;
  message: string;
}

interface HistoryRouteState {
  view: AppView;
  modal?: 'whatsapp' | 'share-app' | 'install' | null;
  canPopTo?: AppView;
}

interface DeletedUndoState {
  item: SavedItem;
  index: number;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

function shouldPrecacheFullBible(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!conn) return true;
  if (conn.saveData) return false;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return false;
  return true;
}

function formatReflectionForSave(result: VerifiedReflection): string {
  const parts: string[] = [];
  if (result.greeting) parts.push(result.greeting);
  if (result.verifiedVerses.length > 0) {
    for (const v of result.verifiedVerses) {
      parts.push(`“${cleanIsolatedVerseText(v.text)}” (${v.reference})`);
    }
  }
  if (result.reflection) parts.push(result.reflection);
  if (result.outline.title || result.outline.points.length > 0) {
    const oLines: string[] = [];
    if (result.outline.title) oLines.push(`Bosquejo: ${result.outline.title}`);
    if (result.outline.hook) oLines.push(result.outline.hook);
    for (const pt of result.outline.points) {
      oLines.push(pt.heading ? `${pt.heading}: ${pt.detail}` : pt.detail);
    }
    if (result.outline.closing) oLines.push(result.outline.closing);
    parts.push(oLines.join('\n'));
  }
  if (result.practicalStep) parts.push(`Para hoy: ${result.practicalStep}`);
  if (result.optionalPrayer) parts.push(`Oración: ${result.optionalPrayer}`);
  return parts.join('\n\n');
}

export function App() {
  const [view, setView] = useState<AppView>('home');
  const [reflectionReturnView, setReflectionReturnView] = useState<'home' | 'bible'>('home');
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme());
  const [fontScale, setFontScale] = useState<number>(() => loadFontScale());
  const [readingLocation, setReadingLocation] = useState<ReadingLocation>(() => loadLastReading());
  const [savedItems, setSavedItems] = useState<SavedItem[]>(() => loadSavedItems());
  const [deletedUndo, setDeletedUndo] = useState<DeletedUndoState | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [bibleOfflineReady, setBibleOfflineReady] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Modales (WhatsApp, compartir la app y guía de instalación sincronizados con historial)
  const [sharePayload, setSharePayload] = useState<PublicSharePayload | null>(null);
  const [shareAppOpen, setShareAppOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  // Detección de plataforma + evento nativo de instalación PWA (capturado desde el inicio)
  const [platform, setPlatform] = useState<PlatformInfo>(() => detectCurrentPlatform());
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => getEarlyDeferredInstallPrompt());

  // Estado temporal de conversación en memoria (nunca guardado en disco ni servidor)
  const [conversationTurns, setConversationTurns] = useState<ConversationTurn[]>([]);
  const [reflectionLoading, setReflectionLoading] = useState(false);
  const [waitingPhase, setWaitingPhase] = useState<0 | 1>(0);
  const [dailyLimitInfo, setDailyLimitInfo] = useState<{ used: number; limit: number } | null>(
    null
  );

  const noticeTimerRef = useRef<number | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const precacheRequestedRef = useRef(false);
  const viewRef = useRef<AppView>(view);
  viewRef.current = view;

  // Ocultar el BottomNav con gracia cuando el teclado virtual está activo en móviles
  useEffect(() => {
    const isTouchOrSmall = () =>
      window.innerWidth <= 820 || 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    function onFocusIn(e: FocusEvent) {
      if (!isTouchOrSmall()) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') {
        setIsKeyboardOpen(true);
      }
    }

    function onFocusOut() {
      window.setTimeout(() => {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'TEXTAREA' && activeTag !== 'INPUT') {
          setIsKeyboardOpen(false);
        }
      }, 120);
    }

    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  // Inicializar estado de historial + soportar enlaces QR directos (`/?p=PSA-23`, `/?v=biblia`)
  useEffect(() => {
    const initialRoute = parseQrSearchParams(window.location.search);

    if (!initialRoute) {
      window.history.replaceState({ view: 'home', modal: null } satisfies HistoryRouteState, '');
      return;
    }

    if (initialRoute.bookId && initialRoute.chapter) {
      const targetBook = initialRoute.bookId;
      const targetChapter = initialRoute.chapter;
      getBibleIndex()
        .then((idx) => {
          const meta = idx.books.find((b) => b.id === targetBook);
          if (meta && targetChapter >= 1 && targetChapter <= meta.chapters) {
            const loc = { bookId: targetBook, chapter: targetChapter };
            setReadingLocation(loc);
            saveLastReading(loc);
            setView('bible');
            window.history.replaceState(
              { view: 'home', modal: null } satisfies HistoryRouteState,
              '',
              '/'
            );
            window.history.pushState(
              { view: 'bible', modal: null, canPopTo: 'home' } satisfies HistoryRouteState,
              ''
            );
          } else {
            window.history.replaceState(
              { view: 'home', modal: null } satisfies HistoryRouteState,
              '',
              '/'
            );
          }
        })
        .catch(() => {
          window.history.replaceState(
            { view: 'home', modal: null } satisfies HistoryRouteState,
            '',
            '/'
          );
        });
      return;
    }

    setView('bible');
    window.history.replaceState(
      { view: 'home', modal: null } satisfies HistoryRouteState,
      '',
      '/'
    );
    window.history.pushState(
      { view: 'bible', modal: null, canPopTo: 'home' } satisfies HistoryRouteState,
      ''
    );
  }, []);

  // Escuchar el botón físico "Atrás" de Android / gesto atrás de iOS
  useEffect(() => {
    function onPopState(event: PopStateEvent) {
      const state = (event.state ?? { view: 'home', modal: null }) as Partial<HistoryRouteState>;
      const nextModal = state.modal ?? null;
      const nextView: AppView =
        state.view === 'home' ||
        state.view === 'bible' ||
        state.view === 'saved' ||
        state.view === 'about' ||
        state.view === 'reflection'
          ? state.view
          : 'home';

      if (nextModal !== 'whatsapp') {
        setSharePayload(null);
      }
      if (nextModal !== 'share-app') {
        setShareAppOpen(false);
      }
      if (nextModal !== 'install') {
        setInstallGuideOpen(false);
      }

      if (nextView !== viewRef.current) {
        audioReader.stop();
        setView(nextView);
      }
    }

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Escuchar estado de precarga offline desde el Service Worker
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    function onSwMessage(event: MessageEvent) {
      if (event.data?.type === 'BIBLE_OFFLINE_STATUS' && event.data.ready) {
        setBibleOfflineReady(true);
      }
    }

    navigator.serviceWorker.addEventListener('message', onSwMessage);
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: 'CHECK_BIBLE_OFFLINE_STATUS' });
      })
      .catch(() => {});

    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  // Precargar los 66 libros SOLO al entrar a "Leer la Biblia" y sin ahorro de datos / 2G
  useEffect(() => {
    if (view !== 'bible' || precacheRequestedRef.current) return;
    if (!('serviceWorker' in navigator) || !shouldPrecacheFullBible()) return;

    precacheRequestedRef.current = true;
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: 'PRECACHE_BIBLE' });
      })
      .catch(() => {});
  }, [view]);

  // Capturar beforeinstallprompt, appinstalled y cambios de display-mode: standalone
  useEffect(() => {
    const earlyPrompt = getEarlyDeferredInstallPrompt();
    if (earlyPrompt) {
      setDeferredInstallPrompt(earlyPrompt);
    }

    function onBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    }
    function onAppInstalled() {
      clearEarlyDeferredInstallPrompt();
      setDeferredInstallPrompt(null);
      setPlatform((prev) => ({ ...prev, isStandalone: true }));
    }

    const standaloneMql =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    function onDisplayModeChange(ev: MediaQueryListEvent) {
      if (ev.matches) {
        clearEarlyDeferredInstallPrompt();
        setDeferredInstallPrompt(null);
        setPlatform((prev) => ({ ...prev, isStandalone: true }));
      }
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    standaloneMql?.addEventListener?.('change', onDisplayModeChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      standaloneMql?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  // Sincronizar tema con el DOM, meta theme-color (barra de estado móvil) y localStorage
  useEffect(() => {
    const palette = APP_CONFIG.themes[theme];
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.setProperty('--bg', palette.background);
    document.documentElement.style.setProperty('--bg-deep', palette.backgroundDeep);
    document.documentElement.style.setProperty('--surface', palette.surface);
    document.documentElement.style.setProperty('--surface-subtle', palette.surfaceSubtle);
    document.documentElement.style.setProperty('--text', palette.text);
    document.documentElement.style.setProperty('--text-muted', palette.textMuted);
    document.documentElement.style.setProperty('--accent', palette.accent);
    document.documentElement.style.setProperty('--sage', palette.sage);
    document.documentElement.style.setProperty('--border', palette.border);

    const meta = document.getElementById('meta-theme-color');
    if (meta) {
      meta.setAttribute('content', palette.themeColorMeta);
    }
    saveTheme(theme);
  }, [theme]);

  // Sincronizar escala tipográfica con el DOM y localStorage
  useEffect(() => {
    document.documentElement.style.setProperty('--font-scale', String(fontScale));
    saveFontScale(fontScale);
  }, [fontScale]);

  const showNotice = useCallback((title: string, message: string) => {
    setNotice({ title, message });
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
    }, 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      if (waitingTimerRef.current !== null) window.clearTimeout(waitingTimerRef.current);
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const beginWaitingCycle = useCallback(() => {
    setWaitingPhase(0);
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
    }
    waitingTimerRef.current = window.setTimeout(() => {
      setWaitingPhase(1);
    }, 1700);
  }, []);

  const endWaitingCycle = useCallback(() => {
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    setWaitingPhase(0);
  }, []);

  const savedVerseKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of savedItems) {
      if (item.kind === 'verse' && item.bookId && item.chapter && item.verse) {
        set.add(makeVerseKey(item.bookId, item.chapter, item.verse));
      }
    }
    return set;
  }, [savedItems]);

  const handleDecreaseFont = useCallback(() => {
    const { minFontScale, stepFontScale } = APP_CONFIG.typography;
    setFontScale((prev) =>
      Math.max(minFontScale, Math.round((prev - stepFontScale) * 100) / 100)
    );
  }, []);

  const handleIncreaseFont = useCallback(() => {
    const { maxFontScale, stepFontScale } = APP_CONFIG.typography;
    setFontScale((prev) =>
      Math.min(maxFontScale, Math.round((prev + stepFontScale) * 100) / 100)
    );
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'day' ? 'night' : 'day'));
  }, []);

  const pushView = useCallback((nextView: AppView) => {
    audioReader.stop();
    if (nextView === viewRef.current) return;
    window.history.pushState(
      { view: nextView, modal: null, canPopTo: viewRef.current } satisfies HistoryRouteState,
      ''
    );
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateBackTo = useCallback((targetView: AppView) => {
    audioReader.stop();
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.canPopTo === targetView) {
      window.history.back();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    window.history.replaceState({ view: targetView, modal: null } satisfies HistoryRouteState, '');
    setView(targetView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleDockSelect = useCallback(
    (target: 'home' | 'bible' | 'saved') => {
      if (target === viewRef.current) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (target === 'home') {
        navigateBackTo('home');
      } else {
        pushView(target);
      }
    },
    [navigateBackTo, pushView]
  );

  const handleOpenWhatsAppModal = useCallback((payload: PublicSharePayload) => {
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal !== 'whatsapp') {
      window.history.pushState(
        { view: viewRef.current, modal: 'whatsapp' } satisfies HistoryRouteState,
        ''
      );
    }
    setSharePayload(payload);
  }, []);

  const handleCloseWhatsAppModal = useCallback(() => {
    setSharePayload(null);
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal === 'whatsapp') {
      window.history.back();
    }
  }, []);

  const handleOpenShareAppModal = useCallback(() => {
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal !== 'share-app') {
      window.history.pushState(
        { view: viewRef.current, modal: 'share-app' } satisfies HistoryRouteState,
        ''
      );
    }
    setShareAppOpen(true);
  }, []);

  const handleCloseShareAppModal = useCallback(() => {
    setShareAppOpen(false);
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal === 'share-app') {
      window.history.back();
    }
  }, []);

  const handleOpenInstallGuideModal = useCallback(() => {
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal !== 'install') {
      window.history.pushState(
        { view: viewRef.current, modal: 'install' } satisfies HistoryRouteState,
        ''
      );
    }
    setInstallGuideOpen(true);
  }, []);

  const handleCloseInstallGuideModal = useCallback(() => {
    setInstallGuideOpen(false);
    const currentState = window.history.state as HistoryRouteState | null;
    if (currentState?.modal === 'install') {
      window.history.back();
    }
  }, []);

  const handleChangeReadingLocation = useCallback((loc: ReadingLocation) => {
    setReadingLocation(loc);
    saveLastReading(loc);
  }, []);

  const handleOpenBibleLocation = useCallback(
    (loc: ReadingLocation) => {
      handleChangeReadingLocation(loc);
      pushView('bible');
    },
    [handleChangeReadingLocation, pushView]
  );

  const handleToggleSaveVerse = useCallback(
    (payload: {
      bookId: string;
      bookName: string;
      chapter: number;
      verse: string;
      reference: string;
      text: string;
    }) => {
      const key = makeVerseKey(payload.bookId, payload.chapter, payload.verse);
      const now = new Date().toISOString();

      setSavedItems((prev) => {
        const exists = prev.some((i) => i.id === key);
        const updated = exists
          ? prev.filter((i) => i.id !== key)
          : [
              {
                id: key,
                kind: 'verse' as const,
                reference: payload.reference,
                bookId: payload.bookId,
                chapter: payload.chapter,
                verse: payload.verse,
                text: payload.text,
                privateNote: '',
                createdAt: now,
                updatedAt: now,
              },
              ...prev,
            ];
        const persisted = persistSavedItems(updated);
        if (!persisted.ok) {
          showNotice(
            'No se pudo guardar en este dispositivo',
            'Tu navegador tiene el espacio lleno o está en modo privado restringido.'
          );
          return prev;
        }
        showNotice(
          exists ? 'Quitado de Guardados' : 'Versículo guardado',
          exists
            ? `${payload.reference} se quitó de tu lista local.`
            : `${payload.reference} se guardó en este dispositivo.`
        );
        return updated;
      });
    },
    [showNotice]
  );

  const handleAddReflection = useCallback(
    (text: string) => {
      const now = new Date().toISOString();
      const newItem: SavedItem = {
        id: `reflection:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
        kind: 'reflection',
        text,
        privateNote: '',
        createdAt: now,
        updatedAt: now,
      };
      setSavedItems((prev) => {
        const updated = [newItem, ...prev];
        const persisted = persistSavedItems(updated);
        if (!persisted.ok) {
          showNotice(
            'No se pudo guardar en este dispositivo',
            'Tu navegador tiene el espacio lleno o está en modo privado restringido.'
          );
          return prev;
        }
        showNotice(
          'Reflexión guardada',
          'Puedes encontrarla en Guardados y añadirle una nota privada cuando quieras.'
        );
        return updated;
      });
    },
    [showNotice]
  );

  const handleSaveReflectionCard = useCallback(
    (result: VerifiedReflection) => {
      handleAddReflection(formatReflectionForSave(result));
    },
    [handleAddReflection]
  );

  const handleUpdateNote = useCallback(
    (id: string, note: string) => {
      const now = new Date().toISOString();
      setSavedItems((prev) => {
        const updated = prev.map((item) =>
          item.id === id ? { ...item, privateNote: note, updatedAt: now } : item
        );
        const persisted = persistSavedItems(updated);
        if (!persisted.ok) {
          showNotice(
            'No se pudo guardar la nota',
            'Tu navegador no permitió escribir en el almacenamiento local.'
          );
          return prev;
        }
        return updated;
      });
    },
    [showNotice]
  );

  const handleDeleteSavedItem = useCallback((id: string) => {
    setSavedItems((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx === -1) return prev;
      const removed = prev[idx];
      const updated = prev.filter((item) => item.id !== id);
      persistSavedItems(updated);

      setDeletedUndo({ item: removed, index: idx });
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        setDeletedUndo(null);
      }, 6500);

      return updated;
    });
  }, []);

  const handleUndoDeleteSavedItem = useCallback(() => {
    if (!deletedUndo) return;
    const { item, index } = deletedUndo;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setDeletedUndo(null);
    setSavedItems((prev) => {
      if (prev.some((i) => i.id === item.id)) return prev;
      const restored = [...prev];
      restored.splice(Math.min(index, restored.length), 0, item);
      persistSavedItems(restored);
      return restored;
    });
  }, [deletedUndo]);

  const handleSubmitHomePrompt = useCallback(
    async (userMessage: string) => {
      audioReader.stop();
      setReflectionReturnView('home');
      setConversationTurns([]);
      setDailyLimitInfo(null);
      setReflectionLoading(true);
      beginWaitingCycle();

      try {
        const outcome = await requestReflection({ message: userMessage });
        if (outcome.kind === 'validation_error') {
          showNotice('Revisa tu mensaje', outcome.errorMessage || 'Intenta de nuevo.');
          return;
        }
        if (outcome.kind === 'daily_limit' && outcome.limitInfo) {
          setDailyLimitInfo(outcome.limitInfo);
          pushView('reflection');
          return;
        }
        if (outcome.kind === 'success' && outcome.result) {
          setConversationTurns([{ userMessage, result: outcome.result }]);
          pushView('reflection');
        }
      } finally {
        setReflectionLoading(false);
        endWaitingCycle();
      }
    },
    [beginWaitingCycle, endWaitingCycle, pushView, showNotice]
  );

  const handleUnderstandVerse = useCallback(
    async (verseCtx: VerseUnderstandContext, origin: 'home' | 'bible') => {
      audioReader.stop();
      setReflectionReturnView(origin);
      setConversationTurns([]);
      setDailyLimitInfo(null);
      setReflectionLoading(true);
      pushView('reflection');
      beginWaitingCycle();

      try {
        const outcome = await requestReflection({ verseContext: verseCtx });
        if (outcome.kind === 'daily_limit' && outcome.limitInfo) {
          setDailyLimitInfo(outcome.limitInfo);
          return;
        }
        if (outcome.kind === 'success' && outcome.result) {
          setConversationTurns([
            { userMessage: `Entender ${verseCtx.reference}`, result: outcome.result },
          ]);
        }
      } finally {
        setReflectionLoading(false);
        endWaitingCycle();
      }
    },
    [beginWaitingCycle, endWaitingCycle, pushView]
  );

  const handleAskFollowUp = useCallback(
    async (question: string) => {
      setReflectionLoading(true);
      beginWaitingCycle();
      try {
        const outcome = await requestReflection({
          message: question,
          history: conversationTurns,
          isFollowUp: true,
        });
        if (outcome.kind === 'validation_error') {
          showNotice('Revisa tu pregunta', outcome.errorMessage || 'Intenta de nuevo.');
          return;
        }
        if (outcome.kind === 'success' && outcome.result) {
          setConversationTurns((prev) => [
            ...prev,
            { userMessage: question, result: outcome.result! },
          ]);
        }
      } finally {
        setReflectionLoading(false);
        endWaitingCycle();
      }
    },
    [beginWaitingCycle, conversationTurns, endWaitingCycle, showNotice]
  );

  const hideBottomDock = isKeyboardOpen || sharePayload !== null || shareAppOpen || installGuideOpen;

  return (
    <>
      <SanctuaryBackdrop />

      <div className="app-shell">
        <Header
          theme={theme}
          fontScale={fontScale}
          onGoHome={() => navigateBackTo('home')}
          onDecreaseFont={handleDecreaseFont}
          onIncreaseFont={handleIncreaseFont}
          onToggleTheme={handleToggleTheme}
        />

        <main className="app-main">
          {view === 'home' && (
            <HomeView
              isSubmitting={reflectionLoading}
              waitingPhase={waitingPhase}
              platform={platform}
              deferredInstallPrompt={deferredInstallPrompt}
              installGuideOpen={installGuideOpen}
              onOpenInstallGuide={handleOpenInstallGuideModal}
              onCloseInstallGuide={handleCloseInstallGuideModal}
              onConsumeInstallPrompt={() => {
                clearEarlyDeferredInstallPrompt();
                setDeferredInstallPrompt(null);
              }}
              onAppInstalled={() => {
                clearEarlyDeferredInstallPrompt();
                setDeferredInstallPrompt(null);
                setPlatform((prev) => ({ ...prev, isStandalone: true }));
                showNotice('Instalación lista', `${APP_CONFIG.appName} se guardó en tu teléfono.`);
              }}
              onSubmitPrompt={handleSubmitHomePrompt}
              onUnderstandVerse={(v) => handleUnderstandVerse(v, 'home')}
              onShareDailyVerse={handleOpenWhatsAppModal}
              onNavigate={pushView}
              onOpenBibleLocation={handleOpenBibleLocation}
              onOpenShareApp={handleOpenShareAppModal}
            />
          )}

          {view === 'reflection' && (
            <ReflectionView
              turns={conversationTurns}
              loading={reflectionLoading}
              waitingPhase={waitingPhase}
              dailyLimitInfo={dailyLimitInfo}
              backLabel={reflectionReturnView === 'bible' ? 'Volver a la Biblia' : 'Inicio'}
              onBack={() => navigateBackTo(reflectionReturnView)}
              onOpenBibleLocation={handleOpenBibleLocation}
              onSaveReflectionCard={handleSaveReflectionCard}
              onAskFollowUp={handleAskFollowUp}
              onOpenWhatsAppShare={handleOpenWhatsAppModal}
              onShowNotice={showNotice}
              onNavigateBible={() => pushView('bible')}
              onNavigateSaved={() => pushView('saved')}
            />
          )}

          {view === 'bible' && (
            <BibleReaderView
              location={readingLocation}
              savedVerseKeys={savedVerseKeys}
              bibleOfflineReady={bibleOfflineReady}
              onChangeLocation={handleChangeReadingLocation}
              onToggleSaveVerse={handleToggleSaveVerse}
              onOpenWhatsAppShare={handleOpenWhatsAppModal}
              onUnderstandVerse={(v) => handleUnderstandVerse(v, 'bible')}
              onBackHome={() => navigateBackTo('home')}
            />
          )}

          {view === 'saved' && (
            <SavedView
              items={savedItems}
              hasUndoItem={deletedUndo !== null}
              onUndoDelete={handleUndoDeleteSavedItem}
              onUpdateNote={handleUpdateNote}
              onAddReflection={handleAddReflection}
              onDeleteItem={handleDeleteSavedItem}
              onOpenBibleLocation={handleOpenBibleLocation}
              onOpenAbout={() => pushView('about')}
              onBackHome={() => navigateBackTo('home')}
            />
          )}

          {view === 'about' && (
            <AboutView
              bibleOfflineReady={bibleOfflineReady}
              onBackHome={() => navigateBackTo('home')}
              onOpenShareApp={handleOpenShareAppModal}
            />
          )}
        </main>

        <BottomNav
          activeView={view}
          savedCount={savedItems.length}
          hidden={hideBottomDock}
          onSelect={handleDockSelect}
        />

        <WhatsAppShareModal
          payload={sharePayload}
          theme={theme}
          inAppBrowser={platform.inAppBrowser}
          onClose={handleCloseWhatsAppModal}
          onShowNotice={showNotice}
        />

        <ShareAppModal
          open={shareAppOpen}
          onClose={handleCloseShareAppModal}
          onShowNotice={showNotice}
        />

        {notice && (
          <div className="toast-banner" role="status" aria-live="polite">
            <div>
              <p className="toast-title">{notice.title}</p>
              <p className="toast-msg">{notice.message}</p>
            </div>
            <button
              type="button"
              className="floating-bar-close"
              onClick={() => setNotice(null)}
              aria-label="Cerrar aviso"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
