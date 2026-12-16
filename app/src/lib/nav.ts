import { router, type Href } from 'expo-router';

/** Back where the user came from. A reloaded web page or a deep link has no history, so then open `fallback`. */
export function goBack(fallback: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
