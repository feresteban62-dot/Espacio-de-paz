import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG, type ThemeId } from '../config/app.config';
import {
  buildWhatsAppChatText,
  buildWhatsAppDeepLink,
  canShareFileNatively,
  generateShareCardImage,
  type GeneratedCardResult,
  type PublicSharePayload,
} from '../services/whatsappShare';
import type { InAppBrowserKind } from '../utils/platform';
import { CloseIcon, CopyIcon, DownloadIcon, ShareIcon } from './Icons';

interface WhatsAppShareModalProps {
  payload: PublicSharePayload | null;
  theme: ThemeId;
  inAppBrowser: InAppBrowserKind;
  onClose: () => void;
  onShowNotice: (title: string, message: string) => void;
}

type ShareMode = 'story' | 'chat';

export function WhatsAppShareModal({
  payload,
  theme,
  inAppBrowser,
  onClose,
  onShowNotice,
}: WhatsAppShareModalProps) {
  const [mode, setMode] = useState<ShareMode>('story');
  const [storyCard, setStoryCard] = useState<GeneratedCardResult | null>(null);
  const [squareCard, setSquareCard] = useState<GeneratedCardResult | null>(null);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [generatingSquare, setGeneratingSquare] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const storyUrlRef = useRef<string | null>(null);
  const squareUrlRef = useRef<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const chatText = useMemo(
    () => (payload ? buildWhatsAppChatText(payload) : ''),
    [payload]
  );

  const deepLink = useMemo(
    () => (payload ? buildWhatsAppDeepLink(payload) : ''),
    [payload]
  );

  // Cerrar con tecla Escape y mover foco inicial al botón cerrar
  useEffect(() => {
    if (!payload) return;
    const rafId = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [payload, onClose]);

  // Generar tarjeta 9:16 al abrir el modal o cambiar de tema/payload
  useEffect(() => {
    if (!payload) return;
    let active = true;
    setMode('story');
    setCopiedText(false);
    setGeneratingStory(true);

    // Limpiar tarjeta cuadrada previa al abrir un nuevo contenido
    if (squareUrlRef.current) {
      URL.revokeObjectURL(squareUrlRef.current);
      squareUrlRef.current = null;
    }
    setSquareCard(null);

    generateShareCardImage(payload, 'story', theme)
      .then((res) => {
        if (!active) {
          URL.revokeObjectURL(res.previewUrl);
          return;
        }
        if (storyUrlRef.current) URL.revokeObjectURL(storyUrlRef.current);
        storyUrlRef.current = res.previewUrl;
        setStoryCard(res);
      })
      .catch(() => {
        if (active) setStoryCard(null);
      })
      .finally(() => {
        if (active) setGeneratingStory(false);
      });

    return () => {
      active = false;
    };
  }, [payload, theme]);

  // Liberar URLs de memoria al desmontar
  useEffect(() => {
    return () => {
      if (storyUrlRef.current) URL.revokeObjectURL(storyUrlRef.current);
      if (squareUrlRef.current) URL.revokeObjectURL(squareUrlRef.current);
    };
  }, []);

  if (!payload) return null;

  async function handleGenerateSquareCard() {
    if (!payload) return;
    setGeneratingSquare(true);
    try {
      const res = await generateShareCardImage(payload, 'square', theme);
      if (squareUrlRef.current) URL.revokeObjectURL(squareUrlRef.current);
      squareUrlRef.current = res.previewUrl;
      setSquareCard(res);
    } catch {
      onShowNotice('No se pudo crear la imagen', 'Puedes compartir el texto listo para WhatsApp.');
    } finally {
      setGeneratingSquare(false);
    }
  }

  async function handleShareImage(card: GeneratedCardResult) {
    if (canShareFileNatively(card.file)) {
      try {
        await navigator.share({
          files: [card.file],
          title: payload?.reference || APP_CONFIG.appName,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    // En WebViews internos (TikTok/Instagram/Facebook), a.download suele bloquearse en silencio:
    // evitamos un mensaje falso de descarga exitosa y orientamos con claridad.
    if (inAppBrowser) {
      onShowNotice(
        'Cómo guardar esta imagen',
        'Mantén pulsada la imagen para guardarla en tu teléfono, o toca los tres puntos (⋮) → Abrir en Chrome / Safari.'
      );
      return;
    }
    triggerDownload(card);
    onShowNotice(
      'Imagen descargada',
      'Ya está guardada en tu dispositivo para subirla a tu Estado o enviarla por WhatsApp.'
    );
  }

  function triggerDownload(card: GeneratedCardResult) {
    const a = document.createElement('a');
    a.href = card.previewUrl;
    a.download = card.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async function handleCopyText() {
    try {
      await navigator.clipboard.writeText(chatText);
      setCopiedText(true);
      onShowNotice('Texto copiado', 'Listo para pegar en cualquier chat o grupo.');
      window.setTimeout(() => setCopiedText(false), 3000);
    } catch {
      onShowNotice('No se pudo copiar automáticamente', 'Puedes abrir WhatsApp directo con el botón.');
    }
  }

  const storySupportsNativeShare = storyCard ? canShareFileNatively(storyCard.file) : false;
  const squareSupportsNativeShare = squareCard ? canShareFileNatively(squareCard.file) : false;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="wa-modal-title" className="modal-title">
            Compartir en WhatsApp
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Cerrar ventana de compartir"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {/* Selector limpio de 2 opciones únicas */}
        <div className="modal-tabs" role="tablist" aria-label="Formato para compartir">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'story'}
            className="modal-tab-btn"
            data-active={mode === 'story' ? 'true' : 'false'}
            onClick={() => setMode('story')}
          >
            Para mi Estado
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            className="modal-tab-btn"
            data-active={mode === 'chat' ? 'true' : 'false'}
            onClick={() => setMode('chat')}
          >
            Para un grupo o chat
          </button>
        </div>

        {/* Opción 1: Imagen vertical 9:16 para Estado */}
        {mode === 'story' && (
          <div className="modal-body" role="tabpanel">
            <p className="helper-text" style={{ padding: 0 }}>
              Tarjeta vertical (9:16) creada en tu dispositivo con el pasaje verificado. Nunca incluye tus mensajes privados.
            </p>

            <div className="card-preview-frame card-preview-story">
              {generatingStory && <span className="helper-text">Preparando tarjeta 9:16…</span>}
              {!generatingStory && storyCard && (
                <img
                  src={storyCard.previewUrl}
                  alt={`Tarjeta vertical con ${payload.reference || APP_CONFIG.appName}`}
                  className="card-preview-img"
                />
              )}
            </div>

            {storyCard && (
              <div className="modal-actions-stack">
                {inAppBrowser && !storySupportsNativeShare ? (
                  <p className="fallback-gentle-banner" role="status">
                    Mantén pulsada la imagen para guardarla en tu teléfono, o toca los tres puntos (⋮) → Abrir en Chrome / Safari.
                  </p>
                ) : storySupportsNativeShare ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => handleShareImage(storyCard)}
                  >
                    <ShareIcon size={18} />
                    <span>Compartir imagen</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => handleShareImage(storyCard)}
                  >
                    <DownloadIcon size={18} />
                    <span>Descargar imagen (9:16)</span>
                  </button>
                )}

                <div className="modal-actions-row">
                  {storySupportsNativeShare && !inAppBrowser && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        triggerDownload(storyCard);
                        onShowNotice('Imagen descargada', 'Guardada en tu dispositivo.');
                      }}
                    >
                      <DownloadIcon size={17} />
                      <span>Descargar PNG</span>
                    </button>
                  )}

                  <a
                    href={deepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary modal-link-btn"
                  >
                    <ShareIcon size={17} />
                    <span>Abrir WhatsApp</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Opción 2: Texto bien formateado + tarjeta cuadrada 1:1 opcional */}
        {mode === 'chat' && (
          <div className="modal-body" role="tabpanel">
            <p className="helper-text" style={{ padding: 0 }}>
              Texto listo para enviar a un chat o grupo (solo cita verificada, frase general y enlace).
            </p>

            <pre className="chat-preview-box">{chatText}</pre>

            <div className="modal-actions-row">
              <a
                href={deepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary modal-link-btn"
              >
                <ShareIcon size={18} />
                <span>Abrir en WhatsApp</span>
              </a>

              <button type="button" className="btn-secondary" onClick={handleCopyText}>
                <CopyIcon size={17} />
                <span>{copiedText ? 'Copiado' : 'Copiar texto'}</span>
              </button>
            </div>

            <div className="square-card-section">
              {!squareCard && (
                <button
                  type="button"
                  className="discrete-action-link"
                  onClick={handleGenerateSquareCard}
                  disabled={generatingSquare}
                >
                  {generatingSquare
                    ? 'Generando tarjeta cuadrada (1:1)…'
                    : 'También puedes generar tarjeta cuadrada (1:1) como imagen'}
                </button>
              )}

              {squareCard && (
                <div className="square-card-ready">
                  <div className="card-preview-frame card-preview-square">
                    <img
                      src={squareCard.previewUrl}
                      alt={`Tarjeta cuadrada con ${payload.reference || APP_CONFIG.appName}`}
                      className="card-preview-img"
                    />
                  </div>
                  {inAppBrowser && !squareSupportsNativeShare ? (
                    <p className="fallback-gentle-banner" role="status">
                      Mantén pulsada la imagen para guardarla en tu teléfono, o toca los tres puntos (⋮) → Abrir en Chrome / Safari.
                    </p>
                  ) : (
                    <div className="modal-actions-row">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => handleShareImage(squareCard)}
                      >
                        {squareSupportsNativeShare ? <ShareIcon size={17} /> : <DownloadIcon size={17} />}
                        <span>
                          {squareSupportsNativeShare ? 'Compartir imagen 1:1' : 'Descargar imagen 1:1'}
                        </span>
                      </button>
                      {squareSupportsNativeShare && !inAppBrowser && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            triggerDownload(squareCard);
                            onShowNotice('Imagen descargada', 'Guardada en tu dispositivo.');
                          }}
                        >
                          <DownloadIcon size={17} />
                          <span>Descargar</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
