import { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/hooks/use-theme';
import type { AppState } from '@/types';

const SIZE = 76;

interface MicButtonProps {
  appState: AppState;
  onPress: () => void;
}

export function MicButton({ appState, onPress }: MicButtonProps) {
  const theme = useTheme();
  const isListening = appState === 'listening';
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (isListening) {
      pulse.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.out(Easing.ease) }), -1, false);
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
  }, [isListening, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: 1 - pulse.value,
    transform: [{ scale: 1 + pulse.value * 0.6 }],
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={appState === 'translating'}
      style={styles.wrapper}
      accessibilityRole="button"
      accessibilityLabel={isListening ? 'Stop listening' : 'Start listening'}>
      {isListening && (
        <Animated.View style={[styles.ring, ringStyle, { borderColor: theme.accent }]} />
      )}
      <Animated.View
        style={[
          styles.button,
          { backgroundColor: isListening ? theme.accent : theme.backgroundElement },
        ]}>
        <Animated.Text style={styles.icon}>{isListening ? '⏹' : '🎙️'}</Animated.Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: SIZE + 24,
    height: SIZE + 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 2,
  },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    fontSize: 28,
  },
});
