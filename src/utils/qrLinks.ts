import { resolveBookId } from '../services/referenceValidator.ts';

export type QrRouteTarget =
  | { view: 'bible'; bookId: string; chapter: number }
  | { view: 'bible'; bookId?: undefined; chapter?: undefined };

/**
 * Parsea parámetros de enlace directo (pensados para códigos QR en iglesias o grupos):
 * - `/?p=PSA-23` (o `/?p=1CO-13`) -> abre el capítulo si el libro y número son válidos
 * - `/?v=biblia` -> abre el lector bíblico
 * Devuelve `null` ante parámetros ausentes o inválidos para caer con gracia a Inicio.
 */
export function parseQrSearchParams(search: string): QrRouteTarget | null {
  if (typeof search !== 'string' || !search.trim()) return null;

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  } catch {
    return null;
  }

  const passageParam = params.get('p')?.trim();
  if (passageParam) {
    const match = passageParam.match(/^([0-9a-zA-Z]+)[-_:](\d+)$/);
    if (!match) return null;

    const bookId = resolveBookId(match[1]);
    const chapter = Number.parseInt(match[2], 10);
    if (!bookId || !Number.isInteger(chapter) || chapter < 1 || chapter > 150) {
      return null;
    }
    return { view: 'bible', bookId, chapter };
  }

  const viewParam = params.get('v')?.trim().toLowerCase();
  if (viewParam === 'biblia' || viewParam === 'bible') {
    return { view: 'bible' };
  }

  return null;
}
