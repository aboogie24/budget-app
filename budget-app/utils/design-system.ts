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

// The light look of the web app, in a browser at any width (colours from utils/webPalette.ts). The iPhone and Android
// apps keep the dark palette above.
const paperColors: typeof darkColors = {
  primary: '#5B3FD6',        // Accent: filled buttons
  primary2: '#4B32C3',       // Links, icons and selected states
  accent: '#5B3FD6',

  bg: '#F4F5F7',             // Page ground
  surface: '#FFFFFF',        // Cards
  surface2: '#F8F9FB',       // Raised or hovered surface
  surfaceDark: '#E7E9EE',

  text: '#111827',
  textMuted: '#5B6472',
  textDark: '#7A8494',       // Placeholders

  success: '#0B6B3F',
  successDeep: '#0B6B3F',
  warning: '#8A4B00',
  error: '#A32014',
  info: '#2563C9',

  border: '#E3E6EB',
  borderLight: 'rgba(17,24,39,0.08)',
  borderGlass: '#E3E6EB',

  // On paper a "glass" card is a plain white card with a hairline border.
  glassLight: '#FFFFFF',
  glassMedium: '#FFFFFF',
  glassStrong: '#F8F9FB',
};

// The web app after dark: the same layout on deep navy. Filled buttons keep white lettering;
// links and icons lift to lavender so they still read.
const paperDarkColors: typeof darkColors = {
  primary: '#6D52E6',
  primary2: '#B3A4FF',
  accent: '#C9BEFF',

  bg: '#0B0E19',
  surface: '#151A2B',
  surface2: '#111627',
  surfaceDark: '#0A0D17',

  text: '#EEF1F8',
  textMuted: '#9AA3B8',
  textDark: '#7C86A0',

  success: '#5FD39A',
  successDeep: '#1F4A31',
  warning: '#F2B955',
  error: '#FF8A7A',
  info: '#7FB0F5',

  border: '#262D45',
  borderLight: 'rgba(238,241,248,0.08)',
  borderGlass: '#262D45',

  glassLight: '#151A2B',
  glassMedium: '#151A2B',
  glassStrong: '#111627',
};

export const isPaper = Platform.OS === 'web';
/** The web app in its dark scheme. Always false on the phone. */
export const isPaperDark = isPaper && paperScheme === 'dark';

export const colors = isPaper ? (isPaperDark ? paperDarkColors : paperColors) : darkColors;

/** Text and icons on a filled accent button or a coloured banner, in either palette. */
export const onPrimary = isPaper ? '#FFFFFF' : darkColors.text;

/**
 * Colours for a plain on/off Switch, in either palette: spread into the component.
 * On paper the dark-theme values gave a dark thumb on a white track, a lone black dot, and
 * react-native-web's default "on" thumb is teal, so both thumbs are set to white there.
 */
export const switchColors = {
  thumbColor: isPaper ? '#FFFFFF' : darkColors.text,
  trackColor: { true: colors.primary2, false: isPaper ? (isPaperDark ? '#3A4262' : '#D5D9E0') : darkColors.glassMedium },
  ...(isPaper ? ({ activeThumbColor: '#FFFFFF' } as object) : {}),
};

/** Space Grotesk for page titles and large figures on the web; the system font everywhere else. */
export const displayFont = isPaper ? "'Space Grotesk', Inter, system-ui, sans-serif" : undefined;

// ─── COLOURS WRITTEN INLINE ───
// Some screens spell a dark-theme colour out instead of using a token. `themed` leaves it alone
// on the phone and gives its Paper equivalent in a browser.
const PAPER_EQUIVALENT: Record<string, string> = {
  '#fff': '#111827',
  '#ffffff': '#111827',
  '#e0e0f0': '#111827',
  '#f8fafc': '#111827',
  '#f1f5f9': '#111827',
  '#e5e7eb': '#111827',
  '#e2e8f0': '#111827',
  '#cbd5e1': '#374151',
  '#94a3b8': '#5B6472',
  '#64748b': '#7A8494',
  '#a855f7': '#4B32C3',
  '#7c3aed': '#5B3FD6',
  '#c084fc': '#5B3FD6',
  '#0f172a': '#F4F5F7',
  '#1a2e5e': '#F4F5F7',
  '#0f0a1e': '#FFFFFF',
  '#1e293b': '#FFFFFF',
};

// Dark Paper keeps the light-on-dark literals as written and only swaps the navy grounds.
const PAPER_DARK_EQUIVALENT: Record<string, string> = {
  '#0f172a': '#0B0E19',
  '#1a2e5e': '#0B0E19',
  '#0f0a1e': '#151A2B',
  '#1e293b': '#151A2B',
  '#a855f7': '#B3A4FF',
  '#7c3aed': '#6D52E6',
  '#c084fc': '#C9BEFF',
};

const WHITE_GLASS = /^rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/;

/** A text, icon or background colour written for the dark theme. */
export function themed(dark: string): string {
  if (!isPaper) return dark;
  if (isPaperDark) return WHITE_GLASS.test(dark) ? '#151A2B' : PAPER_DARK_EQUIVALENT[dark.toLowerCase()] ?? dark;
  if (WHITE_GLASS.test(dark)) return '#FFFFFF';
  return PAPER_EQUIVALENT[dark.toLowerCase()] ?? dark;
}

/** A border or divider colour written for the dark theme. */
export function themedBorder(dark: string): string {
  if (!isPaper) return dark;
  if (isPaperDark) return WHITE_GLASS.test(dark) ? '#262D45' : PAPER_DARK_EQUIVALENT[dark.toLowerCase()] ?? dark;
  if (WHITE_GLASS.test(dark)) return '#E3E6EB';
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
  // On the web a filled button is one flat accent colour.
  primaryGradient: [colors.primary, isPaper ? colors.primary : colors.primary2] as const,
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
