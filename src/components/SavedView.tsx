import { useState } from 'react';
import type { ReadingLocation, SavedItem } from '../types/bible';
import { cleanIsolatedVerseText } from '../utils/verseFormat';
import { ChevronLeftIcon, NotebookEmptyIcon } from './Icons';

interface SavedViewProps {
  items: SavedItem[];
  hasUndoItem: boolean;
  onUndoDelete: () => void;
  onUpdateNote: (id: string, note: string) => void;
  onAddReflection: (text: string) => void;
  onDeleteItem: (id: string) => void;
  onOpenBibleLocation: (loc: ReadingLocation) => void;
  onOpenAbout: () => void;
  onBackHome: () => void;
}

function formatDateEs(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(isoDate));
  } catch {
    return '';
  }
}

export function SavedView({
  items,
  hasUndoItem,
  onUndoDelete,
  onUpdateNote,
  onAddReflection,
  onDeleteItem,
  onOpenBibleLocation,
  onOpenAbout,
  onBackHome,
}: SavedViewProps) {
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  const [showNewReflection, setShowNewReflection] = useState(false);
  const [reflectionText, setReflectionText] = useState('');

  function openNoteEditor(item: SavedItem) {
    setEditingNoteId(item.id);
    setDraftNote(item.privateNote || '');
  }

  function saveNote(id: string) {
    onUpdateNote(id, draftNote.trim());
    setEditingNoteId(null);
    setDraftNote('');
  }

  function handleSaveReflection() {
    const clean = reflectionText.trim();
    if (!clean) return;
    onAddReflection(clean);
    setReflectionText('');
    setShowNewReflection(false);
  }

  return (
    <section className="saved-view" aria-label="Guardados">
      <div className="subpage-header-stacked">
        <button type="button" className="back-btn" onClick={onBackHome}>
          <ChevronLeftIcon size={18} />
          <span>Inicio</span>
        </button>
        <h1 className="page-title">Guardados</h1>
      </div>

      <p className="helper-text">
        Tus versículos, reflexiones y notas privadas se guardan únicamente en este dispositivo.
      </p>

      {hasUndoItem && (
        <div className="undo-bar" role="status" aria-live="polite">
          <span>Guardado quitado</span>
          <button type="button" className="text-link-btn" onClick={onUndoDelete}>
            Deshacer
          </button>
        </div>
      )}

      <div>
        {!showNewReflection ? (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowNewReflection(true)}
          >
            Guardar una reflexión personal
          </button>
        ) : (
          <div className="saved-card">
            <label htmlFor="new-reflection-input" className="saved-badge">
              Nueva reflexión personal
            </label>
            <textarea
              id="new-reflection-input"
              className="note-textarea"
              value={reflectionText}
              onChange={(e) => setReflectionText(e.target.value)}
              placeholder="Escribe aquí una oración, pensamiento o recuerdo…"
              rows={4}
            />
            <div className="prompt-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveReflection}
                disabled={!reflectionText.trim()}
              >
                Guardar reflexión
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowNewReflection(false);
                  setReflectionText('');
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon">
            <NotebookEmptyIcon size={36} />
          </span>
          <p style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: '1.08rem', color: 'var(--text)' }}>
            Tu cuaderno de recuerdos está listo
          </p>
          <p style={{ margin: 0, fontSize: '0.9rem', maxWidth: '30ch' }}>
            Al leer la Biblia o recibir una palabra, toca <strong>Guardar</strong> para tenerla siempre a mano con tus notas privadas.
          </p>
        </div>
      ) : (
        <div className="saved-list">
          {items.map((item) => {
            const isEditingNote = editingNoteId === item.id;
            const hasNote = item.privateNote.trim().length > 0;

            return (
              <article key={item.id} className="saved-card">
                <div className="saved-card-top">
                  {item.kind === 'verse' && item.bookId && item.chapter ? (
                    <button
                      type="button"
                      className="daily-verse-ref"
                      onClick={() =>
                        onOpenBibleLocation({
                          bookId: item.bookId!,
                          chapter: item.chapter!,
                          highlightVerse: item.verse,
                        })
                      }
                    >
                      {item.reference}
                    </button>
                  ) : (
                    <span className="saved-badge">Reflexión</span>
                  )}
                  <span className="saved-date">{formatDateEs(item.createdAt)}</span>
                </div>

                {item.kind === 'verse' ? (
                  <blockquote className="saved-quote">
                    “{cleanIsolatedVerseText(item.text)}”
                  </blockquote>
                ) : (
                  <p className="saved-reflection-text">{item.text}</p>
                )}

                {hasNote && !isEditingNote && (
                  <div className="private-note-box">
                    <span className="private-note-label">Nota privada</span>
                    {item.privateNote}
                  </div>
                )}

                {isEditingNote && (
                  <div className="note-editor">
                    <label htmlFor={`note-${item.id}`} className="sr-only">
                      Nota privada
                    </label>
                    <textarea
                      id={`note-${item.id}`}
                      className="note-textarea"
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      placeholder="Escribe una nota privada para ti…"
                      rows={3}
                    />
                    <div className="prompt-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => saveNote(item.id)}
                      >
                        Guardar nota
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setEditingNoteId(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                <div className="saved-card-actions">
                  {!isEditingNote && (
                    <button
                      type="button"
                      className="discrete-action-link"
                      onClick={() => openNoteEditor(item)}
                    >
                      {hasNote ? 'Editar nota privada' : 'Añadir nota privada'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="discrete-action-link"
                    onClick={() => onDeleteItem(item.id)}
                  >
                    Quitar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="saved-about-footer">
        <button type="button" className="subtle-about-link" onClick={onOpenAbout}>
          Acerca de esta aplicación
        </button>
      </div>
    </section>
  );
}
