// utils/webLayout.ts
//
// The wide-screen web layout: a sidebar, white cards on paper, and lists.
// Phones, and a browser window narrower than WIDE_WEB_MIN_WIDTH, keep the app's own layout.
import { Platform, useWindowDimensions } from 'react-native';
import { paperScheme } from './paperScheme';

export const WIDE_WEB_MIN_WIDTH = 900;

export function isWideWeb(os: string, width: number): boolean {
  return os === 'web' && width >= WIDE_WEB_MIN_WIDTH;
}

export function useIsWideWeb(): boolean {
  const { width } = useWindowDimensions();
  return isWideWeb(Platform.OS, width);
}

/**
 * Colours of the wide-screen layout ("Paper"): warm paper behind white cards, plum as the one
 * accent. Green and red mean money in and out.
 */
const paperLight = {
  bg: '#F3F0EA',
  surface: '#FFFFFF',
  surfaceRaised: '#FAF8F4',
  border: '#E4DFD5',
  text: '#24202B',
  textMuted: '#6A6472',
  accent: '#6D3FC0',
  accentSoft: '#EEE7FA',
  onAccent: '#FFFFFF',
  positive: '#1F7A4D',
  negative: '#B4372F',
  neutralBar: '#CFC8BC',
};

const paperDark: typeof paperLight = {
  bg: '#17151B',
  surface: '#201D26',
  surfaceRaised: '#28242F',
  border: '#322E3A',
  text: '#EFEBF4',
  textMuted: '#A8A2B3',
  accent: '#B79CF5',
  accentSoft: '#2D2542',
  onAccent: '#17151B',
  positive: '#6FD3A0',
  negative: '#F08A80',
  neutralBar: '#4A4556',
};

export const web: Readonly<typeof paperLight> = paperScheme === 'dark' ? paperDark : paperLight;

/** Serif for page titles, card titles and large figures. */
export const DISPLAY_FONT = 'Newsreader, "Iowan Old Style", Georgia, serif';

export const SIDEBAR_WIDTH = 248;
