// components/web/WebForgotPassword.tsx
//
// Forgotten password in a browser, for someone who is not signed in: ask for a six-digit code
// by email, then enter it with a new password. Both requests are utils/authActions, the same
// code the phone screen runs. The confirmation reads the same whether or not the address has
// an account, because the API never says which.
import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View, type TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { ApiError } from '@/utils/apiClient';
import {
  EMAIL_PATTERN,
  MIN_PASSWORD,
  RESET_CODE_MINUTES,
  requestPasswordResetCode,
  resetPasswordWithCode,
} from '@/utils/authActions';
import { web } from '@/utils/webLayout';
import { AuthLink, AuthLinks, AuthShell, AuthTitle, PasswordField, emailInputProps, socialSignInAvailable } from './WebAuth';
import { Button, Field, InlineError, Input, TextLink, t } from './ui';

type Step = 'email' | 'code' | 'done';

function messageFrom(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message.trim();
  return fallback;
}

export default function WebForgotPassword() {
  const router = useRouter();
  const passwordRef = useRef<TextInput>(null);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ email?: string; code?: string; password?: string }>({});

  const sendCode = async () => {
    if (busy) return;
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setFieldError({ email: trimmed ? 'That does not look like an email address.' : 'Enter your email address.' });
      return;
    }
    setFieldError({});
    setFormError(null);
    setBusy(true);
    try {
      await requestPasswordResetCode(trimmed);
      setResent(false);
      setStep('code');
    } catch (e) {
      setFormError(messageFrom(e, 'The code could not be sent. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const sendAgain = async () => {
    if (resending || busy) return;
    setResending(true);
    setFormError(null);
    setResent(false);
    try {
      await requestPasswordResetCode(email);
      setResent(true);
    } catch (e) {
      setFormError(messageFrom(e, 'The code could not be sent. Try again.'));
    } finally {
      setResending(false);
    }
  };

  const reset = async (typed?: unknown) => {
    const pw = typeof typed === 'string' ? typed : newPassword;
    if (busy) return;
    const found: typeof fieldError = {};
    if (!/^\d{6}$/.test(code.trim())) found.code = 'Enter the 6-digit code from the email.';
    if (pw.length < MIN_PASSWORD) found.password = `Use at least ${MIN_PASSWORD} characters.`;
    setFieldError(found);
    if (found.code || found.password) return;

    setFormError(null);
    setBusy(true);
    try {
      await resetPasswordWithCode(email, code, pw);
      setNewPassword('');
      setCode('');
      setStep('done');
    } catch (e) {
      setFormError(messageFrom(e, 'Your password could not be reset. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'done') {
    return (
      <AuthShell>
        <AuthTitle title="Password reset" />
        <Text role="status" style={[t.body2, styles.lead]}>
          Your password has been changed. Sign in with the new one.
        </Text>
        <Button label="Sign in" onPress={() => router.replace('/login')} block style={{ marginTop: 24 }} />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthLink back label="Back to sign in" onPress={() => router.replace('/login')} />
      <View style={{ marginTop: 12 }}>
        <AuthTitle
          title={step === 'code' ? 'Check your inbox' : 'Reset your password'}
          sub={
            step === 'code'
              ? undefined
              : `Enter the email you signed up with and we will send a 6-digit code. It works for ${RESET_CODE_MINUTES} minutes.`
          }
        />
      </View>

      {step === 'email' ? (
        <View style={styles.form}>
          {formError ? <InlineError message={formError} /> : null}
          <Field label="Email" error={fieldError.email}>
            <Input
              label="Email"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (fieldError.email) setFieldError({});
              }}
              {...emailInputProps}
              autoFocus
              editable={!busy}
              invalid={!!fieldError.email}
              returnKeyType="send"
              onSubmitEditing={() => void sendCode()}
            />
          </Field>
          <Button label="Send code" onPress={() => void sendCode()} loading={busy} block />
        </View>
      ) : (
        <View style={styles.form}>
          {/* The same words whether or not the address has an account. */}
          <View role="status" style={styles.status}>
            <Text style={[t.body, t.strong]}>A code is on its way</Text>
            <Text style={t.body2}>
              If an account exists for {email.trim()}, a 6-digit code has been sent to it. It works for {RESET_CODE_MINUTES} minutes. Nothing after a few
              minutes? Check spam, or send a new code.
            </Text>
            <View style={styles.statusLinks}>
              <TextLink label={resending ? 'Sending' : 'Send a new code'} onPress={() => void sendAgain()} />
              <TextLink
                label="Use a different email"
                onPress={() => {
                  setFormError(null);
                  setFieldError({});
                  setStep('email');
                }}
              />
            </View>
            <Text role="status" aria-live="polite" style={t.meta}>
              {resent ? 'If a minute has passed, a new code is on its way.' : ''}
            </Text>
          </View>

          {formError ? <InlineError message={formError} /> : null}

          <Field label="Code from the email" error={fieldError.code}>
            <Input
              label="Code from the email"
              value={code}
              onChangeText={(text) => {
                // A pasted code may carry spaces or a dash: keep the digits.
                setCode(text.replace(/\D/g, '').slice(0, 6));
                if (fieldError.code) setFieldError((f) => ({ ...f, code: undefined }));
              }}
              inputMode="numeric"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              autoFocus
              editable={!busy}
              invalid={!!fieldError.code}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              style={styles.codeInput}
            />
          </Field>

          <PasswordField
            ref={passwordRef}
            label="New password"
            value={newPassword}
            onChangeText={(text) => {
              setNewPassword(text);
              if (fieldError.password) setFieldError((f) => ({ ...f, password: undefined }));
            }}
            autoComplete="new-password"
            error={fieldError.password}
            hint={`At least ${MIN_PASSWORD} characters.`}
            disabled={busy}
            returnKeyType="done"
            onSubmit={reset}
          />

          <Button label="Reset password" onPress={() => void reset()} loading={busy} block />
        </View>
      )}

      {socialSignInAvailable() ? (
        <AuthLinks>
          <Text style={[t.meta, { paddingTop: 8 }]}>Signed up with Apple or Google? There is no password to reset. Go back and sign in that way.</Text>
        </AuthLinks>
      ) : null}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 10, fontSize: 15, lineHeight: 22 },
  form: { gap: 16, marginTop: 28 },
  status: { gap: 6, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: web.posLine, backgroundColor: web.posSoft },
  statusLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 4, minHeight: 44, alignItems: 'center' },
  codeInput: { fontVariant: ['tabular-nums'], letterSpacing: 4 },
});
