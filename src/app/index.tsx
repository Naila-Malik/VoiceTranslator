import { useState } from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MicButton } from "@/components/MicButton";
import { ModeSwitcher } from "@/components/ModeSwitcher";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TranslationCard } from "@/components/TranslationCard";
import { MaxContentWidth, Spacing } from "@/constants/theme";
import { useTranslator } from "@/hooks/use-translator";
import type { Mode } from "@/types";

export default function HomeScreen() {
  const [mode, setMode] = useState<Mode>("auto");
  const {
    appState,
    sourceText,
    sourceLang,
    translatedText,
    targetLang,
    errorMessage,
    languageUnsupported,
    languageNotDownloaded,
    startListening,
    stopListening,
    downloadLanguage,
  } = useTranslator(mode);

  const handleMicPress = () => {
    if (appState === "listening") {
      stopListening();
    } else {
      startListening();
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <ThemedText type="title" style={styles.title}>
            Voice Translator
          </ThemedText>

          <ModeSwitcher mode={mode} onChange={setMode} />

          {mode === "auto" && (
            <ThemedText
              type="small"
              themeColor="textSecondary"
              style={styles.autoHint}
            >
              Auto can switch languages mid-sentence on some newer Android
              phones, but isn&apos;t guaranteed everywhere (and never on
              iPhone). For reliable Urdu, pick &quot;UR → EN&quot;.
            </ThemedText>
          )}

          <ThemedView style={styles.cards}>
            <TranslationCard
              label="You said"
              text={sourceText}
              lang={sourceLang}
            />
            <TranslationCard
              label="Translation"
              text={translatedText}
              lang={targetLang}
              loading={appState === "translating"}
              speakable
            />
          </ThemedView>

          {appState === "error" && !!errorMessage && (
            <ThemedView type="backgroundElement" style={styles.errorBanner}>
              <ThemedText type="small">{errorMessage}</ThemedText>
              {languageNotDownloaded && (
                <Pressable onPress={downloadLanguage} hitSlop={8}>
                  <ThemedText
                    type="small"
                    themeColor="accent"
                    style={styles.errorAction}
                  >
                    Download language pack
                  </ThemedText>
                </Pressable>
              )}
              {languageUnsupported && mode !== "auto" && (
                <Pressable onPress={() => setMode("auto")} hitSlop={8}>
                  <ThemedText
                    type="small"
                    themeColor="accent"
                    style={styles.errorAction}
                  >
                    Switch to Auto mode
                  </ThemedText>
                </Pressable>
              )}
            </ThemedView>
          )}

          <MicButton appState={appState} onPress={handleMicPress} />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
  },
  safeArea: {
    flex: 1,
    width: "100%",
    alignItems: "center",
  },
  scroll: {
    flex: 1,
    alignSelf: "stretch",
  },
  scrollContent: {
    flexGrow: 1,
    width: "100%",
    maxWidth: MaxContentWidth,
    alignSelf: "center",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    alignItems: "center",
    gap: Spacing.four,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
  },
  cards: {
    alignSelf: "stretch",
    gap: Spacing.three,
  },
  autoHint: {
    alignSelf: "stretch",
    textAlign: "center",
  },
  errorBanner: {
    alignSelf: "stretch",
    borderRadius: Spacing.two,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  errorAction: {
    fontWeight: "600",
  },
});
