// utils/webPalette.ts
//
// The colours of the web app, light and dark, as named in
// docs/design/specs/web-redesign-handoff.md (section 3). Plain data: no imports, so both the
// scheme switch (utils/paperScheme.ts) and the layout tokens (utils/webLayout.ts) can read it.

export const webLight = {
  bg: '#F4F5F7',
  surface: '#FFFFFF',
  surface2: '#F8F9FB',
  border: '#E3E6EB',
  line: '#EEF0F3',
  borderStrong: '#D5D9E0',
  track: '#E7E9EE',
  text: '#111827',
  text2: '#374151',
  muted: '#5B6472',
  accent: '#5B3FD6',
  accentHover: '#5239C5',
  link: '#4B32C3',
  linkStrong: '#36238F',
  accentSoft: '#F3F0FF',
  accentLine: '#C2B7F0',
  ink: '#2A3152',
  inkMuted: '#B9C0D0',
  hatchA: '#8E97B8',
  hatchB: '#E3E6EF',
  pos: '#0B6B3F',
  posFill: '#2FA36B',
  posSoft: '#E3F5EA',
  posLine: '#CDEBD9',
  neg: '#A32014',
  negFill: '#B42318',
  negSoft: '#FDE7E4',
  negLine: '#E5B5AF',
  warn: '#8A4B00',
  warnFill: '#B26A00',
  warnSoft: '#FFF7E6',
  warnLine: '#F1D9A6',
  dash: '#9AA2B5',
  onAccent: '#FFFFFF',
  onInk: '#FFFFFF',
  scrim: 'rgba(17,24,39,0.45)',
};

export type WebPalette = typeof webLight;

export const webDark: WebPalette = {
  bg: '#0B0E19',
  surface: '#151A2B',
  surface2: '#111627',
  border: '#262D45',
  line: '#222940',
  borderStrong: '#3A4262',
  track: '#0A0D17',
  text: '#EEF1F8',
  text2: '#C3C9D9',
  muted: '#9AA3B8',
  accent: '#6D52E6',
  accentHover: '#644BD4',
  link: '#B3A4FF',
  linkStrong: '#C9BEFF',
  accentSoft: '#221C45',
  accentLine: '#3D3478',
  ink: '#93A3DB',
  inkMuted: '#4A5375',
  hatchA: '#6B7499',
  hatchB: '#1F2538',
  pos: '#5FD39A',
  posFill: '#2FA36B',
  posSoft: '#12301F',
  posLine: '#1F4A31',
  neg: '#FF8A7A',
  negFill: '#F0705F',
  negSoft: '#3A1A17',
  negLine: '#6B2E27',
  warn: '#F2B955',
  warnFill: '#D9942B',
  warnSoft: '#2E2410',
  warnLine: '#5A4718',
  dash: '#5A6382',
  onAccent: '#FFFFFF',
  onInk: '#0B0E19',
  scrim: 'rgba(0,0,0,0.6)',
};

/** The sidebar and the sign-in brand panel: the same in both themes. */
export const sidebarColors = {
  bg: '#0F1424',
  text: '#C5CAD6',
  textStrong: '#FFFFFF',
  account: '#E6E9F0',
  muted: '#9AA2B5',
  active: '#262E55',
  hover: '#1A2038',
  switchTrack: '#1A2038',
  rule: '#232A45',
  badge: '#F5B93A',
  onBadge: '#1F1500',
  link: '#B9A8FF',
  debt: '#FCA5A5',
  synced: '#4ADE80',
  avatar: '#2B3360',
  brand: '#6D4FE8',
} as const;

/** `--cf-surface-2` for `surface2`. */
export function cssVarName(key: string): string {
  return `--cf-${key.replace(/[A-Z0-9]/g, (c) => `-${c.toLowerCase()}`)}`;
}

function declarations(palette: WebPalette): string {
  return (Object.keys(palette) as (keyof WebPalette)[]).map((k) => `${cssVarName(k)}:${palette[k]}`).join(';');
}

/** The style sheet that defines every colour for both schemes; `data-cf-theme` on <html> picks one. */
export function paletteCss(): string {
  return `:root{color-scheme:light;${declarations(webLight)}}:root[data-cf-theme="dark"]{color-scheme:dark;${declarations(webDark)}}`;
}
