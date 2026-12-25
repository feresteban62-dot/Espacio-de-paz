import { useEffect, useRef } from 'react';
import { APP_CONFIG } from '../config/app.config';
import type { BeforeInstallPromptEvent, PlatformInfo } from '../utils/platform';
import { ArrowUpRightIcon, CloseIcon, PhoneInstallIcon } from './Icons';

interface InstallGuideButtonProps {
  platform: PlatformInfo;
  deferredPrompt: BeforeInstallPromptEvent | null;
  openModal: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
  onConsumePrompt: () => void;
  onInstalled: () => void;
}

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

  useEffect(() => {
    if (!openModal) return;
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

  // Ocultar automáticamente cuando ya está instalada (modo standalone)
  if (platform.isStandalone) {
    return null;
  }

  async function handleClick() {
    // Si estamos dentro de TikTok / Instagram / Facebook, guiar para abrir en navegador real
    if (platform.inAppBrowser) {
      onOpenModal();
      return;
    }

    // Si el navegador (Android Chrome/Brave o escritorio) nos dio beforeinstallprompt: 1 toque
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

    // iOS Safari, Android sin evento diferido o navegador estándar: mostrar mini guía de 2 pasos
    onOpenModal();
  }

  const inAppLabel =
    platform.inAppBrowser === 'tiktok'
      ? 'TikTok'
      : platform.inAppBrowser === 'instagram'
        ? 'Instagram'
        : 'esta aplicación';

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

            {platform.inAppBrowser ? (
              <div className="install-guide-body">
                <div className="install-arrow-hint" aria-hidden="true">
                  <span className="install-arrow-text">Arriba a la derecha</span>
                  <span className="install-arrow-badge">
                    <ArrowUpRightIcon size={20} />
                  </span>
                </div>

                <p className="helper-text" style={{ padding: 0 }}>
                  Estás abriendo esto desde {inAppLabel}. Para guardarlo como aplicación y leer la Biblia incluso sin internet:
                </p>

                <ol className="install-steps-list">
                  <li>
                    <strong>Toca los tres puntos (⋮)</strong> arriba a la derecha.
                  </li>
                  <li>
                    Elige <strong>«Abrir en Chrome / Safari»</strong> y luego toca{' '}
                    <strong>«Guardar en mi teléfono»</strong>.
                  </li>
                </ol>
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
              <div className="install-guide-body">
                <p className="helper-text" style={{ padding: 0 }}>
                  Para tener {APP_CONFIG.appName} en tu pantalla principal y leer sin conexión:
                </p>
                <ol className="install-steps-list">
                  <li>
                    <strong>Toca el menú (⋮)</strong> arriba a la derecha en tu navegador.
                  </li>
                  <li>
                    Elige <strong>«Instalar app»</strong> o{' '}
                    <strong>«Agregar a pantalla principal»</strong>.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              className="btn-primary"
              style={{ marginTop: '0.5rem' }}
              onClick={onCloseModal}
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
