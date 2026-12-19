// utils/wideLayout.ts
//
// The wide phone layout: what the app does with a screen much wider than a phone's, such as an
// unfolded iPhone Duo or an iPad. The browser has its own wide layout (utils/webLayout.ts).
//
// Everything here is worked out from the window's current width, never from the device model, so
// the layout follows the window as it folds, unfolds, rotates or is put in split view.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, useWindowDimensions } from 'react-native';

/** From this width a screen shows two panes side by side. A closed Duo and every other iPhone are narrower. */
export const WIDE_PHONE_MIN_WIDTH = 700;

/** Sign-in, sign-up and form screens keep to a phone's column instead of stretching across. */
export const NARROW_COLUMN_MAX_WIDTH = 520;

export function isWidePhone(os: string, width: number): boolean {
  return os !== 'web' && width >= WIDE_PHONE_MIN_WIDTH;
}

export function useIsWidePhone(): boolean {
  const { width } = useWindowDimensions();
  return isWidePhone(Platform.OS, width);
}

/** The share of the width the left pane takes. The divider starts in the middle, on the fold. */
export const SPLIT_DEFAULT = 0.5;
/** Neither pane can be dragged narrower than this share, so its cards stay readable. */
export const SPLIT_MIN = 0.32;
export const SPLIT_MAX = 1 - SPLIT_MIN;
/** How far one step moves the divider for someone using VoiceOver's adjust gesture. */
export const SPLIT_STEP = 0.05;
/** Within this distance of the middle the divider settles on it, so it is easy to put back on the fold. */
export const SPLIT_SNAP = 0.02;

export function clampSplit(ratio: number): number {
  if (!Number.isFinite(ratio)) return SPLIT_DEFAULT;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, ratio));
}

/** Where the divider rests after a drag ends: clamped, and on the middle if it was left close to it. */
export function settleSplit(ratio: number): number {
  const clamped = clampSplit(ratio);
  return Math.abs(clamped - SPLIT_DEFAULT) <= SPLIT_SNAP ? SPLIT_DEFAULT : clamped;
}

/** The left pane's share after the divider has been dragged dx points across a row of the given width. */
export function splitAfterDrag(startRatio: number, dx: number, rowWidth: number): number {
  if (!(rowWidth > 0)) return clampSplit(startRatio);
  return clampSplit(startRatio + dx / rowWidth);
}

const splitKey = (name: string) => `splitPanes:${name}`;

/** The divider position the person last left for this screen, or the default. */
export async function loadSplit(name: string): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(splitKey(name));
    return raw == null ? SPLIT_DEFAULT : clampSplit(Number(raw));
  } catch {
    return SPLIT_DEFAULT;
  }
}

export async function saveSplit(name: string, ratio: number): Promise<void> {
  try {
    await AsyncStorage.setItem(splitKey(name), String(clampSplit(ratio)));
  } catch {
    // Not being able to remember the position is not worth interrupting anyone for.
  }
}

/**
 * Style for a screen's content that should stay a phone-width column, centred, however wide the
 * window is. It changes nothing on a phone, where the window is already narrower than the limit.
 */
export const narrowColumn = {
  width: '100%',
  maxWidth: NARROW_COLUMN_MAX_WIDTH,
  alignSelf: 'center',
} as const;

/**
 * For a screen that stays one column on a wide window (a chat, a settings list): wide enough to
 * read comfortably, centred, and no wider. It changes nothing on a phone.
 */
export const READING_COLUMN_MAX_WIDTH = 720;
export const readingColumn = {
  width: '100%',
  maxWidth: READING_COLUMN_MAX_WIDTH,
  alignSelf: 'center',
} as const;

/**
 * An unfolded iPhone Duo keeps a strip down one edge for the clock and status icons, and reports
 * it as a side safe-area inset. A strip at least this wide can hold the app's navigation.
 */
export const SIDE_STRIP_MIN_WIDTH = 64;
/** The clock and status icons take the top of the strip; navigation starts below them. */
export const SIDE_STRIP_STATUS_HEIGHT = 150;

/** True when the navigation should sit in the right-hand strip instead of a bar along the bottom. */
export function usesSideStripNav(os: string, width: number, rightInset: number): boolean {
  return isWidePhone(os, width) && rightInset >= SIDE_STRIP_MIN_WIDTH;
}
