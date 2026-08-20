import { useCallback, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export type SpeechStatus = 'idle' | 'listening' | 'error';

interface UseSpeechToTextOptions {
  lang: string;
  /**
   * BCP-47 locales to detect and switch between mid-utterance (e.g. for Auto mode, where we
   * don't know up front which language is being spoken). Only has an effect where
   * supportsLanguageSwitching() is true - see the comment on that function for why.
   */
  languageSwitchLocales?: string[];
  /** Fires on every in-progress result, before the utterance is final - drives live/simultaneous translation. */
  onInterimResult?: (transcript: string) => void;
  onFinalResult: (transcript: string) => void;
  onError?: (message: string, code?: string) => void;
}

// Real mid-utterance language detection/switching (RecognizerIntent#EXTRA_ENABLE_LANGUAGE_SWITCH)
// is only available on Android 14+, and only through Google's on-device recognition service
// ("com.google.android.as") - other services, including the online googlequicksearchbox service
// used elsewhere in this file, don't support it. It also requires the offline model for the
// spoken language to already be downloaded on-device; if it isn't, the switch silently doesn't
// happen and we're no worse off than listening in a single fixed language. iOS has no equivalent
// at all. See https://github.com/jamsch/expo-speech-recognition#language-detection.
const LANGUAGE_SWITCH_SERVICE_PACKAGE = 'com.google.android.as';

export function supportsLanguageSwitching(): boolean {
  return Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= 34;
}

// On Android, the OS-picked default recognition service is usually "com.google.android.tts",
// which is on-device-only and can only recognize locales whose offline model the user has
// separately downloaded - most devices won't have Urdu downloaded, so it reports
// "language-not-supported" even though the device can still recognize it online. Google's
// app ("com.google.android.googlequicksearchbox") supports online recognition for a much
// wider set of locales, so prefer it explicitly when it's installed.
const GOOGLE_APP_PACKAGE = 'com.google.android.googlequicksearchbox';
let androidServicePackage: string | undefined | null = null;

function resolveAndroidServicePackage(): string | undefined {
  if (Platform.OS !== 'android') return undefined;
  if (androidServicePackage === null) {
    try {
      const services = ExpoSpeechRecognitionModule.getSpeechRecognitionServices();
      androidServicePackage = services.includes(GOOGLE_APP_PACKAGE) ? GOOGLE_APP_PACKAGE : undefined;
    } catch {
      androidServicePackage = undefined;
    }
  }
  return androidServicePackage;
}

// Android's SpeechRecognizer defaults to a very short silence window (as little as
// ~1s on some OEM implementations) before it decides the utterance is complete and
// ends the session - a brief pause mid-sentence can cut the user off. These intent
// extras let us extend that window; iOS doesn't expose an equivalent knob.
const androidIntentOptions = {
  EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 3000,
  EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 3000,
};

// getSupportedLocales() is unreliable as a pre-flight check: it returns an empty list
// on Android <13 (and can fail transiently), which would wrongly block locales the
// recognizer actually supports. So we always attempt the requested locale first, and
// only consult this list to find a same-language fallback (e.g. "ur-IN" for "ur-PK")
// after the recognizer itself has confirmed the locale is unsupported.
let localesCache: string[] | null = null;

async function findFallbackLocale(lang: string): Promise<string | null> {
  if (!localesCache) {
    try {
      localesCache = (
        await ExpoSpeechRecognitionModule.getSupportedLocales({
          androidRecognitionServicePackage: resolveAndroidServicePackage(),
        })
      ).locales;
    } catch {
      localesCache = [];
    }
  }

  const prefix = lang.split('-')[0].toLowerCase();
  return (
    localesCache.find((l) => l.toLowerCase() !== lang.toLowerCase() && l.toLowerCase().startsWith(prefix)) ?? null
  );
}

export function useSpeechToText({
  lang,
  languageSwitchLocales,
  onInterimResult,
  onFinalResult,
  onError,
}: UseSpeechToTextOptions) {
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const transcriptRef = useRef('');
  const activeLangRef = useRef(lang);
  const fallbackTriedRef = useRef(false);
  // Whether the in-progress session was started with on-device language switching, and
  // whether we've already retried it as a plain single-locale session after it errored out
  // (e.g. because the switch service or its offline model isn't available on this device).
  const languageSwitchActiveRef = useRef(false);
  const switchFallbackTriedRef = useRef(false);
  // Whether we've already restarted the session as a plain single-locale one after the
  // on-device switch confirmed which language is being spoken - see 'languagedetection' below.
  const switchRestartedRef = useRef(false);
  // Locale to restart with once the aborted on-device switch session has fully wound down -
  // set by 'languagedetection', consumed by the 'aborted' branch of the error handler.
  const pendingRestartLocaleRef = useRef<string | null>(null);
  // Guards against the switch-restart re-activating the mic if the user hits stop() in the
  // brief window between the internal abort() and the restart actually happening.
  const manualStopRef = useRef(false);

  const startPlain = useCallback((startLang: string) => {
    activeLangRef.current = startLang;
    languageSwitchActiveRef.current = false;
    transcriptRef.current = '';
    ExpoSpeechRecognitionModule.start({
      lang: startLang,
      interimResults: true,
      continuous: false,
      androidRecognitionServicePackage: resolveAndroidServicePackage(),
      androidIntentOptions,
    });
  }, []);

  useSpeechRecognitionEvent('start', () => setStatus('listening'));

  // The on-device switch session is only used to answer "which language is this" - Google's
  // on-device Urdu model tends to transliterate into Roman Urdu (Latin letters) rather than
  // real Urdu script, unlike the online model. So as soon as it confirms a language other than
  // the one we started in, abort it and restart with a plain online session in that language -
  // the same reliable path explicit ur-en/en-ur modes already use - instead of trusting the
  // on-device transcript. The actual restart happens once the 'aborted' error below confirms
  // the old session has wound down, so we don't race a start() against an in-flight session.
  useSpeechRecognitionEvent('languagedetection', (event) => {
    if (!languageSwitchActiveRef.current || switchRestartedRef.current) return;

    const detectedPrefix = event.detectedLanguage.split('-')[0].toLowerCase();
    const initialPrefix = lang.split('-')[0].toLowerCase();
    if (detectedPrefix === initialPrefix) return;

    const matchedLocale = languageSwitchLocales?.find(
      (locale) => locale.split('-')[0].toLowerCase() === detectedPrefix,
    );
    if (!matchedLocale) return;

    switchRestartedRef.current = true;
    pendingRestartLocaleRef.current = matchedLocale;
    transcriptRef.current = '';
    onInterimResult?.('');
    ExpoSpeechRecognitionModule.abort();
  });

  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript ?? '';
    transcriptRef.current = transcript;
    // The final result for this utterance is about to be delivered via 'end' -
    // avoid kicking off a redundant live-translation pass for the same text.
    if (!event.isFinal) {
      onInterimResult?.(transcript);
    }
  });

  // Fires automatically once the recognizer detects silence, or after a manual stop().
  useSpeechRecognitionEvent('end', () => {
    // An abort-and-restart (see 'languagedetection' above) is in flight - this 'end' belongs
    // to the session we're discarding, not a real stop. The restarted session's own 'end'
    // will fire the real outcome.
    if (pendingRestartLocaleRef.current) return;

    const transcript = transcriptRef.current.trim();
    transcriptRef.current = '';
    if (transcript) {
      setStatus('idle');
      onFinalResult(transcript);
    } else {
      setStatus((current) => (current === 'error' ? current : 'idle'));
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    // We only ever call abort() ourselves, to cancel the on-device switch session once
    // 'languagedetection' has told us which language to restart in - never surface it as a
    // user-facing error. Wait for this confirmation that the old session has actually wound
    // down before starting the new one, so we don't race a start() against an in-flight session.
    if (event.error === 'aborted') {
      const restartLocale = pendingRestartLocaleRef.current;
      pendingRestartLocaleRef.current = null;
      if (restartLocale && !manualStopRef.current) startPlain(restartLocale);
      return;
    }

    // A language-switch session (see the languageSwitchLocales branch in start() below) can
    // fail for reasons that don't apply to plain single-locale recognition - the "com.google.android.as"
    // service isn't present, or the offline model for the spoken language isn't downloaded.
    // Since this is a best-effort upgrade for Auto mode, fall back to a plain session in the
    // originally requested language rather than surfacing the error to the user.
    if (languageSwitchActiveRef.current && !switchFallbackTriedRef.current) {
      switchFallbackTriedRef.current = true;
      startPlain(lang);
      return;
    }

    // Android's on-device engine can report a locale as "supported" but require a
    // separate model download before it'll actually recognize it - trying another
    // locale won't help here, since it won't be downloaded either.
    if (event.error === 'language-not-supported' && /not yet downloaded/i.test(event.message ?? '')) {
      setStatus('error');
      onError?.(event.message || 'Speech recognition error', 'language-not-downloaded');
      return;
    }

    if (event.error === 'language-not-supported' && !fallbackTriedRef.current) {
      fallbackTriedRef.current = true;
      findFallbackLocale(activeLangRef.current).then((fallbackLang) => {
        if (fallbackLang) {
          activeLangRef.current = fallbackLang;
          transcriptRef.current = '';
          ExpoSpeechRecognitionModule.start({
            lang: fallbackLang,
            interimResults: true,
            continuous: false,
            androidRecognitionServicePackage: resolveAndroidServicePackage(),
            androidIntentOptions,
          });
        } else {
          setStatus('error');
          onError?.(`This device's speech recognizer doesn't support "${activeLangRef.current}".`, event.error);
        }
      });
      return;
    }

    setStatus('error');
    onError?.(event.message || 'Speech recognition error', event.error);
  });

  const start = useCallback(async () => {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setStatus('error');
      onError?.('Microphone or speech recognition permission was denied.');
      return;
    }

    fallbackTriedRef.current = false;
    switchFallbackTriedRef.current = false;
    switchRestartedRef.current = false;
    pendingRestartLocaleRef.current = null;
    manualStopRef.current = false;

    if (languageSwitchLocales && languageSwitchLocales.length > 1 && supportsLanguageSwitching()) {
      activeLangRef.current = lang;
      languageSwitchActiveRef.current = true;
      transcriptRef.current = '';
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        continuous: false,
        requiresOnDeviceRecognition: true,
        androidRecognitionServicePackage: LANGUAGE_SWITCH_SERVICE_PACKAGE,
        androidIntentOptions: {
          ...androidIntentOptions,
          EXTRA_ENABLE_LANGUAGE_DETECTION: true,
          EXTRA_ENABLE_LANGUAGE_SWITCH: 'quick_response',
          EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: languageSwitchLocales,
        },
      });
      return;
    }

    startPlain(lang);
  }, [lang, languageSwitchLocales, onError, startPlain]);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    ExpoSpeechRecognitionModule.stop();
  }, []);

  // Prompts Android's system dialog to download the on-device model for the locale that
  // just failed with "not yet downloaded". Retries automatically if the model is ready
  // right away (Android 14+); otherwise the download continues in the background/dialog
  // and the user needs to try again once it completes.
  const downloadLanguage = useCallback(async () => {
    try {
      const result = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({
        locale: activeLangRef.current,
      });
      if (result.status === 'download_success') {
        start();
      } else {
        setStatus('error');
        onError?.('Downloading the language pack - try again once it finishes.', 'language-not-downloaded');
      }
    } catch (err) {
      setStatus('error');
      onError?.(
        err instanceof Error ? err.message : 'Failed to start language pack download.',
        'language-not-downloaded',
      );
    }
  }, [start, onError]);

  return { status, start, stop, downloadLanguage };
}
