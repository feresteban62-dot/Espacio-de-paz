import { useEffect, useMemo, useRef, useState } from 'react';
import { useAudioReader } from '../hooks/useAudioReader';
import {
  getBibleBook,
  getBibleIndex,
  searchBibleLocal,
  type SearchProgress,
} from '../services/bibleService';
import { makeVerseKey } from '../services/storage';
import type { PublicSharePayload } from '../services/whatsappShare';
import type {
  BibleBookData,
  BibleIndex,
  BibleSearchMatch,
  BibleVerse,
  ReadingLocation,
} from '../types/bible';
import type { VerseUnderstandContext } from '../types/reflection';
import {
  BookmarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
  ShareIcon,
  SparkleIcon,
  StopIcon,
  VolumeIcon,
} from './Icons';

interface BibleReaderViewProps {
  location: ReadingLocation;
  savedVerseKeys: Set<string>;
  bibleOfflineReady: boolean;
  onChangeLocation: (loc: ReadingLocation) => void;
  onToggleSaveVerse: (payload: {
    bookId: string;
    bookName: string;
    chapter: number;
    verse: string;
    reference: string;
    text: string;
  }) => void;
  onOpenWhatsAppShare: (payload: PublicSharePayload) => void;
  onUnderstandVerse: (verse: VerseUnderstandContext) => void;
  onBackHome: () => void;
}

export function BibleReaderView({
  location,
  savedVerseKeys,
  bibleOfflineReady,
  onChangeLocation,
  onToggleSaveVerse,
  onOpenWhatsAppShare,
  onUnderstandVerse,
  onBackHome,
}: BibleReaderViewProps) {
  const [index, setIndex] = useState<BibleIndex | null>(null);
  const [bookData, setBookData] = useState<BibleBookData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedVerse, setSelectedVerse] = useState<BibleVerse | null>(null);

  // Estado del buscador local
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<SearchProgress | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  // Audio sereno por capítulo (detiene automáticamente al cambiar capítulo o desmontar)
  const audio = useAudioReader();

  // Cargar índice de los 66 libros
  useEffect(() => {
    let active = true;
    getBibleIndex()
      .then((data) => {
        if (active) setIndex(data);
      })
      .catch((err: Error) => {
        if (active) setLoadError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  // Cargar libro seleccionado
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setSelectedVerse(null);

    getBibleBook(location.bookId)
      .then((data) => {
        if (!active) return;
        setBookData(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (!active) return;
        setLoadError(err.message);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [location.bookId]);

  // Detener audio y limpiar selección al cambiar libro/capítulo
  useEffect(() => {
    audio.stop();
    setSelectedVerse(null);
  }, [location.bookId, location.chapter, audio.stop]);

  // Desplazar suavemente a versículo destacado si existe
  useEffect(() => {
    if (!location.highlightVerse || loading) return;
    const el = document.getElementById(`verse-${location.highlightVerse}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [location.bookId, location.chapter, location.highlightVerse, loading]);

  // Cerrar barrita flotante con tecla Escape
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSelectedVerse(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Buscador local con debounce sobre la Biblia descargada
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }

    if (trimmed.length < 2) {
      setSearching(false);
      setSearchProgress(null);
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;

    const timer = window.setTimeout(() => {
      setSearching(true);
      searchBibleLocal(trimmed, {
        maxResults: 80,
        signal: controller.signal,
        onProgress: (prog) => {
          if (!controller.signal.aborted) {
            setSearchProgress(prog);
          }
        },
      })
        .then((finalProg) => {
          if (!controller.signal.aborted) {
            setSearchProgress(finalProg);
            setSearching(false);
          }
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setSearching(false);
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const currentBookMeta = useMemo(
    () => index?.books.find((b) => b.id === location.bookId) ?? null,
    [index, location.bookId]
  );

  const otBooks = useMemo(
    () => index?.books.filter((b) => b.testament === 'AT') ?? [],
    [index]
  );

  const ntBooks = useMemo(
    () => index?.books.filter((b) => b.testament === 'NT') ?? [],
    [index]
  );

  const currentChapterData = useMemo(() => {
    if (!bookData) return null;
    return (
      bookData.chapters.find((c) => c.chapter === location.chapter) ??
      bookData.chapters[0] ??
      null
    );
  }, [bookData, location.chapter]);

  const chapterCount = currentBookMeta?.chapters ?? bookData?.chapters.length ?? 1;

  // Navegación Anterior / Siguiente (cruza libros suavemente)
  const navTargets = useMemo(() => {
    if (!index || !currentBookMeta) {
      return { prev: null as ReadingLocation | null, next: null as ReadingLocation | null };
    }
    const bookIdx = index.books.findIndex((b) => b.id === currentBookMeta.id);

    let prev: ReadingLocation | null = null;
    if (location.chapter > 1) {
      prev = { bookId: currentBookMeta.id, chapter: location.chapter - 1 };
    } else if (bookIdx > 0) {
      const prevBook = index.books[bookIdx - 1];
      prev = { bookId: prevBook.id, chapter: prevBook.chapters };
    }

    let next: ReadingLocation | null = null;
    if (location.chapter < currentBookMeta.chapters) {
      next = { bookId: currentBookMeta.id, chapter: location.chapter + 1 };
    } else if (bookIdx >= 0 && bookIdx < index.books.length - 1) {
      const nextBook = index.books[bookIdx + 1];
      next = { bookId: nextBook.id, chapter: 1 };
    }

    return { prev, next };
  }, [index, currentBookMeta, location.chapter]);

  function goToLocation(target: ReadingLocation) {
    audio.stop();
    onChangeLocation(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSelectMatch(match: BibleSearchMatch) {
    audio.stop();
    setSearchQuery('');
    setSearchProgress(null);
    onChangeLocation({
      bookId: match.bookId,
      chapter: match.chapter,
      highlightVerse: match.verse,
    });
  }

  function buildReference(verseNum: string): string {
    const name = bookData?.id === 'PSA' ? 'Salmo' : (bookData?.name ?? location.bookId);
    return `${name} ${location.chapter}:${verseNum}`;
  }

  const chapterHeading = bookData
    ? `${bookData.id === 'PSA' ? 'Salmo' : bookData.name} ${location.chapter}`
    : 'Cargando…';

  const canListenChapter = audio.canPlay('bible_chapter');

  function handleListenChapter() {
    if (!canListenChapter || !currentChapterData || !bookData) return;
    if (audio.state === 'playing') {
      audio.pause();
      return;
    }
    if (audio.state === 'paused') {
      audio.resume();
      return;
    }
    const segments = [
      `${chapterHeading}.`,
      ...currentChapterData.verses.map((v) => v.t),
    ];
    audio.play({ kind: 'bible_chapter', segments });
  }

  const selectedVerseKey = selectedVerse
    ? makeVerseKey(location.bookId, location.chapter, selectedVerse.v)
    : '';
  const isSelectedSaved = selectedVerse ? savedVerseKeys.has(selectedVerseKey) : false;

  function handleUnderstand() {
    if (!selectedVerse || !bookData) return;
    audio.stop();
    const payload: VerseUnderstandContext = {
      bookId: bookData.id,
      bookName: bookData.name,
      chapter: location.chapter,
      verse: selectedVerse.v,
      reference: buildReference(selectedVerse.v),
      text: selectedVerse.t,
    };
    setSelectedVerse(null);
    onUnderstandVerse(payload);
  }

  function handleSaveSelected() {
    if (!selectedVerse || !bookData) return;
    onToggleSaveVerse({
      bookId: bookData.id,
      bookName: bookData.name,
      chapter: location.chapter,
      verse: selectedVerse.v,
      reference: buildReference(selectedVerse.v),
      text: selectedVerse.t,
    });
  }

  function handleWhatsApp() {
    if (!selectedVerse || !bookData) return;
    const ref = buildReference(selectedVerse.v);
    const text = selectedVerse.t;
    setSelectedVerse(null);
    onOpenWhatsAppShare({
      reference: ref,
      verseText: text,
    });
  }

  const testamentEyebrow =
    bookData?.testament === 'NT' ? 'Nuevo Testamento' : 'Antiguo Testamento';

  return (
    <section aria-label="Leer la Biblia">
      <div className="subpage-header-stacked">
        <button
          type="button"
          className="back-btn"
          onClick={() => {
            audio.stop();
            onBackHome();
          }}
        >
          <ChevronLeftIcon size={18} />
          <span>Inicio</span>
        </button>
        <h1 className="page-title">Leer la Biblia</h1>
      </div>

      {/* Selector limpio de libro, capítulo y buscador local */}
      <div className="bible-controls">
        <div className="selector-row">
          <label className="sr-only" htmlFor="bible-book-select">
            Seleccionar libro
          </label>
          <select
            id="bible-book-select"
            className="select-field"
            value={location.bookId}
            onChange={(e) => goToLocation({ bookId: e.target.value, chapter: 1 })}
            disabled={!index}
          >
            <optgroup label="Antiguo Testamento (39)">
              {otBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Nuevo Testamento (27)">
              {ntBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </optgroup>
          </select>

          <label className="sr-only" htmlFor="bible-chapter-select">
            Seleccionar capítulo
          </label>
          <select
            id="bible-chapter-select"
            className="select-field select-chapter"
            value={location.chapter}
            onChange={(e) =>
              goToLocation({ bookId: location.bookId, chapter: Number(e.target.value) })
            }
          >
            {Array.from({ length: chapterCount }, (_, i) => i + 1).map((num) => (
              <option key={num} value={num}>
                Cap. {num}
              </option>
            ))}
          </select>
        </div>

        {/* Buscador local sobre la Biblia */}
        <div className="search-box-row">
          <div className="search-input-wrap">
            <span className="search-icon-left">
              <SearchIcon size={17} />
            </span>
            <label htmlFor="bible-local-search" className="sr-only">
              Buscar palabras en la Biblia
            </label>
            <input
              id="bible-local-search"
              type="search"
              className="search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar palabra en la Biblia…"
              autoComplete="off"
            />
            {searchQuery && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Resultados del buscador local */}
      {searchQuery.trim().length >= 2 && (
        <div className="search-results-panel" aria-live="polite">
          <p className="search-meta">
            {searching
              ? `Buscando en la Biblia (${searchProgress?.scannedBooks ?? 0} de ${searchProgress?.totalBooks ?? 66} libros)…`
              : searchProgress && searchProgress.matches.length > 0
                ? `${searchProgress.matches.length}${searchProgress.truncated ? '+' : ''} coincidencias locales`
                : 'No se encontraron versículos con esa palabra.'}
          </p>

          {searchProgress && searchProgress.matches.length > 0 && (
            <ul className="search-result-list">
              {searchProgress.matches.map((match) => (
                <li key={`${match.bookId}-${match.chapter}-${match.verse}`}>
                  <button
                    type="button"
                    className="search-result-btn"
                    onClick={() => handleSelectMatch(match)}
                  >
                    <span className="search-result-ref">{match.reference}</span>
                    <span className="search-result-text">{match.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Texto bíblico limpio sin botones encima */}
      {loadError && (
        <div className="empty-state" role="alert">
          <p>{loadError}</p>
        </div>
      )}

      {!loadError && loading && (
        <p className="helper-text" aria-live="polite">
          Abriendo capítulo…
        </p>
      )}

      {!loadError && !loading && currentChapterData && (
        <article className="verses-canvas" aria-label={chapterHeading}>
          <header className="chapter-masthead">
            <span className="chapter-eyebrow">{testamentEyebrow}</span>
            <h2 className="chapter-heading">{chapterHeading}</h2>

            <div className="editorial-ornament" aria-hidden="true">
              <span className="editorial-ornament-line" />
              <span className="editorial-ornament-diamond" />
              <span className="editorial-ornament-line" />
            </div>

            {canListenChapter && (
              <div className="chapter-audio-actions">
                <button
                  type="button"
                  className="chapter-listen-btn"
                  data-active={audio.state !== 'idle' ? 'true' : 'false'}
                  onClick={handleListenChapter}
                >
                  {audio.state === 'playing' ? (
                    <PauseIcon size={16} />
                  ) : audio.state === 'paused' ? (
                    <PlayIcon size={16} />
                  ) : (
                    <VolumeIcon size={16} />
                  )}
                  <span>
                    {audio.state === 'playing'
                      ? 'Pausar'
                      : audio.state === 'paused'
                        ? 'Reanudar'
                        : 'Escuchar capítulo'}
                  </span>
                </button>

                {audio.state !== 'idle' && (
                  <button
                    type="button"
                    className="chapter-listen-btn"
                    onClick={() => audio.stop()}
                    aria-label="Detener lectura del capítulo"
                  >
                    <StopIcon size={16} />
                    <span>Detener</span>
                  </button>
                )}
              </div>
            )}

            <p className="reader-tap-hint">
              Toca cualquier versículo para entenderlo, guardarlo o compartirlo.
            </p>
          </header>

          {currentChapterData.verses.map((verse) => {
            const vKey = makeVerseKey(location.bookId, location.chapter, verse.v);
            const isSelected = selectedVerse?.v === verse.v;
            const isHighlighted = location.highlightVerse === verse.v;
            const isSaved = savedVerseKeys.has(vKey);

            return (
              <button
                key={verse.v}
                id={`verse-${verse.v}`}
                type="button"
                className="verse-item"
                data-selected={isSelected ? 'true' : 'false'}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                aria-pressed={isSelected}
                onClick={() =>
                  setSelectedVerse((prev) => (prev?.v === verse.v ? null : verse))
                }
              >
                <span className="verse-num">{verse.v}</span>
                <span>{verse.t}</span>
                {isSaved && (
                  <span
                    className="verse-saved-dot"
                    title="Versículo guardado"
                    aria-label="Guardado"
                  />
                )}
              </button>
            );
          })}

          <div className="bottom-chapter-nav">
            <div className="chapter-nav-row">
              <button
                type="button"
                className="chapter-arrow-btn"
                disabled={!navTargets.prev}
                onClick={() => navTargets.prev && goToLocation(navTargets.prev)}
              >
                <ChevronLeftIcon size={20} />
                <span>Anterior</span>
              </button>

              <button
                type="button"
                className="chapter-arrow-btn"
                disabled={!navTargets.next}
                onClick={() => navTargets.next && goToLocation(navTargets.next)}
              >
                <span>Siguiente</span>
                <ChevronRightIcon size={20} />
              </button>
            </div>

            {bibleOfflineReady && (
              <p className="offline-ready-note">Biblia lista sin conexión</p>
            )}
          </div>
        </article>
      )}

      {/* Barrita flotante minimalista al tocar cualquier versículo */}
      {selectedVerse && (
        <div
          className="floating-verse-bar"
          role="dialog"
          aria-label={`Acciones para ${buildReference(selectedVerse.v)}`}
        >
          <div className="floating-bar-header">
            <span className="floating-bar-ref">{buildReference(selectedVerse.v)}</span>
            <button
              type="button"
              className="floating-bar-close"
              onClick={() => setSelectedVerse(null)}
              aria-label="Cerrar barra de acciones"
            >
              <CloseIcon size={17} />
            </button>
          </div>

          <div className="floating-bar-actions">
            <button type="button" className="floating-action-btn" onClick={handleUnderstand}>
              <SparkleIcon size={16} />
              <span>Entender</span>
            </button>

            <button
              type="button"
              className="floating-action-btn"
              data-active={isSelectedSaved ? 'true' : 'false'}
              onClick={handleSaveSelected}
            >
              <BookmarkIcon size={16} filled={isSelectedSaved} />
              <span>{isSelectedSaved ? 'Guardado' : 'Guardar'}</span>
            </button>

            <button type="button" className="floating-action-btn" onClick={handleWhatsApp}>
              <ShareIcon size={16} />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
