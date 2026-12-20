// utils/paperFonts.web.ts
//
// The web app's fonts: Inter for everything, Space Grotesk for page titles and large figures.
// Each weight is declared as a face of the one family, so `fontWeight` picks a real cut instead
// of a synthesised bold. Text shows in the system font until a face arrives; nothing waits on it.
import { Asset } from 'expo-asset';

const FACES: { family: string; weight: number; file: number }[] = [
  { family: 'Inter', weight: 400, file: require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf') },
  { family: 'Inter', weight: 500, file: require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf') },
  { family: 'Inter', weight: 600, file: require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf') },
  { family: 'Inter', weight: 700, file: require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf') },
  { family: 'Space Grotesk', weight: 500, file: require('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf') },
  { family: 'Space Grotesk', weight: 600, file: require('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf') },
];

const BODY = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function css(): string {
  const faces = FACES.map(
    (f) =>
      `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:swap;src:url(${JSON.stringify(Asset.fromModule(f.file).uri)}) format('truetype')}`,
  ).join('');
  return (
    faces +
    // Text that names no font of its own is set in Inter.
    `[class*="css-text"]:not([class*="r-fontFamily"]),input,textarea,select,button{font-family:${BODY}}` +
    // A visible focus ring for keyboard users, in both themes.
    `:focus-visible{outline:2px solid var(--cf-accent);outline-offset:2px}` +
    `input:focus-visible,textarea:focus-visible{outline-offset:0}` +
    `@media (prefers-reduced-motion: reduce){*{transition-duration:0.01ms !important;animation-duration:0.01ms !important}}`
  );
}

let installed = false;

function install(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const style = document.createElement('style');
  style.id = 'cf-fonts';
  style.textContent = css();
  document.head.appendChild(style);
}

install();

export function usePaperFonts(): void {
  install();
}
