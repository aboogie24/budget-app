// utils/paperScheme.ts
//
// Whether the web app ("Paper") is drawn light or dark.
//
// Every screen builds its styles once, when its file loads, so the scheme is decided here, once,
// before any of them: the saved choice if there is one, otherwise the system setting. Changing
// it saves the choice and reloads the page. The iPhone and Android apps do not use this.
import { Platform } from 'react-native';

export type PaperScheme = 'light' | 'dark';

/** Same key the ThemeProvider saves under; AsyncStorage on the web is localStorage. */
export const THEME_STORAGE_KEY = 'coupleflow_theme';

export function resolvePaperScheme(saved: string | null | undefined, systemPrefersDark: boolean): PaperScheme {
  if (saved === 'light' || saved === 'dark') return saved;
  return systemPrefersDark ? 'dark' : 'light';
}

function readScheme(): PaperScheme {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'light';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Storage can be blocked (private mode); fall back to the system setting.
  }
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  return resolvePaperScheme(saved, systemDark);
}

export const paperScheme: PaperScheme = readScheme();

if (Platform.OS === 'web' && typeof document !== 'undefined') {
  // Page background behind the app, and native controls and scrollbars in the matching scheme.
  document.documentElement.style.colorScheme = paperScheme;
  document.documentElement.style.backgroundColor = paperScheme === 'dark' ? '#17151B' : '#F3F0EA';
}

/** Save the choice and redraw the web app in it. */
export function setPaperScheme(next: PaperScheme): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    return; // Nothing saved, so a reload would not change anything.
  }
  if (next !== paperScheme) window.location.reload();
}
