import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG, type ThemeId } from '../config/app.config';
import {
  buildStatusCaptionText,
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

/**
 * Formatea visualmente la vista previa de la burbuja de WhatsApp
 * convirtiendo *negritas* de WhatsApp en <strong> sin alterar el texto real.
 */
function renderWhatsAppBubblePreview(text: string) {
  return text.split('\n').map((line, lineIdx, arr) => {
    const parts = line.split(/(\*[^*]+\*)/g);
    return (
      <span key={lineIdx}>
        {parts.map((part, pIdx) =>
          part.startsWith('*') && part.endsWith('*') && part.length > 2 ? (
            <strong key={pIdx}>{part.slice(1, -1)}</strong>
          ) : (
            <span key={pIdx}>{part}</span>
          )
        )}
        {lineIdx < arr.length - 1 ? '\n' : ''}
      </span>
    );
  });
}

export function WhatsAppShareModal({
  payload,
  theme,
  inAppBrowser,
  onClose,
  onShowNotice,
}: WhatsAppShareModalProps) {
  const [mode, setMode] = useState<ShareMode>('story');
  const [storyCard, setStoryCard] = useState<GeneratedCardResult | null>(null);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [copiedChat, setCopiedChat] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const storyUrlRef = useRef<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const chatText = useMemo(
    () => (payload ? buildWhatsAppChatText(payload) : ''),
    [payload]
  );

  const statusCaption = useMemo(
    () => (payload ? buildStatusCaptionText(payload) : ''),
    [payload]
  );

  const deepLink = useMemo(
    () => (payload ? buildWhatsAppDeepLink(payload) : ''),
    [payload]
  );

  // Cerrar con Escape y mover foco inicial al botón cerrar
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

  // Generar tarjeta editorial 9:16 al abrir el modal o cambiar payload
  useEffect(() => {
    if (!payload) return;
    let active = true;
    setMode('story');
    setCopiedChat(false);
    setCopiedCaption(false);
    setGeneratingStory(true);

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

  useEffect(() => {
    return () => {
      if (storyUrlRef.current) URL.revokeObjectURL(storyUrlRef.current);
    };
  }, []);

  if (!payload) return null;

  async function copyPlainTextSafe(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Respaldo con textarea temporal
    }
    try {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.top = '-9999px';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.focus();
      temp.select();
      temp.setSelectionRange(0, text.length);
      const ok = Boolean(document.execCommand && document.execCommand('copy'));
      document.body.removeChild(temp);
      return ok;
    } catch {
      return false;
    }
  }

  function triggerDownload(card: GeneratedCardResult) {
    const a = document.createElement('a');
    a.href = card.previewUrl;
    a.download = card.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async function handleShareStatus(card: GeneratedCardResult) {
    if (canShareFileNatively(card.file)) {
      try {
        await navigator.share({
          files: [card.file],
          title: payload?.reference || APP_CONFIG.appName,
          ...(statusCaption ? { text: statusCaption } : {}),
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    if (inAppBrowser) {
      onShowNotice(
        'Cómo guardar esta imagen',
        'Mantén pulsada la imagen para guardarla o ábrelo en Chrome / Safari.'
      );
      return;
    }
    triggerDownload(card);
    onShowNotice('Imagen guardada', 'Lista para subirla a tu Estado de WhatsApp.');
  }

  function handleSavePng(card: GeneratedCardResult) {
    if (inAppBrowser) {
      onShowNotice(
        'Cómo guardar esta imagen',
        'Mantén pulsada la imagen para guardarla en tu teléfono.'
      );
      return;
    }
    triggerDownload(card);
    onShowNotice('PNG guardado', 'La imagen ya está en tu dispositivo.');
  }

  async function handleCopyChatText() {
    const ok = await copyPlainTextSafe(chatText);
    if (ok) {
      setCopiedChat(true);
      onShowNotice('Texto copiado', 'Listo para pegar en cualquier chat o grupo.');
      window.setTimeout(() => setCopiedChat(false), 2600);
    } else {
      onShowNotice('No se pudo copiar', 'Puedes usar «Enviar por WhatsApp».');
    }
  }

  async function handleCopyStatusCaption() {
    const ok = await copyPlainTextSafe(statusCaption);
    if (ok) {
      setCopiedCaption(true);
      onShowNotice('Texto copiado', 'Listo para pegar como pie de tu estado.');
      window.setTimeout(() => setCopiedCaption(false), 2600);
    } else {
      onShowNotice('No se pudo copiar', 'Intenta de nuevo en un momento.');
    }
  }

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
      <div className="modal-sheet wa-modal-sheet">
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

        {/* Control segmentado compacto en una sola línea */}
        <div className="wa-segmented-tabs" role="tablist" aria-label="Formato para compartir">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'story'}
            className="wa-segmented-btn"
            data-active={mode === 'story' ? 'true' : 'false'}
            onClick={() => setMode('story')}
          >
            Estado
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            className="wa-segmented-btn"
            data-active={mode === 'chat' ? 'true' : 'false'}
            onClick={() => setMode('chat')}
          >
            Chat
          </button>
        </div>

        {/* Pestaña Estado: tarjeta 9:16 flotante sin doble caja + acciones limpias en 1 línea */}
        {mode === 'story' && (
          <div className="modal-body wa-modal-body" role="tabpanel">
            <div className="wa-story-stage">
              {generatingStory && <span className="helper-text">Preparando tarjeta…</span>}
              {!generatingStory && storyCard && (
                <img
                  src={storyCard.previewUrl}
                  alt={`Tarjeta 9:16 con ${payload.reference || APP_CONFIG.appName}`}
                  className="wa-story-preview-img"
                />
              )}
            </div>

            {storyCard && (
              <div className="wa-actions-stack">
                {inAppBrowser && !canShareFileNatively(storyCard.file) ? (
                  <p className="fallback-gentle-banner" role="status">
                    Mantén pulsada la imagen para guardarla, o ábrelo en Chrome / Safari.
                  </p>
                ) : (
                  <button
                    type="button"
                    className="btn-primary wa-action-full"
                    onClick={() => handleShareStatus(storyCard)}
                  >
                    <ShareIcon size={17} />
                    <span>Compartir en Estado</span>
                  </button>
                )}

                <div className="wa-actions-pair">
                  <button
                    type="button"
                    className="btn-secondary wa-action-half"
                    onClick={handleCopyStatusCaption}
                  >
                    <CopyIcon size={15} />
                    <span>{copiedCaption ? 'Copiado' : 'Copiar texto'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn-secondary wa-action-half"
                    onClick={() => handleSavePng(storyCard)}
                  >
                    <DownloadIcon size={15} />
                    <span>Guardar PNG</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Pestaña Chat: burbuja fiel de WhatsApp + acciones en 1 línea */}
        {mode === 'chat' && (
          <div className="modal-body wa-modal-body" role="tabpanel">
            <div className="wa-chat-bubble-wrap">
              <pre className="wa-chat-bubble">{renderWhatsAppBubblePreview(chatText)}</pre>
            </div>

            <div className="wa-actions-pair wa-actions-chat">
              <a
                href={deepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary modal-link-btn wa-action-half"
              >
                <ShareIcon size={16} />
                <span>Enviar por WhatsApp</span>
              </a>

              <button
                type="button"
                className="btn-secondary wa-action-half"
                onClick={handleCopyChatText}
              >
                <CopyIcon size={15} />
                <span>{copiedChat ? 'Copiado' : 'Copiar texto'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
