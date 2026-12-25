import { APP_CONFIG, type ThemeId } from '../config/app.config';
import { MoonIcon, SanctuaryMarkIcon, SunIcon } from './Icons';

interface HeaderProps {
  theme: ThemeId;
  fontScale: number;
  onGoHome: () => void;
  onDecreaseFont: () => void;
  onIncreaseFont: () => void;
  onToggleTheme: () => void;
}

export function Header({
  theme,
  fontScale,
  onGoHome,
  onDecreaseFont,
  onIncreaseFont,
  onToggleTheme,
}: HeaderProps) {
  const { minFontScale, maxFontScale } = APP_CONFIG.typography;
  const isNight = theme === 'night';

  return (
    <div className="app-header-wrap">
      <header className="app-header">
        <button
          type="button"
          className="brand-button"
          onClick={onGoHome}
          aria-label={`Ir al inicio de ${APP_CONFIG.appName}`}
        >
          <span className="brand-mark">
            <SanctuaryMarkIcon size={22} />
          </span>
          <span>{APP_CONFIG.appName}</span>
        </button>

        <div className="header-controls" role="group" aria-label="Preferencias de lectura">
          {/* Cápsula unificada A- | A+ */}
          <div className="font-capsule">
            <button
              type="button"
              className="font-capsule-btn"
              onClick={onDecreaseFont}
              disabled={fontScale <= minFontScale + 0.001}
              aria-label="Reducir tamaño de letra"
              title="Reducir tamaño de letra"
            >
              A-
            </button>
            <span className="font-capsule-divider" aria-hidden="true" />
            <button
              type="button"
              className="font-capsule-btn"
              onClick={onIncreaseFont}
              disabled={fontScale >= maxFontScale - 0.001}
              aria-label="Aumentar tamaño de letra"
              title="Aumentar tamaño de letra"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            className="theme-circle-btn"
            onClick={onToggleTheme}
            aria-label={
              isNight
                ? `Cambiar a modo Día (${APP_CONFIG.themes.day.label})`
                : `Cambiar a modo Noche (${APP_CONFIG.themes.night.label})`
            }
            title={
              isNight
                ? `Día: ${APP_CONFIG.themes.day.label}`
                : `Noche: ${APP_CONFIG.themes.night.label}`
            }
          >
            {isNight ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
        </div>
      </header>
    </div>
  );
}
