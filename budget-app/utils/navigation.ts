import type { Href, useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;

/**
 * Go back, or to `fallback` when there is nothing to go back to.
 *
 * On the web a screen can be opened directly (a typed URL, a bookmark, a
 * refresh), so there is no previous page and `router.back()` does nothing —
 * after a save the user would be left staring at the form. On phones there is
 * always history for these screens, so behaviour there is unchanged.
 */
export function goBackOr(router: Pick<Router, 'canGoBack' | 'back' | 'replace'>, fallback: Href): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
}
