import SegmentedControl from '@expo/ui/community/segmented-control';

import { useTheme } from '@/hooks/use-theme';
import type { Mode } from '@/types';

const MODES: Mode[] = ['en-ur', 'ur-en', 'auto'];
const LABELS = ['EN → UR', 'UR → EN', 'Auto'];

interface ModeSwitcherProps {
  mode: Mode;
  onChange: (mode: Mode) => void;
}

export function ModeSwitcher({ mode, onChange }: ModeSwitcherProps) {
  const theme = useTheme();

  return (
    <SegmentedControl
      values={LABELS}
      selectedIndex={MODES.indexOf(mode)}
      onChange={(event) => onChange(MODES[event.nativeEvent.selectedSegmentIndex])}
      tintColor={theme.accent}
      style={{ alignSelf: 'stretch', minHeight: 40, backgroundColor: theme.backgroundElement }}
    />
  );
}
