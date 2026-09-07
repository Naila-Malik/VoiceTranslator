import { useCallback, useRef, useState } from 'react';
import type { AudioAnalysis } from '@siteed/audio-studio';
import { AudioStudioModule, useAudioRecorder } from '@siteed/audio-studio';

export type RecorderStatus = 'idle' | 'recording' | 'error';

// How long a person needs to stop talking before we treat it as "done speaking" and kick
// off transcription/translation automatically. Long enough to survive a mid-sentence breath,
// short enough that auto mode still feels responsive.
const PAUSE_SILENCE_MS = 1500;

/**
 * Records one utterance at a time as 16kHz mono 16-bit PCM WAV - the format Azure's
 * Speech-to-Text REST API requires. Recording auto-stops once the mic has picked up speech
 * and then gone quiet for PAUSE_SILENCE_MS - the mic button becomes a manual override for
 * cutting a recording short rather than the only way to end one.
 */
export function useAudioCapture(onSilenceDetected?: () => void) {
  const { startRecording, stopRecording } = useAudioRecorder();
  const [status, setStatus] = useState<RecorderStatus>('idle');

  // Tracks pause detection across the current recording only - reset on every start().
  const hasSpokenRef = useRef(false);
  const silenceMsRef = useRef(0);
  const silenceTriggeredRef = useRef(false);
  const onSilenceDetectedRef = useRef(onSilenceDetected);
  onSilenceDetectedRef.current = onSilenceDetected;

  const handleAudioAnalysis = useCallback(async (analysis: AudioAnalysis) => {
    if (silenceTriggeredRef.current) return;

    for (const point of analysis.dataPoints) {
      if (point.silent) {
        if (hasSpokenRef.current) {
          silenceMsRef.current += analysis.segmentDurationMs;
        }
      } else {
        hasSpokenRef.current = true;
        silenceMsRef.current = 0;
      }
    }

    if (hasSpokenRef.current && silenceMsRef.current >= PAUSE_SILENCE_MS) {
      silenceTriggeredRef.current = true;
      onSilenceDetectedRef.current?.();
    }
  }, []);

  const start = useCallback(async () => {
    try {
      // startRecording() doesn't request the mic permission itself - it just fails with
      // "recording permission has not been granted" if it isn't already there.
      const permission = await AudioStudioModule.requestPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Microphone permission was denied.');
      }
      hasSpokenRef.current = false;
      silenceMsRef.current = 0;
      silenceTriggeredRef.current = false;
      await startRecording({
        sampleRate: 16000,
        channels: 1,
        encoding: 'pcm_16bit',
        enableProcessing: true,
        segmentDurationMs: 100,
        intervalAnalysis: 100,
        keepFullAnalysis: false,
        onAudioAnalysis: handleAudioAnalysis,
      });
      setStatus('recording');
    } catch (err) {
      setStatus('error');
      throw err instanceof Error ? err : new Error('Could not start recording.');
    }
  }, [startRecording, handleAudioAnalysis]);

  const stop = useCallback(async () => {
    setStatus('idle');
    const recording = await stopRecording();
    return recording.fileUri;
  }, [stopRecording]);

  return { status, start, stop };
}
