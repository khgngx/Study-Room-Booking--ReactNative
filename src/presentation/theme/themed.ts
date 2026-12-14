import { StyleSheet } from 'react-native';

import { getActiveTheme, type ThemeName } from './tokens';

/**
 * `StyleSheet.create` that follows the theme. `build` runs once per theme, the first time one of
 * its styles is read, so a sheet declared at module scope still picks up the palette in force
 * when its component renders.
 */
type NamedStyles = Parameters<typeof StyleSheet.create>[0];

export function themed<T extends NamedStyles>(build: () => T & NamedStyles): Readonly<T> {
  const sheets: Partial<Record<ThemeName, Readonly<T>>> = {};
  return new Proxy({} as Readonly<T>, {
    get: (_target, name: string) => {
      const theme = getActiveTheme();
      const sheet = (sheets[theme] ??= StyleSheet.create(build()));
      return sheet[name as keyof T];
    },
  });
}
