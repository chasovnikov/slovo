import { useColorScheme } from 'react-native';
import { Colors, type ColorScheme, type ColorTokens } from '@slovo/ui';

export function useTheme(): { colors: ColorTokens; scheme: ColorScheme } {
  const systemScheme = useColorScheme();
  const scheme: ColorScheme = systemScheme === 'dark' ? 'dark' : 'light';
  return { colors: Colors[scheme] as unknown as ColorTokens, scheme };
}

export { Colors };
