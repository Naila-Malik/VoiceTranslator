import { File } from 'expo-file-system';

import { withFriendlyNetworkError } from './http';
import type { LangCode } from '@/types';

// Azure Speech-to-Text's supported Urdu locale is India ("ur-IN") - there is no "ur-PK".
// Pakistani and Indian Urdu are largely mutually intelligible in writing, so this doesn't
// affect translation quality, just which locale we ask Azure to recognize against.
const AZURE_STT_LOCALE: Record<LangCode, string> = {
  en: 'en-US',
  ur: 'ur-IN',
};

export interface TranscriptionResult {
  text: string;
  confidence: number;
}

interface AzureSttResponse {
  RecognitionStatus: string;
  NBest?: { Confidence: number; Display: string }[];
}

/**
 * Sends a recorded utterance (WAV, 16kHz mono PCM) to Azure's Speech-to-Text REST API
 * for short audio. Returns an empty result (not an error) for a clip Azure understood but
 * couldn't match to the requested language - that's how Auto mode tells which of the two
 * attempted locales was actually spoken. Errors are reserved for the request itself failing.
 */
export async function transcribeAudio(fileUri: string, lang: LangCode): Promise<TranscriptionResult> {
  const key = process.env.EXPO_PUBLIC_AZURE_SPEECH_KEY;
  const region = process.env.EXPO_PUBLIC_AZURE_SPEECH_REGION;

  if (!key || !region) {
    throw new Error(
      'Missing Azure Speech credentials. Copy .env.example to .env and set your F0 key/region.',
    );
  }

  const locale = AZURE_STT_LOCALE[lang];
  const endpoint = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${locale}&format=detailed`;

  // A longer recording means a bigger file to upload - give it more room than a small JSON
  // request before deciding the connection can't finish it.
  const UPLOAD_TIMEOUT_MS = 45000;

  const file = new File(fileUri);
  const { status, body } = await withFriendlyNetworkError(
    (signal) =>
      file.upload(endpoint, {
        httpMethod: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': key,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
          Accept: 'application/json',
        },
        signal,
      }),
    UPLOAD_TIMEOUT_MS,
  );

  if (status < 200 || status >= 300) {
    throw new Error(`Speech recognition request failed (${status})`);
  }

  const data: AzureSttResponse = JSON.parse(body);
  const best = data.NBest?.[0];
  if (data.RecognitionStatus !== 'Success' || !best) {
    return { text: '', confidence: 0 };
  }

  return { text: best.Display, confidence: best.Confidence };
}
