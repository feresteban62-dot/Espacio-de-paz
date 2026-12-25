export type Testament = 'AT' | 'NT';

export type AppView = 'home' | 'bible' | 'saved' | 'about' | 'reflection';

export interface BibleBookMeta {
  order: number;
  id: string;
  name: string;
  shortName: string;
  testament: Testament;
  chapters: number;
  verses: number;
}

export interface BibleIndex {
  translationId: string;
  translationName: string;
  license: string;
  copyright: string;
  totalBooks: number;
  totalChapters: number;
  totalVerses: number;
  books: BibleBookMeta[];
}

export interface BibleVerse {
  v: string;
  t: string;
}

export interface BibleChapter {
  chapter: number;
  verses: BibleVerse[];
}

export interface BibleBookData {
  id: string;
  name: string;
  shortName: string;
  testament: Testament;
  chapters: BibleChapter[];
}

export interface DailyVerse {
  bookId: string;
  bookName: string;
  chapter: number;
  verse: string;
  reference: string;
  text: string;
}

export interface BibleSearchMatch {
  bookId: string;
  bookName: string;
  chapter: number;
  verse: string;
  reference: string;
  text: string;
}

export type SavedItemKind = 'verse' | 'reflection';

export interface SavedItem {
  id: string;
  kind: SavedItemKind;
  reference?: string;
  bookId?: string;
  chapter?: number;
  verse?: string;
  text: string;
  privateNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingLocation {
  bookId: string;
  chapter: number;
  highlightVerse?: string;
}
