// utils/webLayout.ts
//
// The wide-screen web layout ("ledger"): a sidebar, flat surfaces and tables.
// Phones, and a browser window narrower than WIDE_WEB_MIN_WIDTH, keep the app's own layout.
import { Platform, useWindowDimensions } from 'react-native';

export const WIDE_WEB_MIN_WIDTH = 900;

export function isWideWeb(os: string, width: number): boolean {
  return os === 'web' && width >= WIDE_WEB_MIN_WIDTH;
}

export function useIsWideWeb(): boolean {
  const { width } = useWindowDimensions();
  return isWideWeb(Platform.OS, width);
}

/** Colours of the ledger layout. Green and red mean money in and out; purple is the accent only. */
export const web = {
  bg: '#0d1016',
  surface: '#151922',
  surfaceRaised: '#1b202b',
  border: '#262c39',
  text: '#e9ebf0',
  textMuted: '#8d95a5',
  accent: '#8b7cf6',
  accentSoft: 'rgba(139,124,246,0.14)',
  positive: '#34c38f',
  negative: '#f0616d',
  neutralBar: '#5b6373',
} as const;

export const SIDEBAR_WIDTH = 232;
