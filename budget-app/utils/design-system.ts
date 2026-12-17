import { StyleSheet, ViewStyle, TextStyle, Dimensions, Platform } from 'react-native';
import { paperScheme } from './paperScheme';

/**
 * CoupleFlow Design System
 *
 * Centralized theme, colors, and glassmorphic styling utilities
 * aligned with docs/design/mockups/coupleflow-prototype.jsx design vision
 */

// ─── COLOR PALETTE ───
const darkColors = {
  // Primary & Gradients
  primary: '#7c3aed',        // Purple
  primary2: '#a855f7',       // Light purple/violet
  accent: '#c084fc',         // Lightest purple

  // Background & Surfaces
  bg: '#0f172a',             // Deep navy (dark mode)
  surface: '#111827',        // Card bg (dark)
  surface2: '#1e293b',       // Elevated surface (dark)
  surfaceDark: '#0f172a',    // Darkest surface

  // Text
  text: '#f8fafc',           // Primary text (white-ish)
  textMuted: '#94a3b8',      // Secondary text (gray)
  textDark: '#475569',       // Tertiary text (darker gray)

  // Status & Semantic
  success: '#22c55e',        // Green (income, positive) — small marks/text only
  successDeep: '#166534',    // Deep green for LARGE surfaces (swipe bg, banners) —
                             // full-bleed #22c55e glares on the dark theme
  warning: '#eab308',        // Yellow (warnings)
  error: '#ef4444',          // Red (expenses, negative)
  info: '#3b82f6',           // Blue (info)

  // Borders & Dividers
  border: '#334155',         // Border color
  borderLight: 'rgba(255,255,255,0.08)',  // Light border for glass
  borderGlass: 'rgba(255,255,255,0.1)',   // Glass card border

  // Transparent Surfaces (glass effect)
  glassLight: 'rgba(255,255,255,0.05)',
  glassMedium: 'rgba(255,255,255,0.08)',
  glassStrong: 'rgba(255,255,255,0.12)',
};

// "Paper": the light look of the web app, in a browser at any width. The iPhone and Android
// apps keep the dark palette above.
const paperColors: typeof darkColors = {
  primary: '#5B32A8',        // Plum: buttons and the start of the button gradient
  primary2: '#6D3FC0',       // Plum accent for links, icons and selected states
  accent: '#7A4BD0',

  bg: '#F3F0EA',             // Warm paper behind every page
  surface: '#FFFFFF',        // Cards
  surface2: '#FAF8F4',       // Raised or hovered surface
  surfaceDark: '#EBE7DF',

  text: '#24202B',
  textMuted: '#6A6472',
  textDark: '#8A8492',       // Placeholders

  success: '#1F7A4D',
  successDeep: '#1F7A4D',
  warning: '#9A6700',
  error: '#B4372F',
  info: '#2563C9',

  border: '#E4DFD5',
  borderLight: 'rgba(36,32,43,0.08)',
  borderGlass: '#E4DFD5',

  // On paper a "glass" card is a plain white card with a hairline border.
  glassLight: '#FFFFFF',
  glassMedium: '#FFFFFF',
  glassStrong: '#FAF8F4',
};

// Paper after dark: the same layout on a warm near-black, with the plum lifted to lavender so
// it still reads. Filled buttons are lavender with dark lettering.
const paperDarkColors: typeof darkColors = {
  primary: '#A98BEF',
  primary2: '#B79CF5',
  accent: '#C4AEF8',

  bg: '#17151B',
  surface: '#201D26',
  surface2: '#28242F',
  surfaceDark: '#121015',

  text: '#EFEBF4',
  textMuted: '#A8A2B3',
  textDark: '#857F90',

  success: '#6FD3A0',
  successDeep: '#1F6B48',
  warning: '#E5B657',
  error: '#F08A80',
  info: '#7FB0F5',

  border: '#322E3A',
  borderLight: 'rgba(239,235,244,0.08)',
  borderGlass: '#322E3A',

  glassLight: '#201D26',
  glassMedium: '#201D26',
  glassStrong: '#28242F',
};

export const isPaper = Platform.OS === 'web';
/** The web app in its dark scheme. Always false on the phone. */
export const isPaperDark = isPaper && paperScheme === 'dark';

export const colors = isPaper ? (isPaperDark ? paperDarkColors : paperColors) : darkColors;

/** Text and icons on a filled plum button or a coloured banner, in either palette. */
export const onPrimary = isPaper ? (isPaperDark ? '#17151B' : '#FFFFFF') : darkColors.text;

/**
 * Colours for a plain on/off Switch, in either palette: spread into the component.
 * On paper the dark-theme values gave a dark thumb on a white track, a lone black dot, and
 * react-native-web's default "on" thumb is teal, so both thumbs are set to white there.
 */
export const switchColors = {
  thumbColor: isPaper ? '#FFFFFF' : darkColors.text,
  trackColor: { true: colors.primary2, false: isPaper ? (isPaperDark ? '#4A4556' : '#CFC8BC') : darkColors.glassMedium },
  ...(isPaper ? ({ activeThumbColor: '#FFFFFF' } as object) : {}),
};

/** Serif for page titles and large figures on the web; the system font everywhere else. */
export const displayFont = isPaper ? 'Newsreader, "Iowan Old Style", Georgia, serif' : undefined;

// ─── COLOURS WRITTEN INLINE ───
// Some screens spell a dark-theme colour out instead of using a token. `themed` leaves it alone
// on the phone and gives its Paper equivalent in a browser.
const PAPER_EQUIVALENT: Record<string, string> = {
  '#fff': '#24202B',
  '#ffffff': '#24202B',
  '#e0e0f0': '#24202B',
  '#f8fafc': '#24202B',
  '#f1f5f9': '#24202B',
  '#e5e7eb': '#24202B',
  '#e2e8f0': '#24202B',
  '#cbd5e1': '#4A4553',
  '#94a3b8': '#6A6472',
  '#64748b': '#8A8492',
  '#a855f7': '#6D3FC0',
  '#7c3aed': '#5B32A8',
  '#c084fc': '#7A4BD0',
  '#0f172a': '#F3F0EA',
  '#1a2e5e': '#F3F0EA',
  '#0f0a1e': '#FFFFFF',
  '#1e293b': '#FFFFFF',
};

// Dark Paper keeps the light-on-dark literals as written and only swaps the navy grounds.
const PAPER_DARK_EQUIVALENT: Record<string, string> = {
  '#0f172a': '#17151B',
  '#1a2e5e': '#17151B',
  '#0f0a1e': '#201D26',
  '#1e293b': '#201D26',
  '#a855f7': '#B79CF5',
  '#7c3aed': '#A98BEF',
  '#c084fc': '#C4AEF8',
};

const WHITE_GLASS = /^rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/;

/** A text, icon or background colour written for the dark theme. */
export function themed(dark: string): string {
  if (!isPaper) return dark;
  if (isPaperDark) return WHITE_GLASS.test(dark) ? '#201D26' : PAPER_DARK_EQUIVALENT[dark.toLowerCase()] ?? dark;
  if (WHITE_GLASS.test(dark)) return '#FFFFFF';
  return PAPER_EQUIVALENT[dark.toLowerCase()] ?? dark;
}

/** A border or divider colour written for the dark theme. */
export function themedBorder(dark: string): string {
  if (!isPaper) return dark;
  if (isPaperDark) return WHITE_GLASS.test(dark) ? '#322E3A' : PAPER_DARK_EQUIVALENT[dark.toLowerCase()] ?? dark;
  if (WHITE_GLASS.test(dark)) return '#E4DFD5';
  return PAPER_EQUIVALENT[dark.toLowerCase()] ?? dark;
}

// ─── CHART CATEGORICAL PALETTE ───
// Fixed-order series hues for charts. Deliberately EXCLUDES the status tokens
// (success/warning/error) so a category never accidentally reads as
// "over budget" or "income". Validated against the dark surface (#0f172a):
// lightness band, chroma floor, adjacent-pair CVD separation (worst ΔE 13.4),
// ≥3:1 contrast. Assign by index in fixed order — never cycle; overflow folds
// into "Other".
export const chartCategorical = [
  '#a855f7', // purple (brand)
  '#0d9488', // teal
  '#d55181', // magenta
  '#3987e5', // blue
  '#d95926', // orange
  '#9085e9', // violet
  '#0891b2', // cyan
  '#c98500', // gold
] as const;

// ─── GRADIENT DEFINITIONS ───
export const gradients = {
  // Background gradients
  bgDark: (isPaper ? [colors.bg, colors.bg, colors.bg] : ['#0f172a', '#1a1040', '#0f172a']) as readonly [string, string, string],
  bgDarkPurple: (isPaper ? [colors.bg, colors.bg, colors.bg] : ['#0f172a', '#1a0a40', '#0f172a']) as readonly [string, string, string],
  bgDeep: (isPaper ? [colors.bg, colors.bg, colors.bg] : ['#0a0e27', '#0f172a', '#0a0e27']) as readonly [string, string, string],

  // Accent gradients (purple to violet)
  primaryGradient: [colors.primary, colors.primary2] as const,
  accentGradient: [colors.primary2, colors.accent] as const,
  vibrant: [colors.accent, colors.primary, colors.primary2] as const,

  // Card gradients (subtle)
  cardSubtle: ['rgba(124,58,237,0.03)', 'rgba(168,85,247,0.02)'] as const,

  // Semantic gradients
  successGradient: ['#15803d', '#22c55e'] as const,
  errorGradient: ['#7f1d1d', '#ef4444'] as const,
  infoGradient: ['#1e3a8a', '#3b82f6'] as const,
};

// ─── GLASS STYLES ───
export const glassEffects = {
  // Glass card base
  glass: {
    backgroundColor: colors.glassLight,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    borderRadius: 16,
    overflow: 'hidden' as const,
  } as ViewStyle,

  // Enhanced glass (more visible)
  glassEnhanced: {
    backgroundColor: colors.glassMedium,
    borderWidth: 1,
    borderColor: isPaper ? colors.border : 'rgba(255,255,255,0.15)',
    borderRadius: 16,
    overflow: 'hidden' as const,
  } as ViewStyle,

  // Strong glass (prominent)
  glassStrong: {
    backgroundColor: colors.glassStrong,
    borderWidth: 1.5,
    borderColor: isPaper ? colors.border : 'rgba(255,255,255,0.2)',
    borderRadius: 16,
    overflow: 'hidden' as const,
  } as ViewStyle,

  // Floating card (elevated feel)
  glassFloating: {
    backgroundColor: colors.glassMedium,
    borderWidth: 1,
    borderColor: isPaper ? colors.border : 'rgba(255,255,255,0.12)',
    borderRadius: 20,
    overflow: 'hidden' as const,
    // Add shadow for elevation (React Native style)
    shadowColor: '#000',
    shadowOpacity: isPaper && !isPaperDark ? 0.08 : 0.2,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 8,
  } as ViewStyle,
};

// ─── SPACING SCALE ───
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
};

// ─── BORDER RADIUS ───
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};

// ─── TYPOGRAPHY ───
export const typography = {
  // Heading styles
  h1: {
    fontSize: 32,
    fontWeight: '700',
    lineHeight: 40,
  } as TextStyle,

  h2: {
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 36,
  } as TextStyle,

  h3: {
    fontSize: 24,
    fontWeight: '600',
    lineHeight: 32,
  } as TextStyle,

  // Body text
  body: {
    fontSize: 16,
    fontWeight: '400',
    lineHeight: 24,
  } as TextStyle,

  bodyBold: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 24,
  } as TextStyle,

  // Small text
  small: {
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 20,
  } as TextStyle,

  smallBold: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  } as TextStyle,

  // Tiny text (captions)
  caption: {
    fontSize: 12,
    fontWeight: '400',
    lineHeight: 16,
  } as TextStyle,

  // Button text
  button: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 20,
  } as TextStyle,
};

// ─── SHARED STYLES ───
export const commonStyles = StyleSheet.create({
  // Flex utilities
  flex1: { flex: 1 },
  flexRow: { flexDirection: 'row' },
  flexCenter: { justifyContent: 'center', alignItems: 'center' },
  flexBetween: { justifyContent: 'space-between', alignItems: 'center' },
  flexStart: { justifyContent: 'flex-start', alignItems: 'flex-start' },

  // Safe area container
  safeContainer: {
    flex: 1,
  },

  // Scrollable content
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },

  // Cards
  card: {
    ...glassEffects.glass,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },

  cardEnhanced: {
    ...glassEffects.glassEnhanced,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },

  // Headers
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xl,
  },

  // Dividers
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.md,
  },

  // Empty state container
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },

  // Loading spinner container
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

// ─── SCREEN-LEVEL THEME HELPERS ───
export interface ScreenTheme {
  colors: typeof colors;
  gradients: typeof gradients;
  glass: typeof glassEffects;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  commonStyles: typeof commonStyles;
}

/**
 * Get the current theme (dark mode only for now, but structured for light mode expansion)
 */
export function getTheme(): ScreenTheme {
  return {
    colors,
    gradients,
    glass: glassEffects,
    spacing,
    radius,
    typography,
    commonStyles,
  };
}

// ─── UTILITY FUNCTIONS ───

/**
 * Create a glass card style with optional customizations
 */
export function createGlassCardStyle(intensity: 'light' | 'medium' | 'strong' = 'light'): ViewStyle {
  const baseStyles = {
    light: glassEffects.glass,
    medium: glassEffects.glassEnhanced,
    strong: glassEffects.glassStrong,
  };

  return {
    ...baseStyles[intensity],
    padding: spacing.lg,
    marginBottom: spacing.md,
  };
}

/**
 * Create a gradient background style
 */
export function createGradientBgStyle(gradientKey: keyof typeof gradients): any {
  return {
    colors: gradients[gradientKey],
  };
}

/**
 * Format currency with appropriate styling
 */
export function formatCurrency(amount: number, decimals = 2): string {
  return `$${(amount || 0).toFixed(decimals)}`;
}

/**
 * Get color for a value (green for positive, red for negative)
 */
export function getValueColor(value: number): string {
  return value >= 0 ? colors.success : colors.error;
}

/**
 * Get icon color based on semantic meaning
 */
export function getSemanticColor(type: 'success' | 'error' | 'warning' | 'info'): string {
  return {
    success: colors.success,
    error: colors.error,
    warning: colors.warning,
    info: colors.info,
  }[type];
}

/**
 * Responsive padding based on screen width
 */
export function getResponsivePadding(): number {
  const screenWidth = Dimensions.get('window').width;
  if (screenWidth < 375) return spacing.md;
  if (screenWidth > 768) return spacing.xl;
  return spacing.lg;
}

export default {
  colors,
  gradients,
  glassEffects,
  spacing,
  radius,
  typography,
  commonStyles,
  getTheme,
  createGlassCardStyle,
  createGradientBgStyle,
  formatCurrency,
  getValueColor,
  getSemanticColor,
  getResponsivePadding,
};
