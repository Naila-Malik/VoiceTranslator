import * as Speech from 'expo-speech';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { LangCode } from '@/types';

const LANG_LABEL: Record<LangCode, string> = { en: 'English', ur: 'اردو' };
const SPEECH_LOCALE: Record<LangCode, string> = { en: 'en-US', ur: 'ur-PK' };

interface TranslationCardProps {
  label: string;
  text: string;
  lang: LangCode;
  loading?: boolean;
  speakable?: boolean;
}

export function TranslationCard({ label, text, lang, loading, speakable }: TranslationCardProps) {
  const theme = useTheme();
  const isRTL = lang === 'ur';

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View style={styles.header}>
        <ThemedText type="small" themeColor="textSecondary">
          {label}
        </ThemedText>
        <ThemedText type="small" themeColor="accent">
          {LANG_LABEL[lang]}
        </ThemedText>
      </View>

      <View style={styles.body}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          nestedScrollEnabled>
          <ThemedText style={[styles.text, isRTL && styles.rtlText]}>{text || ' '}</ThemedText>
        </ScrollView>

        {loading && <ActivityIndicator color={theme.accent} />}

        {speakable && !!text && !loading && (
          <Pressable
            onPress={() => Speech.speak(text, { language: SPEECH_LOCALE[lang] })}
            hitSlop={8}
            style={styles.speakButton}>
            <ThemedText themeColor="accent">🔊</ThemedText>
          </Pressable>
        )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    alignSelf: 'stretch',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  body: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    minHeight: 48,
  },
  scroll: {
    maxHeight: 160,
  },
  scrollContent: {
    flexGrow: 1,
  },
  text: {
    flexGrow: 1,
    textAlign: 'left',
  },
  rtlText: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  speakButton: {
    padding: Spacing.one,
  },
});
