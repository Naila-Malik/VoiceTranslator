import { useCallback, useState } from 'react';

import { detectLanguage, translateText } from '@/services/translate';
import { useSpeechToText } from '@/services/speech';
import type { AppState, LangCode, Mode } from '@/types';

// On-device speech recognizers need one fixed language to listen in - there's no
// simultaneous "is this English or Urdu" mode. Auto mode listens in en-US and then
// lets Azure's language detection pick the translation direction from the transcript.
const RECOGNITION_LANG: Record<Mode, string> = {
  'en-ur': 'en-US',
  'ur-en': 'ur-PK',
  auto: 'en-US',
};

function otherLang(lang: LangCode): LangCode {
  return lang === 'ur' ? 'en' : 'ur';
}

export function useTranslator(mode: Mode) {
  const [appState, setAppState] = useState<AppState>('idle');
  const [sourceText, setSourceText] = useState('');
  const [sourceLang, setSourceLang] = useState<LangCode>('en');
  const [translatedText, setTranslatedText] = useState('');
  const [targetLang, setTargetLang] = useState<LangCode>('ur');
  const [errorMessage, setErrorMessage] = useState('');

  const handleError = useCallback((message: string) => {
    setAppState('error');
    setErrorMessage(message);
  }, []);

  const runTranslation = useCallback(
    async (transcript: string) => {
      setSourceText(transcript);
      setTranslatedText('');
      setAppState('translating');

      try {
        if (mode === 'auto') {
          const detected = await detectLanguage(transcript);
          const from: LangCode = detected === 'ur' ? 'ur' : 'en';
          const to = otherLang(from);
          setSourceLang(from);
          setTargetLang(to);
          const result = await translateText(transcript, to, from);
          setTranslatedText(result.translatedText);
        } else {
          const from: LangCode = mode === 'en-ur' ? 'en' : 'ur';
          const to = otherLang(from);
          setSourceLang(from);
          setTargetLang(to);
          const result = await translateText(transcript, to, from);
          setTranslatedText(result.translatedText);
        }
        setAppState('idle');
      } catch (error) {
        handleError(error instanceof Error ? error.message : 'Translation failed.');
      }
    },
    [mode, handleError],
  );

  const { status, start, stop } = useSpeechToText({
    lang: RECOGNITION_LANG[mode],
    onFinalResult: runTranslation,
    onError: handleError,
  });

  const startListening = useCallback(() => {
    setErrorMessage('');
    start();
  }, [start]);

  return {
    appState: status === 'listening' ? 'listening' : appState,
    sourceText,
    sourceLang,
    translatedText,
    targetLang,
    errorMessage,
    startListening,
    stopListening: stop,
  };
}
