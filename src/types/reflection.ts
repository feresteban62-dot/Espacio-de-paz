import type { CitationInput, VerifiedVerseQuote } from '../services/referenceValidator';
import type { WordToneId } from '../utils/wordTone';

export type ReflectionIntent =
  | 'consuelo'
  | 'gratitud'
  | 'estudio'
  | 'mensaje'
  | 'crisis'
  | 'fuera_de_tema';

export type ReflectionSource = 'primary' | 'backup' | 'fallback';

export interface OutlinePoint {
  heading: string;
  detail: string;
}

export interface ReflectionOutline {
  title: string;
  hook: string;
  points: OutlinePoint[];
  closing: string;
}

export interface ReflectionData {
  intent: ReflectionIntent;
  tone?: WordToneId;
  greeting: string;
  references: CitationInput[];
  reflection: string;
  practicalStep: string;
  outline: ReflectionOutline;
  optionalPrayer: string;
  whatsappSummary: string;
}

export type FallbackPolarity = 'consuelo' | 'gratitud' | 'estudio' | 'mensaje';

export interface FallbackTopicEntry extends ReflectionData {
  id: string;
  topic: string;
  polarity: FallbackPolarity;
  phrases?: string[];
  keywords: string[];
}

export interface VerifiedReflection {
  intent: ReflectionIntent;
  tone?: WordToneId;
  greeting: string;
  verifiedVerses: VerifiedVerseQuote[];
  reflection: string;
  practicalStep: string;
  outline: ReflectionOutline;
  optionalPrayer: string;
  whatsappSummary: string;
  source: ReflectionSource;
  fallbackId?: string;
  fromLocalCache?: boolean;
  fallbackNotice?: string;
  debugError?: string;
}

export interface VerseUnderstandContext {
  bookId: string;
  bookName: string;
  chapter: number;
  verse: string;
  reference: string;
  text: string;
}

export interface ConversationTurn {
  userMessage: string;
  result: VerifiedReflection;
}
