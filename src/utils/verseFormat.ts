/**
 * Utilidad de presentación para mostrar versículos aislados fuera de su capítulo
 * (Inicio, tarjetas de Reflexión, Guardados y WhatsApp) SIN alterar los archivos
 * JSON oficiales en `public/data/bible/`.
 *
 * Limpia comillas angulares españolas huérfanas de continuación de párrafo (`»` al inicio
 * o `»` suelta al final sin `«`, o `«` inicial sin cierre `»`), manteniendo intactas
 * todas las comillas balanceadas y la puntuación interna.
 */
export function cleanIsolatedVerseText(raw: string): string {
  if (typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  // 1. Quitar comilla angular de continuación de párrafo al inicio (ej. "»Dios amó tanto...")
  text = text.replace(/^»+\s*/, '');

  // 2. Contar comillas angulares de apertura y cierre
  const openCount = (text.match(/«/g) || []).length;
  const closeCount = (text.match(/»/g) || []).length;

  // 3. Si hay una `»` final suelta sin apertura `«` en el fragmento aislado, quitar solo la `»`
  if (openCount === 0 && closeCount > 0) {
    text = text.replace(/»([.,;:!?…]*)$/, '$1');
  }

  // 4. Si empieza con `«` y no existe ninguna `»` de cierre dentro del fragmento, quitar la `«` inicial
  if (closeCount === 0 && openCount === 1 && text.startsWith('«')) {
    text = text.replace(/^«\s*/, '');
  }

  return text.trim();
}
