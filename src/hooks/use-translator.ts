import { useCallback, useEffect, useRef, useState } from 'react';

import { useAudioCapture } from '@/services/speech';
import { transcribeAudio } from '@/services/speechToText';
import { translateText } from '@/services/translate';
import type { AppState, LangCode, Mode } from '@/types';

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

  // Bumped on every stopListening() so a slow transcribe/translate call for an utterance
  // the user has since re-recorded over can be dropped instead of overwriting newer results.
  const requestIdRef = useRef(0);

  // appState as seen by the silence-detection callback below, which is registered once at
  // mount time and so can't close over the appState from a later render.
  const appStateRef = useRef(appState);
  appStateRef.current = appState;

  // stopListening is defined below (it needs stopRecording from this same hook call), but
  // useAudioCapture needs a stable callback right now to fire when it detects a speech pause.
  const stopListeningRef = useRef<() => void>(() => {});

  const { start: startRecording, stop: stopRecording } = useAudioCapture(() => {
    // Guard against a pause callback that fires just as the user manually stops (or the mode
    // changes) - only auto-stop while we're actually still listening.
    if (appStateRef.current === 'listening') {
      stopListeningRef.current();
    }
  });

  const handleError = useCallback((message: string) => {
    setAppState('error');
    setErrorMessage(message);
  }, []);

  const startListening = useCallback(async () => {
    requestIdRef.current++;
    setErrorMessage('');
    setSourceText('');
    setTranslatedText('');
    try {
      await startRecording();
      setAppState('listening');
    } catch (error) {
      handleError(error instanceof Error ? error.message : 'Could not start recording.');
    }
  }, [startRecording, handleError]);

  const stopListening = useCallback(async () => {
    const myRequestId = ++requestIdRef.current;
    setAppState('translating');

    try {
      const fileUri = await stopRecording();

      let from: LangCode;
      let transcript: string;

      if (mode === 'auto') {
        // The REST API has no audio-based language auto-detect (SDK-only feature) - approximate
        // it by transcribing the same clip against both locales and keeping whichever the
        // recognizer was more confident it actually understood. Sequential, not parallel -
        // the Azure Speech F0 free tier allows only 1 concurrent request per resource.
        const en = await transcribeAudio(fileUri, 'en');
        const ur = await transcribeAudio(fileUri, 'ur');
        if (myRequestId !== requestIdRef.current) return;

        const best = ur.confidence > en.confidence ? { lang: 'ur' as const, ...ur } : { lang: 'en' as const, ...en };
        if (!best.text) {
          handleError("Couldn't make out any speech - try again.");
          return;
        }
        from = best.lang;
        transcript = best.text;
      } else {
        from = mode === 'en-ur' ? 'en' : 'ur';
        const result = await transcribeAudio(fileUri, from);
        if (myRequestId !== requestIdRef.current) return;
        if (!result.text) {
          handleError("Couldn't make out any speech - try again.");
          return;
        }
        transcript = result.text;
      }

      const to = otherLang(from);
      setSourceLang(from);
      setTargetLang(to);
      setSourceText(transcript);

      const translation = await translateText(transcript, to, from);
      if (myRequestId !== requestIdRef.current) return;
      setTranslatedText(translation.translatedText);
      setAppState('idle');
    } catch (error) {
      if (myRequestId !== requestIdRef.current) return;
      handleError(error instanceof Error ? error.message : 'Translation failed.');
    }
  }, [mode, stopRecording, handleError]);

  stopListeningRef.current = stopListening;

  // Clear out the previous transcript/translation whenever the mode changes - they were
  // produced for a different language pairing and stop being meaningful once it switches.
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    requestIdRef.current++;
    stopRecording().catch(() => {});
    setSourceText('');
    setTranslatedText('');
    setErrorMessage('');
    setAppState('idle');
  }, [mode, stopRecording]);

  return {
    appState,
    sourceText,
    sourceLang,
    translatedText,
    targetLang,
    errorMessage,
    startListening,
    stopListening,
  };
}
