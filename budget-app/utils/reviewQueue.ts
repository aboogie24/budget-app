/**
 * Which transactions belong in the review queue.
 *
 * Only a category the app guessed (a rule or the AI set match_confidence) needs a second
 * look. An entry typed in by hand has no match_confidence: the person chose its category
 * themselves. Same rule as the Home "needs review" count on the server (handlers/dashboard.go).
 */
export function needsReview(tx: { user_verified?: boolean; match_confidence?: string | null }): boolean {
  if (tx.user_verified) return false;
  if (!tx.match_confidence) return false;
  return tx.match_confidence !== 'exact';
}
