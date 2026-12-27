import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/app.config';
import {
  buildAndroidChromeIntentUrl,
  stripDebugQueryFromUrl,
  type BeforeInstallPromptEvent,
  type PlatformInfo,
} from '../utils/platform';
import { ArrowUpRightIcon, CloseIcon, CopyIcon, PhoneInstallIcon } from './Icons';

interface InstallGuideButtonProps {
  platform: PlatformInfo;
  deferredPrompt: BeforeInstallPromptEvent | null;
  openModal: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
  onConsumePrompt: () => void;
  onInstalled: () => void;
}

type CopyFeedback = 'idle' | 'copied' | 'manual';

export function InstallGuideButton({
  platform,
  deferredPrompt,
  openModal,
  onOpenModal,
  onCloseModal,
  onConsumePrompt,
  onInstalled,
}: InstallGuideButtonProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const urlRef = useRef<HTMLSpanElement | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>('idle');

  const cleanCurrentUrl = useMemo(() => {
    if (typeof window === 'undefined' || !window.location?.href) {
      return 'https://espacio-de-paz.vercel.app';
    }
    return stripDebugQueryFromUrl(window.location.href);
  }, [openModal]);

  const androidChromeIntentUrl = useMemo(
    () => buildAndroidChromeIntentUrl(cleanCurrentUrl),
    [cleanCurrentUrl]
  );

  useEffect(() => {
    if (!openModal) return;
    setCopyFeedback('idle');
    const rafId = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onCloseModal();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openModal, onCloseModal]);

  // Ocultar por completo cuando la app ya corre en modo standalone / instalada
  if (platform.isStandalone) {
    return null;
  }

  async function handleCopyUrl() {
    let copiedOk = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(cleanCurrentUrl);
        copiedOk = true;
      }
    } catch {
      copiedOk = false;
    }

    if (!copiedOk) {
      try {
        const temp = document.createElement('textarea');
        temp.value = cleanCurrentUrl;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.top = '-9999px';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.focus();
        temp.select();
        temp.setSelectionRange(0, cleanCurrentUrl.length);
        copiedOk = Boolean(document.execCommand && document.execCommand('copy'));
        document.body.removeChild(temp);
      } catch {
        copiedOk = false;
      }
    }

    if (copiedOk) {
      setCopyFeedback('copied');
      window.setTimeout(() => setCopyFeedback('idle'), 2600);
    } else {
      setCopyFeedback('manual');
      if (urlRef.current && window.getSelection) {
        try {
          const range = document.createRange();
          range.selectNodeContents(urlRef.current);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        } catch {
          // Opcional
        }
      }
    }
  }

  async function handleClick() {
    // Dentro de un navegador embebido (WhatsApp, Instagram, Facebook, Telegram, TikTok, WebView): abrir guía directa
    if (platform.inAppBrowser) {
      onOpenModal();
      return;
    }

    // Si Chrome/Brave/Edge disparó beforeinstallprompt: lanzar instalación nativa en 1 toque
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        onConsumePrompt();
        if (choice.outcome === 'accepted') {
          onInstalled();
        }
        return;
      } catch {
        onConsumePrompt();
      }
    }

    // Sin evento diferido (iOS Safari o Android sin prompt aún): mostrar guía clara
    onOpenModal();
  }

  const inAppLabel =
    platform.inAppBrowser === 'whatsapp'
      ? 'WhatsApp'
      : platform.inAppBrowser === 'tiktok'
        ? 'TikTok'
        : platform.inAppBrowser === 'instagram'
          ? 'Instagram'
          : platform.inAppBrowser === 'facebook'
            ? 'Facebook'
            : platform.inAppBrowser === 'telegram'
              ? 'Telegram'
              : 'este navegador interno';

  const isAndroidInApp = Boolean(platform.inAppBrowser && platform.os === 'android');

  return (
    <>
      <button type="button" className="install-pill-btn" onClick={handleClick}>
        <PhoneInstallIcon size={16} />
        <span>Guardar en mi teléfono</span>
      </button>

      {openModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseModal();
          }}
        >
          <div className="modal-sheet install-sheet">
            <div className="modal-header">
              <h2 id="install-guide-title" className="modal-title">
                Guardar {APP_CONFIG.appName} en tu teléfono
              </h2>
              <button
                ref={closeBtnRef}
                type="button"
                className="modal-close-btn"
                onClick={onCloseModal}
                aria-label="Cerrar guía de instalación"
              >
                <CloseIcon size={18} />
              </button>
            </div>

            {isAndroidInApp ? (
              /* Android en navegador embebido (WhatsApp, Instagram, Facebook, Telegram, TikTok, WebView):
                 sin guía de 3 puntos; botón directo para abrir en Chrome + Copiar enlace como respaldo */
              <div className="install-guide-body">
                <p className="helper-text" style={{ padding: 0 }}>
                  Estás abriendo {APP_CONFIG.appName} dentro de {inAppLabel}. Ábrelo en Chrome para
                  instalarlo como aplicación y leer la Biblia incluso sin internet.
                </p>

                <div className="modal-actions-stack">
                  <a href={androidChromeIntentUrl} className="btn-primary modal-link-btn">
                    <ArrowUpRightIcon size={18} />
                    <span>Abrir en Chrome</span>
                  </a>

                  <button type="button" className="btn-secondary" onClick={handleCopyUrl}>
                    <CopyIcon size={16} />
                    <span>{copyFeedback === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}</span>
                  </button>
                </div>

                {copyFeedback === 'manual' && (
                  <p className="helper-text" style={{ padding: 0 }} role="status">
                    Toca el enlace para copiarlo y pégalo en Chrome:{' '}
                    <span ref={urlRef} className="share-url-selectable">
                      {cleanCurrentUrl}
                    </span>
                  </p>
                )}
              </div>
            ) : platform.inAppBrowser ? (
              /* iOS u otro sistema dentro de navegador embebido */
              <div className="install-guide-body">
                <p className="helper-text" style={{ padding: 0 }}>
                  Estás abriendo {APP_CONFIG.appName} desde {inAppLabel}. Para instalarla en tu
                  pantalla principal, ábrela primero en Safari:
                </p>
                <ol className="install-steps-list">
                  <li>
                    Toca el botón para <strong>abrir en Safari</strong> (o copia el enlace aquí
                    abajo y pégalo en Safari).
                  </li>
                  <li>
                    En Safari toca <strong>Compartir [↑]</strong> →{' '}
                    <strong>«Agregar a inicio»</strong>.
                  </li>
                </ol>
                <button type="button" className="btn-secondary" onClick={handleCopyUrl}>
                  <CopyIcon size={16} />
                  <span>{copyFeedback === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
              </div>
            ) : platform.os === 'ios' ? (
              <div className="install-guide-body">
                <p className="helper-text" style={{ padding: 0 }}>
                  En iPhone o iPad (Safari) puedes dejarlo como ícono en tu pantalla en 2 pasos:
                </p>
                <ol className="install-steps-list">
                  <li>
                    <strong>Toca Compartir [↑]</strong> en la barra inferior de Safari.
                  </li>
                  <li>
                    Baja un poco y elige <strong>«Agregar a inicio»</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              /* Android (Chrome/Brave) sin beforeinstallprompt o escritorio */
              <div className="install-guide-body">
                <p className="helper-text" style={{ padding: 0 }}>
                  Para tener {APP_CONFIG.appName} en tu pantalla principal y leer sin conexión:
                </p>
                <ol className="install-steps-list">
                  <li>
                    Verifica si <strong>{APP_CONFIG.appName}</strong> ya aparece instalada en tu
                    pantalla de inicio.
                  </li>
                  <li>
                    Si aún no la tienes, <strong>recarga una vez</strong> esta página.
                  </li>
                  <li>
                    Abre el menú <strong>(⋮)</strong> y elige <strong>«Instalar app»</strong> o{' '}
                    <strong>«Agregar a la pantalla principal»</strong>.
                  </li>
                </ol>
              </div>
            )}

            {!isAndroidInApp && (
              <button
                type="button"
                className="btn-primary"
                style={{ marginTop: '0.5rem' }}
                onClick={onCloseModal}
              >
                Entendido
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
