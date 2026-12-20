// utils/paperScheme.ts
//
// Whether the web app is drawn light or dark, and the Appearance choice behind it (System,
// Light or Dark).
//
// The web screens (components/web/*) read their colours from CSS variables, so a change of
// scheme shows at once, with no reload. Older shared screens build their styles once, when
// their file loads, from the scheme the page loaded in (`paperScheme`); after a change the
// shell reloads the page the next time the route changes, so those catch up too.
// The iPhone and Android apps do not use this.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { paletteCss, webDark, webLight } from './webPalette';

export type PaperScheme = 'light' | 'dark';
export type Appearance = 'system' | PaperScheme;

/** Same key the ThemeProvider saves under; AsyncStorage on the web is localStorage. */
export const THEME_STORAGE_KEY = 'coupleflow_theme';

const onWeb = Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined';

export function resolvePaperScheme(saved: string | null | undefined, systemPrefersDark: boolean): PaperScheme {
  if (saved === 'light' || saved === 'dark') return saved;
  return systemPrefersDark ? 'dark' : 'light';
}

export function appearanceFromSaved(saved: string | null | undefined): Appearance {
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

function readSaved(): string | null {
  if (!onWeb) return null;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null; // Storage can be blocked (private mode); fall back to the system setting.
  }
}

function systemPrefersDark(): boolean {
  return onWeb && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

let appearance: Appearance = appearanceFromSaved(readSaved());
let scheme: PaperScheme = onWeb ? resolvePaperScheme(appearance, systemPrefersDark()) : 'light';

/** The scheme the page loaded in. Styles built at load time (utils/design-system.ts) use this. */
export const paperScheme: PaperScheme = scheme;

const listeners = new Set<() => void>();

function applyToDocument(): void {
  if (!onWeb) return;
  const root = document.documentElement;
  root.setAttribute('data-cf-theme', scheme);
  root.style.colorScheme = scheme;
  root.style.backgroundColor = (scheme === 'dark' ? webDark : webLight).bg;
}

function update(): void {
  const next = resolvePaperScheme(appearance, systemPrefersDark());
  const changed = next !== scheme;
  scheme = next;
  applyToDocument();
  if (changed) listeners.forEach((l) => l());
}

if (onWeb) {
  const style = document.createElement('style');
  style.id = 'cf-palette';
  style.textContent = paletteCss();
  document.head.appendChild(style);
  applyToDocument();
  if (typeof window.matchMedia === 'function') {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    // Follows the system while the choice is "System".
    query.addEventListener?.('change', update);
  }
}

export function getAppearance(): Appearance {
  return appearance;
}

export function currentScheme(): PaperScheme {
  return scheme;
}

/** True once the scheme on screen differs from the one the page (and its static styles) loaded in. */
export function schemeChangedSinceLoad(): boolean {
  return scheme !== paperScheme;
}

/** Save the Appearance choice and redraw in it straight away. */
export function setAppearance(next: Appearance): void {
  if (!onWeb) return;
  appearance = next;
  try {
    if (next === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Not saved: the choice still applies until the page is closed.
  }
  update();
  listeners.forEach((l) => l());
}

/** Kept for the ThemeProvider: choose light or dark outright. */
export function setPaperScheme(next: PaperScheme): void {
  setAppearance(next);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The scheme on screen now; re-renders when it changes. */
export function usePaperScheme(): PaperScheme {
  return useSyncExternalStore(subscribe, currentScheme, currentScheme);
}

/** The Appearance choice (System, Light or Dark); re-renders when it changes. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, getAppearance, getAppearance);
}
