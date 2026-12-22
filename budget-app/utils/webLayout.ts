// utils/webLayout.ts
//
// Layout and colour tokens of the web app (docs/design/specs/web-redesign-handoff.md): a dark
// sidebar beside the page in a wide window, and a bottom tab bar under WIDE_WEB_MIN_WIDTH.
// The iPhone and Android apps keep their own layout.
import { Platform, useWindowDimensions } from 'react-native';
import { cssVarName, sidebarColors, webLight, type WebPalette } from './webPalette';

export const WIDE_WEB_MIN_WIDTH = 900;

export function isWideWeb(os: string, width: number): boolean {
  return os === 'web' && width >= WIDE_WEB_MIN_WIDTH;
}

/** A browser window wide enough for the sidebar layout. */
export function useIsWideWeb(): boolean {
  const { width } = useWindowDimensions();
  return isWideWeb(Platform.OS, width);
}

/** True in a browser at any width. The web screens are used whenever this is true. */
export const isWeb = Platform.OS === 'web';

/** A browser window narrower than the sidebar layout: the phone-width web layout. */
export function useIsNarrowWeb(): boolean {
  const { width } = useWindowDimensions();
  return isWeb && width < WIDE_WEB_MIN_WIDTH;
}

/**
 * Colours of the web app. In a browser each is a CSS variable, so a style sheet built once
 * follows the light or dark scheme as it changes; elsewhere (tests) it is the light value.
 * For the rare place that needs the actual value (a canvas, a gradient), read
 * `webLight` / `webDark` from utils/webPalette with `usePaperScheme()`.
 */
const tokens: WebPalette = isWeb
  ? (Object.fromEntries((Object.keys(webLight) as (keyof WebPalette)[]).map((k) => [k, `var(${cssVarName(k)})`])) as WebPalette)
  : webLight;

export const web = {
  ...tokens,
  // Names from before the redesign, still read by a few shared files.
  surfaceRaised: tokens.surface2,
  textMuted: tokens.muted,
  positive: tokens.pos,
  negative: tokens.neg,
  neutralBar: tokens.inkMuted,
} as const;

/** The sidebar and the sign-in brand panel are the same dark navy in both schemes. */
export const side = sidebarColors;

/** Page titles and large figures. */
export const DISPLAY_FONT = "'Space Grotesk', Inter, system-ui, sans-serif";
/** Everything else. */
export const BODY_FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const SIDEBAR_WIDTH = 248;
/** The main column never grows wider than this; it is centred beyond it. */
export const CONTENT_MAX_WIDTH = 1560;
/** Pages that are mostly forms or prose stay narrower, so lines and fields do not stretch. */
export const CONTENT_READING_WIDTH = 1160;
/** A page that fills the window (Overview with its rail) still stops here on a very large display. */
export const CONTENT_FLUID_MAX_WIDTH = 2400;
/** Height of the bottom tab bar in the phone-width layout. */
export const TAB_BAR_HEIGHT = 76;
