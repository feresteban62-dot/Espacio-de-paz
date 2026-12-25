import { APP_CONFIG } from '../config/app.config';
import { ChevronLeftIcon } from './Icons';

interface AboutViewProps {
  bibleOfflineReady: boolean;
  onBackHome: () => void;
  onOpenShareApp: () => void;
}

export function AboutView({ bibleOfflineReady, onBackHome, onOpenShareApp }: AboutViewProps) {
  const { bible } = APP_CONFIG;

  return (
    <section aria-label="Acerca de">
      <div className="subpage-header-stacked">
        <button type="button" className="back-btn" onClick={onBackHome}>
          <ChevronLeftIcon size={18} />
          <span>Inicio</span>
        </button>
        <h1 className="page-title">Acerca de</h1>
      </div>

      <div className="about-card">
        <div className="about-section">
          <h2>Texto bíblico y licencia</h2>
          <p>{bible.attributionText}</p>
          <p>
            Traducción: <strong>{bible.translationName}</strong> ({bible.copyrightHolder},{' '}
            {bible.copyrightNotice}). Licencia:{' '}
            <a href={bible.licenseUrl} target="_blank" rel="noopener noreferrer">
              {bible.licenseName}
            </a>
            .
          </p>
          <div className="about-links">
            <a href={bible.biblicaUrl} target="_blank" rel="noopener noreferrer">
              biblica.com
            </a>
            <a href={bible.openBibleUrl} target="_blank" rel="noopener noreferrer">
              open.bible
            </a>
            <a href={bible.eBibleUrl} target="_blank" rel="noopener noreferrer">
              eBible.org ({bible.translationId})
            </a>
          </div>
        </div>

        <div className="about-section">
          <h2>Canon incluido en esta primera versión</h2>
          <p>{bible.canonNote}</p>
        </div>

        <div className="about-section">
          <h2>Proyecto gratuito y sin fines de lucro</h2>
          <p>{bible.nonProfitNote}</p>
        </div>

        <div className="about-section">
          <h2>Privacidad y manejo de tus mensajes</h2>
          <p>{bible.privacyNote}</p>
        </div>

        <div className="about-section">
          <h2>Acompañamiento respetuoso</h2>
          <p>{bible.pastoralNote}</p>
        </div>

        <div className="about-section">
          <h2>Compartir con otros</h2>
          <p>
            Si este espacio te ha servido, puedes enviarlo a un familiar o imprimir un cartel con
            código QR para tu grupo o iglesia.
          </p>
          <div>
            <button type="button" className="text-link-btn" onClick={onOpenShareApp}>
              Compartir este espacio
            </button>
          </div>
        </div>

        {bibleOfflineReady && (
          <p className="offline-ready-note" style={{ textAlign: 'left', marginTop: 0 }}>
            Biblia lista sin conexión en este dispositivo.
          </p>
        )}
      </div>
    </section>
  );
}
