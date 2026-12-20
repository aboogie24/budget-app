import { Redirect } from 'expo-router';

// Categories now live on one screen with their monthly limits. This keeps old links working.
export default function CategoriesRedirect() {
  return <Redirect href="/settings/budget-settings" />;
}
