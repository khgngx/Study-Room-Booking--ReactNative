import { Platform } from 'react-native';

// Material 3 (M3) design tokens for VKU Study Room Booking (Phase 4).
// Uses M3 tonal color roles (primary/secondary/tertiary/surface containers/outline/error)
// while keeping legacy semantic aliases so every screen stays decoupled from raw hex values.

const light = {
  // M3 Primary (VKU Crimson tonal palette)
  primary: '#ba1a20',
  onPrimary: '#ffffff',
  primaryContainer: '#ffdad6',
  onPrimaryContainer: '#410002',
  primaryActive: '#93000a',
  primaryDisabled: '#e5b8b6',
  primarySoft: '#ffdad6',

  // M3 Secondary (Teal — positive room availability & presence)
  secondary: '#006a63',
  onSecondary: '#ffffff',
  secondaryContainer: '#cbe9e4',
  onSecondaryContainer: '#00201e',
  success: '#006a63',
  successInk: '#00504a',
  successStrong: '#006a63',
  successSoft: '#cbe9e4',

  // M3 Tertiary (Warm Amber — highlights & custom time accents)
  tertiary: '#9c4100',
  onTertiary: '#ffffff',
  tertiaryContainer: '#ffdbca',
  onTertiaryContainer: '#331200',
  accent: '#9c4100',
  accentInk: '#7a3100',
  accentSoft: '#ffdbca',

  // M3 Error
  error: '#b3261e',
  onError: '#ffffff',
  errorContainer: '#f9dedc',
  onErrorContainer: '#410e0b',

  // M3 Surfaces & Neutral Roles
  surface: '#fdf8f8',
  surfaceContainerLowest: '#ffffff',
  surfaceContainerLow: '#f6f1f1',
  surfaceContainer: '#efe9e9',
  surfaceContainerHigh: '#e8e1e1',
  surfaceContainerHighest: '#e2dada',
  onSurface: '#201a1a',
  onSurfaceVariant: '#534342',
  outline: '#857371',
  outlineVariant: '#d8c2c0',
  inverseSurface: '#362f2e',
  inverseOnSurface: '#fbeeec',

  // Semantic aliases mapped to M3 roles
  ink: '#201a1a',
  body: '#2d2525',
  muted: '#534342',
  mutedSoft: '#857371',
  hairline: '#d8c2c0',
  hairlineSoft: '#ebe0df',
  borderStrong: '#857371',
  canvas: '#fdf8f8',
  surfaceSoft: '#f6f1f1',
  surfaceStrong: '#e8e1e1',
  onDark: '#ffffff',
  scrim: 'rgba(32, 26, 26, 0.56)',
  glass: 'rgba(253, 248, 248, 0.72)',
  glassBorder: 'rgba(255, 255, 255, 0.9)',
  backdrop: '#ebe5e5',
};

export type ColorToken = keyof typeof light;

// Material 3 Dark Scheme: elevated tonal surfaces step lighter from the base surface,
// while primary/secondary/tertiary shift to luminous 80-tone hues for AA legibility.
const dark: Record<ColorToken, string> = {
  // M3 Primary
  primary: '#ffb4ab',
  onPrimary: '#690005',
  primaryContainer: '#93000a',
  onPrimaryContainer: '#ffdad6',
  primaryActive: '#ff897d',
  primaryDisabled: '#5c2b29',
  primarySoft: '#53191b',

  // M3 Secondary
  secondary: '#4fdad0',
  onSecondary: '#003733',
  secondaryContainer: '#004f4a',
  onSecondaryContainer: '#9ef2ea',
  success: '#4fdad0',
  successInk: '#74e9df',
  successStrong: '#00867e',
  successSoft: '#004f4a',

  // M3 Tertiary
  tertiary: '#ffb68e',
  onTertiary: '#542100',
  tertiaryContainer: '#753403',
  onTertiaryContainer: '#ffdbca',
  accent: '#ffb68e',
  accentInk: '#ffc3a2',
  accentSoft: '#4e2408',

  // M3 Error
  error: '#f2b8b5',
  onError: '#601410',
  errorContainer: '#8c1d18',
  onErrorContainer: '#f9dedc',

  // M3 Surfaces & Neutral Roles
  surface: '#141214',
  surfaceContainerLowest: '#0f0d0f',
  surfaceContainerLow: '#1d1b1d',
  surfaceContainer: '#221f22',
  surfaceContainerHigh: '#2c292c',
  surfaceContainerHighest: '#373337',
  onSurface: '#ece0df',
  onSurfaceVariant: '#d7c1c0',
  outline: '#a08c8b',
  outlineVariant: '#534342',
  inverseSurface: '#ece0df',
  inverseOnSurface: '#362f2e',

  // Semantic aliases mapped to M3 roles
  ink: '#ece0df',
  body: '#ddd1d0',
  muted: '#d7c1c0',
  mutedSoft: '#a08c8b',
  hairline: '#534342',
  hairlineSoft: '#373337',
  borderStrong: '#a08c8b',
  canvas: '#141214',
  surfaceSoft: '#1d1b1d',
  surfaceStrong: '#2c292c',
  onDark: '#141214',
  scrim: 'rgba(0, 0, 0, 0.68)',
  glass: 'rgba(29, 27, 29, 0.72)',
  glassBorder: 'rgba(255, 255, 255, 0.14)',
  backdrop: '#0b0a0c',
};

export type ThemeName = 'light' | 'dark';
const palettes: Record<ThemeName, Record<ColorToken, string>> = { light, dark };

let activeTheme: ThemeName = 'light';

export const getActiveTheme = (): ThemeName => activeTheme;

/** Switches which palette `colors` reads from. The app root calls it, then remounts the tree. */
export function setActiveTheme(theme: ThemeName): void {
  activeTheme = theme;
}

/**
 * The current theme's colours. Reads resolve at the moment of access, so use it inside render or
 * inside a `themed` style sheet; a value copied out at module scope would stay on the first theme.
 */
export const colors: Record<ColorToken, string> = new Proxy(light, {
  get: (_target, token: string) => palettes[activeTheme][token as ColorToken],
});

/** Colours that must not follow the theme: a QR code stays black on white, a highlight stays white. */
export const fixed = { white: '#ffffff', black: '#000000', shade: '#484848', bezel: '#1b1c1f' } as const;

const headingFont = Platform.select({
  web: 'Altesse, "Snell Roundhand", "Apple Chancery", cursive',
  ios: 'Snell Roundhand',
  default: 'cursive',
});

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  heading: headingFont,
} as const;

// Material 3 aligned type scale (Inter family + calligraphic screen headings).
export const typography = {
  ratingDisplay: { fontFamily: fonts.bold, fontSize: 64, lineHeight: 70, letterSpacing: -1 },
  heading: { fontFamily: fonts.heading, fontSize: 32, lineHeight: 44 },
  displayXl: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 36 },
  displayLg: { fontFamily: fonts.medium, fontSize: 22, lineHeight: 28, letterSpacing: -0.25 },
  displayMd: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 28 },
  displaySm: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.15 },
  titleMd: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  titleSm: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 20 },
  bodyMd: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  bodySm: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 18 },
  captionSm: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  badge: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14 },
  plateLg: { fontFamily: fonts.bold, fontSize: 44, lineHeight: 48, letterSpacing: -0.5 },
  plate: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 22 },
  microLabel: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, letterSpacing: 0.4 },
  buttonMd: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0.1 },
  buttonSm: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 18, letterSpacing: 0.1 },
} as const;

export type TypographyToken = keyof typeof typography;

// Material 3 shape scale (extraSmall=4, small=8, medium=12, large=16, extraLarge=28, full=9999)
export const shape = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 28,
  full: 9999,
} as const;

export const radius = {
  none: shape.none,
  xs: shape.extraSmall,
  sm: shape.small,
  md: shape.medium,
  lg: shape.large,
  xl: shape.extraLarge,
  full: shape.full,
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  section: 64,
} as const;

// Material 3 Level 1–2 subtle tonal elevation shadow.
export const shadow = {
  boxShadow:
    '0 1px 2px 0 rgba(0, 0, 0, 0.08), 0 2px 6px 2px rgba(0, 0, 0, 0.06)',
} as const;

/** Minimum accessible touch target (Material 3 & WCAG 2.2 AAA: 48×48dp). */
export const MIN_TOUCH_TARGET = 48;

/** Height shared by every compact control in a header row, so pills and buttons line up. */
export const CONTROL_HEIGHT = 36;

/** From this width the display controls (theme, language, frame) are shown on the page itself. */
export const WIDE_LAYOUT_WIDTH = 900;
