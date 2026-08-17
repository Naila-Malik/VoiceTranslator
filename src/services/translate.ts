import type { TranslationResult } from '@/types';

const ENDPOINT = 'https://api.cognitive.microsofttranslator.com';

export async function translateText(
  text: string,
  targetLang: string,
  sourceLang?: string,
): Promise<TranslationResult> {
  const key = process.env.EXPO_PUBLIC_AZURE_TRANSLATOR_KEY;
  const region = process.env.EXPO_PUBLIC_AZURE_TRANSLATOR_REGION;

  if (!key || !region) {
    throw new Error(
      'Missing Azure Translator credentials. Copy .env.example to .env and set your F0 key/region.',
    );
  }

  const params = new URLSearchParams({ 'api-version': '3.0', to: targetLang });
  if (sourceLang) {
    params.set('from', sourceLang);
  }

  const response = await fetch(`${ENDPOINT}/translate?${params.toString()}`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Ocp-Apim-Subscription-Region': region,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([{ Text: text }]),
  });

  if (!response.ok) {
    throw new Error(`Translation request failed (${response.status})`);
  }

  const data = await response.json();
  const translatedText: string = data?.[0]?.translations?.[0]?.text ?? '';
  const detectedLang: string = data?.[0]?.detectedLanguage?.language ?? sourceLang ?? '';

  return { translatedText, detectedLang };
}

/** Cheap language ID call, used by Auto mode to pick a translation direction before translating. */
export async function detectLanguage(text: string): Promise<string> {
  const key = process.env.EXPO_PUBLIC_AZURE_TRANSLATOR_KEY;
  const region = process.env.EXPO_PUBLIC_AZURE_TRANSLATOR_REGION;

  if (!key || !region) {
    throw new Error(
      'Missing Azure Translator credentials. Copy .env.example to .env and set your F0 key/region.',
    );
  }

  const response = await fetch(`${ENDPOINT}/detect?api-version=3.0`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Ocp-Apim-Subscription-Region': region,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([{ Text: text }]),
  });

  if (!response.ok) {
    throw new Error(`Language detection request failed (${response.status})`);
  }

  const data = await response.json();
  return data?.[0]?.language ?? '';
}
