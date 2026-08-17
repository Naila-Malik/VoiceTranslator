export type Mode = 'en-ur' | 'ur-en' | 'auto';

export type AppState = 'idle' | 'listening' | 'translating' | 'error';

export type LangCode = 'en' | 'ur';

export interface TranslationResult {
  translatedText: string;
  detectedLang: string;
}
