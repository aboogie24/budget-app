/**
 * What to tell someone when bank linking would not start. Only a request that never reached
 * the server is a connection problem; anything the server answered is not.
 */
export function bankLinkErrorMessage(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return 'Check your connection and try again.';
  if (status === 402 || status === 403) return "Your plan doesn't include linking another bank.";
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  if (status >= 500) return "Bank linking isn't available right now. Try again later.";
  return 'Something went wrong on our side. Try again.';
}
