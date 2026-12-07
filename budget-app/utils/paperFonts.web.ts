// utils/paperFonts.web.ts
//
// Loads the serif used for titles and large figures in a browser. Text shows in the fallback
// serif until it arrives, so nothing waits on it.
import { useFonts } from 'expo-font';

export function usePaperFonts(): void {
  useFonts({
    Newsreader: require('@expo-google-fonts/newsreader/500Medium/Newsreader_500Medium.ttf'),
  });
}
