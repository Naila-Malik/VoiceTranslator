import { useCallback, useEffect, useRef, useState } from 'react';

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

// How long to wait after the transcript stops changing before firing a live translation -
// short enough to feel simultaneous, long enough not to hammer the Azure F0 free tier with
// a request per word while the user is still mid-sentence.
const LIVE_TRANSLATE_DEBOUNCE_MS = 400;

export function useTranslator(mode: Mode) {
  const [appState, setAppState] = useState<AppState>('idle');
  const [sourceText, setSourceText] = useState('');
  const [sourceLang, setSourceLang] = useState<LangCode>('en');
  const [translatedText, setTranslatedText] = useState('');
  const [targetLang, setTargetLang] = useState<LangCode>('ur');
  const [errorMessage, setErrorMessage] = useState('');
  const [languageUnsupported, setLanguageUnsupported] = useState(false);
  const [languageNotDownloaded, setLanguageNotDownloaded] = useState(false);

  // Auto mode detects the spoken language once per utterance (from the first live chunk)
  // rather than on every debounced translation call - re-detecting mid-sentence would double
  // the API calls and risks flip-flopping direction as the transcript grows.
  const detectedFromRef = useRef<LangCode | null>(null);
  // Bumped on every translation attempt (live or final) so a slow response for an
  // already-superseded transcript can be dropped instead of overwriting newer text.
  const requestIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleError = useCallback((message: string, code?: string) => {
    setAppState('error');
    setErrorMessage(message);
    setLanguageUnsupported(code === 'language-not-supported');
    setLanguageNotDownloaded(code === 'language-not-downloaded');
  }, []);

  const translateLive = useCallback(
    async (transcript: string) => {
      const myRequestId = ++requestIdRef.current;
      setAppState('translating');

      try {
        let from: LangCode;
        if (mode === 'auto') {
          if (!detectedFromRef.current) {
            const detected = await detectLanguage(transcript);
            if (myRequestId !== requestIdRef.current) return;
            detectedFromRef.current = detected === 'ur' ? 'ur' : 'en';
          }
          from = detectedFromRef.current;
        } else {
          from = mode === 'en-ur' ? 'en' : 'ur';
        }
        const to = otherLang(from);
        setSourceLang(from);
        setTargetLang(to);

        const result = await translateText(transcript, to, from);
        if (myRequestId !== requestIdRef.current) return;
        setTranslatedText(result.translatedText);
        setAppState('idle');
      } catch (error) {
        if (myRequestId !== requestIdRef.current) return;
        handleError(error instanceof Error ? error.message : 'Translation failed.');
      }
    },
    [mode, handleError],
  );

  // Fires while the user is still talking. The transcript itself is rendered immediately -
  // it's local, no network round trip needed - only the (network-bound) translation is
  // debounced, so "You said" never sits behind translation latency.
  const handleInterimResult = useCallback(
    (transcript: string) => {
      const trimmed = transcript.trim();
      setSourceText(trimmed);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (!trimmed) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        translateLive(trimmed);
      }, LIVE_TRANSLATE_DEBOUNCE_MS);
    },
    [translateLive],
  );

  // Fires once the recognizer settles on the final transcript for the utterance - runs one
  // more authoritative translation, since the final transcript can still revise the last
  // live chunk (e.g. ASR correcting a word after more audio comes in).
  const runFinalTranslation = useCallback(
    (transcript: string) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const trimmed = transcript.trim();
      setSourceText(trimmed);
      if (!trimmed) {
        setAppState('idle');
        return;
      }
      translateLive(trimmed);
    },
    [translateLive],
  );

  const { status, start, stop, downloadLanguage } = useSpeechToText({
    lang: RECOGNITION_LANG[mode],
    // Lets Auto mode's recognizer switch to Urdu mid-utterance on capable devices, so the
    // transcript comes out in real Urdu script instead of being forced through en-US phonetics.
    // No-op everywhere else - see supportsLanguageSwitching() in services/speech.
    languageSwitchLocales: mode === 'auto' ? [RECOGNITION_LANG['en-ur'], RECOGNITION_LANG['ur-en']] : undefined,
    onInterimResult: handleInterimResult,
    onFinalResult: runFinalTranslation,
    onError: handleError,
  });

  const startListening = useCallback(() => {
    setErrorMessage('');
    setLanguageUnsupported(false);
    setLanguageNotDownloaded(false);
    detectedFromRef.current = null;
    start();
  }, [start]);

  // Clear out the previous transcript/translation whenever the mode changes - they were
  // produced for a different language pairing and stop being meaningful once it switches.
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    stop();
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    requestIdRef.current++;
    detectedFromRef.current = null;
    setSourceText('');
    setTranslatedText('');
    setErrorMessage('');
    setLanguageUnsupported(false);
    setLanguageNotDownloaded(false);
    setAppState('idle');
  }, [mode, stop]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return {
    appState: status === 'listening' ? 'listening' : appState,
    sourceText,
    sourceLang,
    translatedText,
    targetLang,
    errorMessage,
    languageUnsupported,
    languageNotDownloaded,
    startListening,
    stopListening: stop,
    downloadLanguage,
  };
}
