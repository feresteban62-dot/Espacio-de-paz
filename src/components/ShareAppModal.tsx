import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/app.config';
import {
  buildAppWhatsAppUrl,
  buildShareAppMessage,
  buildShareAppUrl,
  formatDisplayUrl,
  generatePrintableQrPoster,
  isLocalhostUrl,
  SHARE_APP_POSTER_TAGLINE,
  SHARE_APP_SUBTITLE,
  SHARE_APP_TITLE,
} from '../services/appShare';
import { generateQrMatrix } from '../utils/qrCode';
import { CloseIcon, CopyIcon, DownloadIcon, PrintIcon, ShareIcon, WhatsAppIcon } from './Icons';

interface ShareAppModalProps {
  open: boolean;
  onClose: () => void;
  onShowNotice: (title: string, message: string) => void;
}

type CopyState = 'idle' | 'copied' | 'manual';

export function ShareAppModal({ open, onClose, onShowNotice }: ShareAppModalProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [savingPoster, setSavingPoster] = useState(false);

  const urlTextRef = useRef<HTMLSpanElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const publicUrl = useMemo(() => (open ? buildShareAppUrl() : ''), [open]);
  const displayUrl = useMemo(() => formatDisplayUrl(publicUrl), [publicUrl]);
  const shareText = useMemo(() => buildShareAppMessage(publicUrl), [publicUrl]);
  const whatsappUrl = useMemo(() => buildAppWhatsAppUrl(publicUrl), [publicUrl]);
  const qrMatrix = useMemo(() => {
    if (!publicUrl) return null;
    try {
      return generateQrMatrix(publicUrl);
    } catch {
      return null;
    }
  }, [publicUrl]);

  const supportsNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const showDevLocalhostNote = Boolean(import.meta.env.DEV && publicUrl && isLocalhostUrl(publicUrl));

  useEffect(() => {
    if (!open) return;
    setCopyState('idle');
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
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [open, onClose]);

  if (!open || !publicUrl) return null;

  function selectUrlElement() {
    const el = urlTextRef.current;
    if (!el || typeof window === 'undefined' || !window.getSelection) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {
      // Selección opcional
    }
  }

  function showCopiedFeedback() {
    setCopyState('copied');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
    }, 2500);
  }

  async function handleCopyLink() {
    let copiedOk = false;

    // 1. Intentar Clipboard API moderna
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(publicUrl);
        copiedOk = true;
      }
    } catch {
      copiedOk = false;
    }

    // 2. Respaldo con textarea temporal + execCommand('copy')
    if (!copiedOk) {
      try {
        const temp = document.createElement('textarea');
        temp.value = publicUrl;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.top = '-9999px';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.focus();
        temp.select();
        temp.setSelectionRange(0, publicUrl.length);
        copiedOk = Boolean(document.execCommand && document.execCommand('copy'));
        document.body.removeChild(temp);
      } catch {
        copiedOk = false;
      }
    }

    if (copiedOk) {
      showCopiedFeedback();
    } else {
      // Nunca mentir diciendo "Enlace copiado" si el navegador bloqueó el portapapeles
      setCopyState('manual');
      selectUrlElement();
    }
  }

  async function handleNativeShare() {
    if (!supportsNativeShare) return;
    try {
      await navigator.share({
        title: APP_CONFIG.appName,
        text: shareText,
        url: publicUrl,
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      await handleCopyLink();
    }
  }

  async function handleSavePoster() {
    if (savingPoster) return;
    setSavingPoster(true);
    try {
      const poster = await generatePrintableQrPoster(publicUrl);
      const link = document.createElement('a');
      link.href = poster.previewUrl;
      link.download = poster.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(poster.previewUrl), 4000);
      onShowNotice('Cartel listo', 'El cartel con código QR se guardó en tu dispositivo.');
    } catch {
      onShowNotice(
        'No se pudo guardar la imagen',
        'Puedes usar «Imprimir» para imprimir o guardar el cartel.'
      );
    } finally {
      setSavingPoster(false);
    }
  }

  function handlePrintPoster() {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  }

  const quietZone = 4;
  const viewBoxSize = qrMatrix ? qrMatrix.size + quietZone * 2 : 0;

  return (
    <div
      className="modal-backdrop share-app-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-app-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet share-app-sheet">
        {/* Cabecera fija siempre visible (jamás recortada) */}
        <div className="share-app-header no-print">
          <h2 id="share-app-modal-title" className="modal-title">
            Compartir este espacio
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Cerrar ventana"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {/* Cuerpo en 2 columnas en PC (<=580px sin scroll) y 1 columna en móvil */}
        <div className="share-app-body">
          <div className="share-app-grid">
            {/* Columna izquierda: enlace rápido */}
            <div className="share-col-link no-print">
              <p className="share-col-subtitle">
                Envía este rincón a un familiar o amigo en un toque, sin anuncios ni registros.
              </p>

              <div className="share-link-preview" aria-label="Vista previa del enlace">
                <span className="share-link-preview-title">{APP_CONFIG.appName}</span>
                <span className="share-link-preview-desc">{SHARE_APP_POSTER_TAGLINE}</span>
                <span className="share-link-preview-url">{displayUrl}</span>
              </div>

              <a
                className="share-wa-primary-btn"
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon size={18} strokeWidth={1.6} />
                <span>Enviar por WhatsApp</span>
              </a>

              <div
                className="share-app-secondary-row"
                data-cols={supportsNativeShare ? '2' : '1'}
              >
                {supportsNativeShare && (
                  <button
                    type="button"
                    className="share-compact-btn"
                    onClick={handleNativeShare}
                  >
                    <ShareIcon size={16} />
                    <span>Otra app</span>
                  </button>
                )}

                <button
                  type="button"
                  className="share-compact-btn"
                  data-copied={copyState === 'copied' ? 'true' : 'false'}
                  onClick={handleCopyLink}
                >
                  <CopyIcon size={16} />
                  <span>{copyState === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
              </div>

              <div className="share-url-footnote">
                <span
                  ref={urlTextRef}
                  className="share-url-selectable"
                  onClick={selectUrlElement}
                  title={publicUrl}
                >
                  {publicUrl}
                </span>
                {copyState === 'manual' && (
                  <span className="share-copy-hint" role="status" aria-live="polite">
                    Toca el enlace para copiarlo
                  </span>
                )}
                {showDevLocalhostNote && (
                  <span className="share-dev-note">
                    Al publicar en Vercel, el QR usará automáticamente tu enlace real.
                  </span>
                )}
              </div>
            </div>

            {/* Divisor vertical fino (visible en >=720px) */}
            <div className="share-app-divider no-print" aria-hidden="true" />

            {/* Columna derecha: QR cálido y práctico (también lo único que se imprime) */}
            <div className="share-col-qr">
              <div className="share-qr-heading no-print">
                <h3 className="share-qr-title">{SHARE_APP_TITLE}</h3>
                <p className="share-qr-subtitle">{SHARE_APP_SUBTITLE}</p>
              </div>

              {qrMatrix ? (
                <>
                  <div className="qr-poster-card" id="printable-qr-poster">
                    <div className="qr-poster-ornament" aria-hidden="true">
                      <span className="qr-poster-line" />
                      <span className="qr-poster-diamond" />
                      <span className="qr-poster-line" />
                    </div>

                    <div className="qr-poster-brand">{APP_CONFIG.appName}</div>
                    <p className="qr-poster-tagline">{SHARE_APP_POSTER_TAGLINE}</p>

                    {/* QR siempre sobre blanco puro #FFFFFF (sin doble borde interno) */}
                    <div className="qr-code-white-frame" aria-label={`Código QR de ${displayUrl}`}>
                      <svg
                        className="qr-code-svg"
                        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
                        shapeRendering="crispEdges"
                        role="img"
                        aria-label={`Código QR para abrir ${displayUrl}`}
                      >
                        <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
                        {qrMatrix.modules.map((row, r) =>
                          row.map((dark, c) =>
                            dark ? (
                              <rect
                                key={`${r}-${c}`}
                                x={c + quietZone}
                                y={r + quietZone}
                                width={1}
                                height={1}
                                fill="#2A241F"
                              />
                            ) : null
                          )
                        )}
                      </svg>
                    </div>

                    <p className="qr-poster-scan-hint">Apunta la cámara de tu teléfono</p>
                    <p className="qr-poster-badges">Gratis · Sin registro · Sin anuncios</p>
                    <p className="qr-poster-url">{displayUrl}</p>
                  </div>

                  <div className="share-qr-actions no-print">
                    <button
                      type="button"
                      className="share-compact-btn"
                      onClick={handleSavePoster}
                      disabled={savingPoster}
                    >
                      <DownloadIcon size={16} />
                      <span>{savingPoster ? 'Preparando…' : 'Guardar cartel'}</span>
                    </button>

                    <button
                      type="button"
                      className="share-compact-btn"
                      onClick={handlePrintPoster}
                    >
                      <PrintIcon size={16} />
                      <span>Imprimir</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="share-col-subtitle" style={{ textAlign: 'center' }}>
                  Este enlace es demasiado largo para crear un código QR. Puedes compartirlo
                  directamente por WhatsApp o copiando el enlace.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
