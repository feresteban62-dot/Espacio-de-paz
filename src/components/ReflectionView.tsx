import { useEffect, useMemo, useRef, useState } from 'react';
import { useAudioReader } from '../hooks/useAudioReader';
import { formatReferenceForSpeech, type AudioContentKind } from '../services/audio';
import {
  NO_MATCH_FALLBACK_ID,
  UNLISTED_VERSE_FALLBACK_PREFIX,
} from '../services/fallbackService';
import { MAX_FOLLOW_UPS, MAX_MESSAGE_LENGTH } from '../services/reflectionService';
import type { PublicSharePayload } from '../services/whatsappShare';
import type { ReadingLocation } from '../types/bible';
import type { ConversationTurn, ReflectionOutline, VerifiedReflection } from '../types/reflection';
import { cleanIsolatedVerseText } from '../utils/verseFormat';
import {
  BibleDockIcon,
  BookmarkIcon,
  ChevronLeftIcon,
  CopyIcon,
  PauseIcon,
  PlayIcon,
  StopIcon,
  VolumeIcon,
  WhatsAppIcon,
} from './Icons';

interface ReflectionViewProps {
  turns: ConversationTurn[];
  loading: boolean;
  waitingPhase: 0 | 1;
  dailyLimitInfo: { used: number; limit: number } | null;
  backLabel: string;
  onBack: () => void;
  onOpenBibleLocation: (loc: ReadingLocation) => void;
  onSaveReflectionCard: (result: VerifiedReflection) => void;
  onAskFollowUp: (question: string) => void;
  onOpenWhatsAppShare: (payload: PublicSharePayload) => void;
  onShowNotice: (title: string, message: string) => void;
  onNavigateBible: () => void;
  onNavigateSaved: () => void;
}

function formatOutlinePlainText(outline: ReflectionOutline): string {
  const lines: string[] = [];
  if (outline.title) lines.push(outline.title);
  if (outline.hook) {
    lines.push('');
    lines.push(`Gancho inicial: ${outline.hook}`);
  }
  if (outline.points.length > 0) {
    lines.push('');
    for (const pt of outline.points) {
      lines.push(pt.heading ? `${pt.heading}: ${pt.detail}` : pt.detail);
    }
  }
  if (outline.closing) {
    lines.push('');
    lines.push(`Cierre: ${outline.closing}`);
  }
  return lines.join('\n').trim();
}

function buildReflectionSpeechSegments(result: VerifiedReflection): string[] {
  const segments: string[] = [];

  if (result.greeting) segments.push(result.greeting);

  for (const v of result.verifiedVerses) {
    segments.push(`${formatReferenceForSpeech(v.reference)}. ${cleanIsolatedVerseText(v.text)}`);
  }

  if (result.reflection) {
    const paras = result.reflection
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    segments.push(...paras);
  }

  if (result.intent === 'mensaje') {
    const { title, hook, points, closing } = result.outline;
    if (title) segments.push(`Bosquejo sugerido: ${title}.`);
    if (hook) segments.push(hook);
    for (const pt of points) {
      segments.push(pt.heading ? `${pt.heading}. ${pt.detail}` : pt.detail);
    }
    if (closing) segments.push(`Cierre. ${closing}`);
  }

  if (result.practicalStep) {
    segments.push(`Para hoy. ${result.practicalStep}`);
  }

  if (result.optionalPrayer) {
    segments.push(`Oración. ${result.optionalPrayer}`);
  }

  return segments;
}

export function ReflectionView({
  turns,
  loading,
  waitingPhase,
  dailyLimitInfo,
  backLabel,
  onBack,
  onOpenBibleLocation,
  onSaveReflectionCard,
  onAskFollowUp,
  onOpenWhatsAppShare,
  onShowNotice,
  onNavigateBible,
  onNavigateSaved,
}: ReflectionViewProps) {
  const [followUpText, setFollowUpText] = useState('');
  const [copiedOutlineIndex, setCopiedOutlineIndex] = useState<number | null>(null);
  const [savedTurnIndexes, setSavedTurnIndexes] = useState<Set<number>>(() => new Set());
  const [activeAudioTurnIdx, setActiveAudioTurnIdx] = useState<number | null>(null);

  const audio = useAudioReader();
  const prevTurnCountRef = useRef(turns.length);

  const showDebugInfo = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window !== 'undefined') {
      const val = new URLSearchParams(window.location.search).get('debug');
      return val === '1' || val === 'true';
    }
    return false;
  }, []);

  useEffect(() => {
    if (audio.state === 'idle') {
      setActiveAudioTurnIdx(null);
    }
  }, [audio.state]);

  useEffect(() => {
    if (turns.length > prevTurnCountRef.current && turns.length > 1) {
      const targetId = `reflection-turn-${turns.length - 1}`;
      const timer = window.setTimeout(() => {
        const el = document.getElementById(targetId);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      prevTurnCountRef.current = turns.length;
      return () => window.clearTimeout(timer);
    }
    prevTurnCountRef.current = turns.length;
  }, [turns.length]);

  useEffect(() => {
    if (turns.length <= 1) {
      setSavedTurnIndexes(new Set());
      setCopiedOutlineIndex(null);
    }
  }, [turns.length]);

  const followUpsUsed = Math.max(0, turns.length - 1);
  const remainingFollowUps = Math.max(0, MAX_FOLLOW_UPS - followUpsUsed);
  const latestTurn = turns[turns.length - 1] ?? null;
  const canFollowUp =
    !loading &&
    !dailyLimitInfo &&
    latestTurn !== null &&
    latestTurn.result.intent !== 'fuera_de_tema' &&
    remainingFollowUps > 0;

  async function handleCopyOutline(outline: ReflectionOutline, index: number) {
    const plain = formatOutlinePlainText(outline);
    if (!plain) return;
    try {
      await navigator.clipboard.writeText(plain);
      setCopiedOutlineIndex(index);
      onShowNotice('Bosquejo copiado', 'Ya puedes pegarlo donde lo necesites.');
      window.setTimeout(() => {
        setCopiedOutlineIndex((prev) => (prev === index ? null : prev));
      }, 3000);
    } catch {
      onShowNotice(
        'No se pudo copiar automáticamente',
        'Puedes seleccionar y copiar el texto del bosquejo.'
      );
    }
  }

  function handleStartListen(result: VerifiedReflection, idx: number) {
    const kind: AudioContentKind =
      result.source === 'fallback' ? 'fallback_reflection' : 'personalized_reflection';
    if (!audio.canPlay(kind, result.fallbackId)) return;

    const segments = buildReflectionSpeechSegments(result);
    if (segments.length === 0) return;
    setActiveAudioTurnIdx(idx);
    audio.play({
      kind,
      segments,
      fallbackId: result.fallbackId,
    });
  }

  function handleShareWhatsApp(result: VerifiedReflection) {
    const firstVerse = result.verifiedVerses[0];
    const isUnlistedFallback = Boolean(
      result.fallbackId?.startsWith(UNLISTED_VERSE_FALLBACK_PREFIX)
    );
    const publicReflectionExcerpt = isUnlistedFallback
      ? undefined
      : result.reflection
          .split(/\n+/)
          .map((p) => p.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' ')
          .slice(0, 420);

    onOpenWhatsAppShare({
      reference: firstVerse?.reference ?? '',
      verseText: firstVerse?.text ?? '',
      whatsappSummary: isUnlistedFallback ? '' : result.whatsappSummary,
      shortReflection: publicReflectionExcerpt,
      tone: result.tone,
      intent: result.intent,
      fallbackId: result.fallbackId,
    });
  }

  function handleSaveTurn(result: VerifiedReflection, idx: number) {
    onSaveReflectionCard(result);
    setSavedTurnIndexes((prev) => {
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  }

  function handleSubmitFollowUp() {
    const clean = followUpText.trim();
    if (!clean || clean.length > MAX_MESSAGE_LENGTH || loading) return;
    audio.stop();
    setFollowUpText('');
    onAskFollowUp(clean);
  }

  const waitingMessage =
    waitingPhase === 0 ? 'Leyendo lo que compartes…' : 'Buscando una palabra para ti…';

  return (
    <section className="reflection-view" aria-label="Palabra de acompañamiento">
      {/* Encabezado limpio en dos niveles (sin choques en móvil) */}
      <div className="subpage-header-stacked">
        <button
          type="button"
          className="back-btn"
          onClick={() => {
            audio.stop();
            onBack();
          }}
        >
          <ChevronLeftIcon size={18} />
          <span>{backLabel}</span>
        </button>
        <h1 className="page-title">Una palabra para ti</h1>
      </div>

      {dailyLimitInfo && (
        <article className="calm-limit-block" role="status" aria-live="polite">
          <h2 className="calm-limit-title">
            Has completado tus {dailyLimitInfo.limit} consultas de hoy
          </h2>
          <p className="reflection-paragraph">
            Gracias por pasar este rato aquí. Para cuidar que este espacio siga siendo gratuito y
            accesible para todos, ofrecemos hasta {dailyLimitInfo.limit} consultas nuevas cada día;
            mañana tendrás tu límite renovado con gusto.
          </p>
          <p className="reflection-paragraph">
            Mientras tanto,{' '}
            <strong>
              leer la Biblia completa, buscar palabras y revisar tus Guardados sigue siendo
              totalmente ilimitado
            </strong>
            .
          </p>
          <div className="prompt-actions">
            <button type="button" className="btn-primary" onClick={onNavigateBible}>
              Leer la Biblia
            </button>
            <button type="button" className="btn-secondary" onClick={onNavigateSaved}>
              Ver Guardados
            </button>
          </div>
        </article>
      )}

      {turns.map((turn, idx) => {
        const { result } = turn;
        const isOffTopic = result.intent === 'fuera_de_tema';
        const isNoMatch = result.fallbackId === NO_MATCH_FALLBACK_ID;
        const isUnlistedVerse = Boolean(
          result.fallbackId?.startsWith(UNLISTED_VERSE_FALLBACK_PREFIX)
        );
        const firstVerse = result.verifiedVerses[0];
        const isCrisis = result.intent === 'crisis';
        const hasOutline =
          result.intent === 'mensaje' &&
          Boolean(
            result.outline.title ||
              result.outline.hook ||
              result.outline.points.length > 0 ||
              result.outline.closing
          );
        const isSaved = savedTurnIndexes.has(idx);
        const audioKind: AudioContentKind =
          result.source === 'fallback' ? 'fallback_reflection' : 'personalized_reflection';
        const canListenThisTurn = audio.canPlay(audioKind, result.fallbackId);
        const isAudioHere = activeAudioTurnIdx === idx && audio.state !== 'idle';
        // Sin duplicar controles: cuando la cápsula activa está visible, la fila muestra solo Guardar + WhatsApp
        const showListenInActionRow = canListenThisTurn && !isAudioHere;

        const paragraphs = result.reflection
          .split(/\n+/)
          .map((p) => p.trim())
          .filter(Boolean);

        return (
          <article
            key={`${idx}-${result.source}`}
            id={`reflection-turn-${idx}`}
            className="editorial-turn stagger-1"
          >
            {idx > 0 && (
              <div className="followup-question-echo">
                <span className="editorial-meta-label">Tu pregunta</span>
                <p style={{ margin: 0 }}>{turn.userMessage}</p>
              </div>
            )}

            {isCrisis && (
              <div
                className="crisis-support-card"
                role="region"
                aria-label="Apoyo cercano en momento difícil"
              >
                <h2 className="crisis-support-title">Tu vida tiene valor y no estás solo</h2>
                <p className="crisis-support-text">
                  Si este dolor se siente demasiado grande ahora mismo, da un paso hacia alguien
                  real a tu lado: llama o escribe a un familiar, a una amistad de confianza, a un
                  guía espiritual o a un profesional de salud mental.
                </p>
                <p className="crisis-support-text">
                  También puedes comunicarte de inmediato con los{' '}
                  <strong>
                    servicios de emergencia o líneas gratuitas de apoyo emocional de tu país
                  </strong>
                  . Hay personas preparadas para escucharte con respeto y sin juzgarte.
                </p>
              </div>
            )}

            {result.greeting && <p className="reflection-greeting">{result.greeting}</p>}

            {/* Bloque de versículo en Lora con barra vertical dorada en degradado y cero margin-left */}
            {!isOffTopic && result.verifiedVerses.length > 0 && (
              <div className="verified-verses-stack" aria-label="Pasajes bíblicos verificados">
                {result.verifiedVerses.map((v) => (
                  <figure
                    key={`${v.bookId}-${v.chapter}-${v.verseLabel}`}
                    className="editorial-scripture"
                  >
                    <span className="scripture-deco-quote" aria-hidden="true">
                      “
                    </span>
                    <blockquote className="editorial-scripture-quote">
                      {cleanIsolatedVerseText(v.text)}
                    </blockquote>
                    <figcaption className="editorial-scripture-caption">
                      <button
                        type="button"
                        className="editorial-ref-link"
                        onClick={() => {
                          audio.stop();
                          onOpenBibleLocation({
                            bookId: v.bookId,
                            chapter: v.chapter,
                            highlightVerse: v.firstVerseKey,
                          });
                        }}
                      >
                        {v.reference} · ONBV
                      </button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}

            {paragraphs.length > 0 && (
              <div className="reflection-body">
                {paragraphs.map((para, pIdx) => (
                  <p key={pIdx} className="reflection-paragraph">
                    {para}
                  </p>
                ))}
              </div>
            )}

            {hasOutline && (
              <div className="editorial-outline" aria-label="Bosquejo sugerido">
                <div className="outline-header">
                  <div>
                    <span className="editorial-section-kicker">Bosquejo sugerido</span>
                    {result.outline.title && (
                      <h2 className="outline-title">{result.outline.title}</h2>
                    )}
                  </div>
                  <button
                    type="button"
                    className="discrete-action-link"
                    onClick={() => handleCopyOutline(result.outline, idx)}
                  >
                    <CopyIcon size={15} />
                    <span>
                      {copiedOutlineIndex === idx ? 'Bosquejo copiado' : 'Copiar bosquejo'}
                    </span>
                  </button>
                </div>

                {result.outline.hook && (
                  <div className="outline-block">
                    <span className="editorial-meta-label">Gancho inicial</span>
                    <p className="reflection-paragraph" style={{ margin: 0 }}>
                      {result.outline.hook}
                    </p>
                  </div>
                )}

                {result.outline.points.length > 0 && (
                  <ol className="outline-points">
                    {result.outline.points.map((pt, ptIdx) => (
                      <li key={ptIdx} className="outline-point-item">
                        {pt.heading && (
                          <strong className="outline-point-heading">{pt.heading}</strong>
                        )}
                        <p className="reflection-paragraph" style={{ margin: 0 }}>
                          {pt.detail}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}

                {result.outline.closing && (
                  <div className="outline-block">
                    <span className="editorial-meta-label">Cierre</span>
                    <p className="reflection-paragraph" style={{ margin: 0 }}>
                      {result.outline.closing}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Divisor minimalista con rombo dorado antes de "Para hoy" */}
            {!isOffTopic && result.practicalStep && (
              <div className="editorial-subsection">
                <div className="editorial-ornament editorial-ornament-left" aria-hidden="true">
                  <span className="editorial-ornament-diamond" />
                  <span className="editorial-ornament-line" />
                </div>
                <h2 className="editorial-subheading">Para hoy</h2>
                <p className="reflection-paragraph">{result.practicalStep}</p>
              </div>
            )}

            {/* Divisor minimalista con rombo dorado antes de "Oración" */}
            {!isOffTopic && result.optionalPrayer && (
              <div className="editorial-subsection">
                <div className="editorial-ornament editorial-ornament-left" aria-hidden="true">
                  <span className="editorial-ornament-diamond" />
                  <span className="editorial-ornament-line" />
                </div>
                <h2 className="editorial-subheading">Oración</h2>
                <p className="prayer-text">{result.optionalPrayer}</p>
              </div>
            )}

            {/* Cápsula única refinada de reproductor (sin duplicar botones en la fila inferior) */}
            {isAudioHere && (
              <div
                className="audio-capsule"
                role="region"
                aria-label="Reproductor de voz"
              >
                <div className="audio-capsule-main">
                  <button
                    type="button"
                    className="audio-play-circle"
                    data-paused={audio.state !== 'playing' ? 'true' : 'false'}
                    onClick={() => {
                      if (audio.state === 'playing') audio.pause();
                      else if (audio.state === 'paused') audio.resume();
                    }}
                    disabled={audio.state === 'loading'}
                    aria-label={audio.state === 'playing' ? 'Pausar lectura' : 'Reanudar lectura'}
                  >
                    {audio.state === 'playing' ? <PauseIcon size={17} /> : <PlayIcon size={17} />}
                  </button>

                  <div className="audio-capsule-meta">
                    <div className="audio-capsule-status">
                      <span
                        className="eq-bars"
                        data-playing={audio.state === 'playing' ? 'true' : 'false'}
                        aria-hidden="true"
                      >
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </span>
                      <span>
                        {audio.state === 'loading'
                          ? 'Preparando voz…'
                          : audio.state === 'playing'
                            ? 'Escuchando…'
                            : 'En pausa'}
                      </span>
                    </div>

                    {audio.activeDriver === 'web_speech' && (
                      <span className="audio-source-hint">
                        Voz local del dispositivo
                        {showDebugInfo && audio.lastDebugError ? ` · ${audio.lastDebugError}` : ''}
                      </span>
                    )}

                    {audio.progress.ratio > 0 && (
                      <div className="audio-progress-track" aria-hidden="true">
                        <div
                          className="audio-progress-fill"
                          style={{ width: `${Math.round(audio.progress.ratio * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="audio-stop-btn"
                    onClick={() => audio.stop()}
                    aria-label="Detener lectura"
                  >
                    <StopIcon size={14} />
                    <span>Detener</span>
                  </button>
                </div>

                {audio.activeDriver === 'web_speech' && audio.availableVoices.length >= 2 && (
                  <div className="audio-voice-row">
                    <label htmlFor={`voice-select-${idx}`} className="audio-voice-label">
                      Voz
                    </label>
                    <select
                      id={`voice-select-${idx}`}
                      className="audio-voice-select"
                      value={audio.selectedVoiceURI ?? ''}
                      onChange={(e) => audio.setPreferredVoice(e.target.value || null)}
                    >
                      {audio.availableVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Enlace limpio "Volver al capítulo" para versículos sin nota curada en modo local */}
            {isUnlistedVerse && firstVerse && (
              <div className="no-match-cta-row">
                <button
                  type="button"
                  className="no-match-bible-btn"
                  onClick={() => {
                    audio.stop();
                    onOpenBibleLocation({
                      bookId: firstVerse.bookId,
                      chapter: firstVerse.chapter,
                      highlightVerse: firstVerse.firstVerseKey,
                    });
                  }}
                >
                  <BibleDockIcon size={18} />
                  <span>Volver al capítulo</span>
                </button>
              </div>
            )}

            {/* Enlace directo a los Salmos cuando no hubo coincidencia local clara */}
            {isNoMatch && (
              <div className="no-match-cta-row">
                <button
                  type="button"
                  className="no-match-bible-btn"
                  onClick={() => {
                    audio.stop();
                    onOpenBibleLocation({ bookId: 'PSA', chapter: 23 });
                  }}
                >
                  <BibleDockIcon size={18} />
                  <span>Abrir los Salmos</span>
                </button>
              </div>
            )}

            {/* Bandeja unificada translúcida de acciones (sin duplicar audio si la cápsula está activa) */}
            {!isOffTopic && !isNoMatch && (
              <div
                className="action-tray"
                role="group"
                aria-label="Acciones para esta palabra"
                data-cols={showListenInActionRow ? '3' : '2'}
              >
                {showListenInActionRow && (
                  <button
                    type="button"
                    className="action-tray-cell"
                    onClick={() => handleStartListen(result, idx)}
                  >
                    <span className="action-tray-icon action-tray-icon-accent">
                      <VolumeIcon size={18} strokeWidth={1.5} />
                    </span>
                    <span className="action-tray-label">Escuchar</span>
                  </button>
                )}

                <button
                  type="button"
                  className="action-tray-cell"
                  data-active={isSaved ? 'true' : 'false'}
                  onClick={() => handleSaveTurn(result, idx)}
                  disabled={isSaved}
                >
                  <span className="action-tray-icon action-tray-icon-accent">
                    <BookmarkIcon size={18} strokeWidth={1.5} filled={isSaved} />
                  </span>
                  <span className="action-tray-label">{isSaved ? 'Guardado' : 'Guardar'}</span>
                </button>

                <button
                  type="button"
                  className="action-tray-cell"
                  onClick={() => handleShareWhatsApp(result)}
                >
                  <span className="action-tray-icon action-tray-icon-sage">
                    <WhatsAppIcon size={18} strokeWidth={1.5} />
                  </span>
                  <span className="action-tray-label">WhatsApp</span>
                </button>
              </div>
            )}

            {showDebugInfo && (
              <p className="source-verification-note">
                Origen: <code>{result.source}</code>
                {result.fallbackId ? ` (${result.fallbackId})` : ''}
                {result.fromLocalCache ? ' · caché local' : ''}
                {result.debugError ? ` · Detalle: ${result.debugError}` : ''}
              </p>
            )}
          </article>
        );
      })}

      {loading && (
        <div className="calm-waiting-block" role="status" aria-live="polite">
          <span className="waiting-dot" aria-hidden="true" />
          <span>{waitingMessage}</span>
        </div>
      )}

      {/* Repregunta en el mismo estilo de composer redondeado cálido */}
      {canFollowUp && (
        <div className="followup-section">
          <label htmlFor="followup-input" className="followup-label">
            ¿Quieres preguntar algo más sobre esto?
          </label>
          <div className="calm-composer">
            <textarea
              id="followup-input"
              className="composer-textarea composer-textarea-compact"
              value={followUpText}
              onChange={(e) => setFollowUpText(e.target.value)}
              maxLength={MAX_MESSAGE_LENGTH}
              rows={3}
              placeholder="Escribe una pregunta breve…"
            />
            <div className="composer-toolbar">
              <span className="helper-text">
                {followUpText.length >= 720
                  ? `${followUpText.length} / ${MAX_MESSAGE_LENGTH} caracteres`
                  : `Te quedan ${remainingFollowUps} ${remainingFollowUps === 1 ? 'repregunta' : 'repreguntas'}`}
              </span>
              <button
                type="button"
                className="composer-submit-btn"
                onClick={handleSubmitFollowUp}
                disabled={!followUpText.trim() || loading}
              >
                Preguntar
              </button>
            </div>
          </div>
        </div>
      )}

      {!loading &&
        latestTurn &&
        remainingFollowUps === 0 &&
        latestTurn.result.intent !== 'fuera_de_tema' && (
          <p className="helper-text" style={{ textAlign: 'center' }}>
            Has llegado al límite de 3 repreguntas en esta conversación. Puedes volver al inicio para
            empezar una nueva consulta o seguir leyendo la Biblia.
          </p>
        )}
    </section>
  );
}
