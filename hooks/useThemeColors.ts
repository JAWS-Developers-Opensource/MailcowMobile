import { useColorScheme } from 'react-native';
import { Colors, type Theme } from '../constants/Colors';

/** The user's preference is applied through Appearance, so this always reflects the effective theme. */
export function useThemeColors(): Theme {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
