import { useCallback, useMemo, useState } from 'react';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { getVerseOfTheDay } from '../services/bibleService';
import { MAX_MESSAGE_LENGTH } from '../services/reflectionService';
import type { PublicSharePayload } from '../services/whatsappShare';
import type { AppView, ReadingLocation } from '../types/bible';
import type { VerseUnderstandContext } from '../types/reflection';
import type { BeforeInstallPromptEvent, PlatformInfo } from '../utils/platform';
import { cleanIsolatedVerseText } from '../utils/verseFormat';
import { MicIcon } from './Icons';
import { InstallGuideButton } from './InstallGuide';

interface HomeViewProps {
  isSubmitting: boolean;
  waitingPhase: 0 | 1;
  platform: PlatformInfo;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  installGuideOpen: boolean;
  onOpenInstallGuide: () => void;
  onCloseInstallGuide: () => void;
  onConsumeInstallPrompt: () => void;
  onAppInstalled: () => void;
  onSubmitPrompt: (message: string) => void;
  onUnderstandVerse: (verse: VerseUnderstandContext) => void;
  onShareDailyVerse: (payload: PublicSharePayload) => void;
  onNavigate: (view: AppView) => void;
  onOpenBibleLocation: (loc: ReadingLocation) => void;
  onOpenShareApp: () => void;
}

function getTimeOfDayGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 0 && hour < 6) {
    return 'Qué bueno que pasaste por aquí esta madrugada';
  }
  if (hour >= 6 && hour < 12) {
    return 'Empieza este día con calma';
  }
  if (hour >= 12 && hour < 19) {
    return 'Tómate un respiro';
  }
  return 'Baja el ritmo, ya puedes descansar';
}

function formatTodayDateEs(date: Date = new Date()): string {
  try {
    const weekday = new Intl.DateTimeFormat('es-ES', { weekday: 'long' }).format(date);
    const dayMonth = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
    }).format(date);
    return `${weekday} · ${dayMonth}`;
  } catch {
    return '';
  }
}

export function HomeView({
  isSubmitting,
  waitingPhase,
  platform,
  deferredInstallPrompt,
  installGuideOpen,
  onOpenInstallGuide,
  onCloseInstallGuide,
  onConsumeInstallPrompt,
  onAppInstalled,
  onSubmitPrompt,
  onUnderstandVerse,
  onShareDailyVerse,
  onNavigate,
  onOpenBibleLocation,
  onOpenShareApp,
}: HomeViewProps) {
  const now = useMemo(() => new Date(), []);
  const dailyVerse = useMemo(() => getVerseOfTheDay(now), [now]);
  const greetingHeadline = useMemo(() => getTimeOfDayGreeting(now), [now]);
  const todayLabel = useMemo(() => formatTodayDateEs(now), [now]);

  const [message, setMessage] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleTranscript = useCallback((spokenText: string) => {
    setMessage((prev) => {
      const trimmed = prev.trim();
      const combined = trimmed ? `${trimmed} ${spokenText}` : spokenText;
      return combined.slice(0, MAX_MESSAGE_LENGTH);
    });
    setValidationError(null);
  }, []);

  const speech = useSpeechRecognition(handleTranscript);

  function handleRequestWord() {
    if (speech.isListening) {
      speech.stopListening();
    }
    const clean = message.trim();
    if (!clean) {
      setValidationError('Escribe unas líneas sobre cómo vienes hoy o lo que deseas preguntar.');
      return;
    }
    if (clean.length > MAX_MESSAGE_LENGTH) {
      setValidationError(
        `Tu mensaje supera el límite de ${MAX_MESSAGE_LENGTH} caracteres. Intenta resumirlo un poco.`
      );
      return;
    }
    setValidationError(null);
    onSubmitPrompt(clean);
  }

  const showCharCounter = message.length >= 720;
  const waitingLabel =
    waitingPhase === 0 ? 'Leyendo lo que compartes…' : 'Buscando una palabra para ti…';
  const cleanDailyText = cleanIsolatedVerseText(dailyVerse.text);

  return (
    <section className="home-view" aria-label="Inicio">
      {/* Umbral de paz: saludo vivo + halo respirando + Versículo para hoy editorial */}
      <div className="home-sanctuary-hero">
        <div className="presence-halo" aria-hidden="true" />

        <div className="greeting-block stagger-1">
          {todayLabel && <span className="greeting-date">{todayLabel}</span>}
          <h1 className="greeting-headline">{greetingHeadline}</h1>
        </div>

        <article className="daily-verse-editorial stagger-2" aria-label="Versículo para hoy">
          <div className="editorial-ornament" aria-hidden="true">
            <span className="editorial-ornament-line" />
            <span className="editorial-ornament-diamond" />
            <span className="editorial-ornament-line" />
          </div>

          <span className="daily-verse-kicker">Versículo para hoy</span>

          <blockquote className="daily-verse-quote">“{cleanDailyText}”</blockquote>

          <button
            type="button"
            className="daily-verse-ref"
            onClick={() =>
              onOpenBibleLocation({
                bookId: dailyVerse.bookId,
                chapter: dailyVerse.chapter,
                highlightVerse: dailyVerse.verse,
              })
            }
          >
            {dailyVerse.reference} · ONBV
          </button>

          <div className="daily-verse-links">
            <button
              type="button"
              className="fine-link-btn"
              onClick={() =>
                onUnderstandVerse({
                  bookId: dailyVerse.bookId,
                  bookName: dailyVerse.bookName,
                  chapter: dailyVerse.chapter,
                  verse: dailyVerse.verse,
                  reference: dailyVerse.reference,
                  text: dailyVerse.text,
                })
              }
            >
              Leer su significado
            </button>

            <button
              type="button"
              className="fine-link-btn"
              onClick={() =>
                onShareDailyVerse({
                  reference: dailyVerse.reference,
                  verseText: dailyVerse.text,
                })
              }
            >
              Compartir
            </button>
          </div>
        </article>
      </div>

      {/* Composer tranquilo de cristal cálido */}
      <div className="prompt-section stagger-3">
        <div className="calm-composer">
          <label htmlFor="calm-prompt-input" className="sr-only">
            Cuéntame cómo vienes hoy
          </label>
          <textarea
            id="calm-prompt-input"
            className="composer-textarea"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (validationError) setValidationError(null);
            }}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Cuéntame cómo vienes hoy…"
            rows={4}
            disabled={isSubmitting}
          />

          <div className="composer-toolbar">
            <div className="composer-toolbar-left">
              {speech.isSupported && (
                <button
                  type="button"
                  className="mic-pill-btn"
                  data-listening={speech.isListening ? 'true' : 'false'}
                  onClick={speech.toggleListening}
                  aria-pressed={speech.isListening}
                  disabled={isSubmitting}
                >
                  <MicIcon size={17} />
                  <span>{speech.isListening ? 'Detener' : 'Hablar'}</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="composer-submit-btn"
              onClick={handleRequestWord}
              disabled={isSubmitting}
            >
              {isSubmitting ? waitingLabel : 'Recibir una palabra'}
            </button>
          </div>
        </div>

        <div className="helper-row">
          <p className="helper-text">
            Puedes escribir cómo te sientes, preguntar por un versículo o pedir ayuda para preparar unas palabras…
          </p>
          {showCharCounter && (
            <span className="char-counter" aria-live="polite">
              {message.length} / {MAX_MESSAGE_LENGTH}
            </span>
          )}
        </div>

        {validationError && (
          <p className="speech-status" role="status" aria-live="polite">
            {validationError}
          </p>
        )}

        {speech.isListening && (
          <p className="speech-status" role="status" aria-live="polite">
            Escuchando… habla despacio y toca «Detener» cuando termines.
          </p>
        )}
        {speech.errorMessage && (
          <p className="helper-text" role="status" aria-live="polite">
            {speech.errorMessage}
          </p>
        )}
      </div>

      {/* Pie discreto (la navegación principal vive en el dock flotante inferior) */}
      <footer className="home-quiet-footer stagger-4">
        <InstallGuideButton
          platform={platform}
          deferredPrompt={deferredInstallPrompt}
          openModal={installGuideOpen}
          onOpenModal={onOpenInstallGuide}
          onCloseModal={onCloseInstallGuide}
          onConsumePrompt={onConsumeInstallPrompt}
          onInstalled={onAppInstalled}
        />

        <div className="home-quiet-links">
          <button
            type="button"
            className="subtle-about-link"
            onClick={onOpenShareApp}
          >
            Compartir este espacio
          </button>

          <span className="quiet-link-sep" aria-hidden="true">
            ·
          </span>

          <button
            type="button"
            className="subtle-about-link"
            onClick={() => onNavigate('about')}
          >
            Acerca de
          </button>
        </div>
      </footer>
    </section>
  );
}
