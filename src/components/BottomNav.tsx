import type { AppView } from '../types/bible';
import { BibleDockIcon, BookmarkDockIcon, HomeCalmIcon } from './Icons';

interface BottomNavProps {
  activeView: AppView;
  savedCount: number;
  hidden: boolean;
  onSelect: (view: 'home' | 'bible' | 'saved') => void;
}

export function BottomNav({ activeView, savedCount, hidden, onSelect }: BottomNavProps) {
  if (hidden) return null;

  const isHomeActive = activeView === 'home' || activeView === 'reflection';
  const isBibleActive = activeView === 'bible';
  const isSavedActive = activeView === 'saved';

  return (
    <div className="bottom-dock-wrap">
      <nav className="bottom-dock" aria-label="Navegación principal">
        <button
          type="button"
          className="dock-item"
          data-active={isHomeActive ? 'true' : 'false'}
          aria-current={isHomeActive ? 'page' : undefined}
          onClick={() => onSelect('home')}
        >
          <HomeCalmIcon size={20} />
          <span>Inicio</span>
        </button>

        <button
          type="button"
          className="dock-item"
          data-active={isBibleActive ? 'true' : 'false'}
          aria-current={isBibleActive ? 'page' : undefined}
          onClick={() => onSelect('bible')}
        >
          <BibleDockIcon size={20} />
          <span>Biblia</span>
        </button>

        <button
          type="button"
          className="dock-item"
          data-active={isSavedActive ? 'true' : 'false'}
          aria-current={isSavedActive ? 'page' : undefined}
          onClick={() => onSelect('saved')}
        >
          <span className="dock-badge-dot">
            <BookmarkDockIcon size={20} filled={isSavedActive} />
          </span>
          <span>
            Guardados
            {savedCount > 0 ? <span className="dock-count">({savedCount})</span> : null}
          </span>
        </button>
      </nav>
    </div>
  );
}
