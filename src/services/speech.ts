import { useCallback, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export type SpeechStatus = 'idle' | 'listening' | 'error';

interface UseSpeechToTextOptions {
  lang: string;
  onFinalResult: (transcript: string) => void;
  onError?: (message: string) => void;
}

export function useSpeechToText({ lang, onFinalResult, onError }: UseSpeechToTextOptions) {
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const transcriptRef = useRef('');

  useSpeechRecognitionEvent('start', () => setStatus('listening'));

  useSpeechRecognitionEvent('result', (event) => {
    transcriptRef.current = event.results[0]?.transcript ?? '';
  });

  // Fires automatically once the recognizer detects silence, or after a manual stop().
  useSpeechRecognitionEvent('end', () => {
    setStatus('idle');
    const transcript = transcriptRef.current.trim();
    transcriptRef.current = '';
    if (transcript) {
      onFinalResult(transcript);
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    setStatus('error');
    onError?.(event.message || 'Speech recognition error');
  });

  const start = useCallback(async () => {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setStatus('error');
      onError?.('Microphone or speech recognition permission was denied.');
      return;
    }
    transcriptRef.current = '';
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      continuous: false,
    });
  }, [lang, onError]);

  const stop = useCallback(() => {
    ExpoSpeechRecognitionModule.stop();
  }, []);

  return { status, start, stop };
}
