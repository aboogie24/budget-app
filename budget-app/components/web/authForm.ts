// components/web/authForm.ts
//
// Checks the sign-in pages make before anything is sent: which fields of the create-account
// form are wrong, and how strong a new password is. No requests, no state.
import { EMAIL_PATTERN, MIN_PASSWORD } from '@/utils/authActions';

export type RegisterFields = { fullName: string; email: string; password: string };
export type RegisterErrors = Partial<Record<keyof RegisterFields, string>>;

/** One plain sentence for each field that cannot be sent as it is. Empty when all are fine. */
export function registerErrors({ fullName, email, password }: RegisterFields): RegisterErrors {
  const errors: RegisterErrors = {};
  if (!fullName.trim()) errors.fullName = 'Enter your name.';
  if (!email.trim()) errors.email = 'Enter your email address.';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'That does not look like an email address.';
  if (!password) errors.password = 'Choose a password.';
  else if (password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`;
  return errors;
}

export type Strength = { level: 0 | 1 | 2 | 3 | 4; label: string; hint: string };

/**
 * How strong a new password is, 1 to 4 (0 while the field is empty). Scored as the phone app
 * scores it: length 8, length 12, a capital, a digit, a symbol.
 */
export function passwordStrength(password: string): Strength {
  if (!password) return { level: 0, label: '', hint: `At least ${MIN_PASSWORD} characters. Longer is stronger.` };
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  if (password.length < MIN_PASSWORD) return { level: 1, label: 'Too short', hint: `Use at least ${MIN_PASSWORD} characters.` };
  if (score <= 1) return { level: 1, label: 'Weak', hint: 'Make it longer, or add a number or symbol.' };
  if (score === 2) return { level: 2, label: 'Fair', hint: 'Make it longer, or add a number or symbol.' };
  if (score === 3) return { level: 3, label: 'Good', hint: '12 characters or more, and not used elsewhere, is what matters.' };
  return { level: 4, label: 'Strong', hint: 'Keep it for CoupleFlow only.' };
}
