// components/web/WebSignIn.tsx
//
// The sign-in page in a browser: email and password (and Apple / Google where they are set
// up), with the ways on to creating an account, resetting a password and joining a partner.
// Signing in itself is utils/authActions, the same code the phone screen runs.
import React, { useEffect, useRef, useState } from 'react';
import { View, type TextInput } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { nextRouteFor, signInWithPassword } from '@/utils/authActions';
import { findUserSession } from '@/utils/storage';
import { AuthLink, AuthLinks, AuthShell, AuthTitle, PasswordField, SocialSignIn, emailInputProps } from './WebAuth';
import { Button, Field, InlineError, Input } from './ui';

type FormError = { message: string; retry?: boolean };

export default function WebSignIn() {
  const router = useRouter();
  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const [missing, setMissing] = useState<{ email?: string; password?: string }>({});
  // A refused sign-in marks both fields: the API does not say which one was wrong.
  const [refused, setRefused] = useState(false);

  // Someone already signed in has no use for this page.
  useEffect(() => {
    let live = true;
    void findUserSession().then((user) => {
      if (live && user) router.replace(nextRouteFor(user) as Href);
    });
    return () => {
      live = false;
    };
  }, [router]);

  const clear = () => {
    if (error) setError(null);
    if (refused) setRefused(false);
  };

  // `typed` is the password field's own text when Return is pressed there: Return can arrive
  // before the last keystroke has reached `password`.
  const submit = async (typed?: unknown) => {
    const pw = typeof typed === 'string' ? typed : password;
    if (busy) return;
    const gaps = {
      email: email.trim() ? undefined : 'Enter your email address.',
      password: pw ? undefined : 'Enter your password.',
    };
    setMissing(gaps);
    if (gaps.email || gaps.password) return;

    setError(null);
    setRefused(false);
    setBusy(true);
    setSubmitting(true);
    try {
      const outcome = await signInWithPassword(email, pw);
      if (outcome.ok) {
        router.replace(outcome.next as Href);
        return;
      }
      setRefused(true);
      setError({ message: 'That email or password is not right. Check both and try again.' });
    } catch {
      setError({ message: 'CoupleFlow could not be reached. Check your connection and try again.', retry: true });
    } finally {
      setBusy(false);
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <AuthTitle title="Welcome back" sub="Sign in to your household." />

      <View style={{ marginTop: 28 }}>
        <SocialSignIn ruleLabel="or use your email" busy={busy} setBusy={setBusy} onError={(message) => setError(message ? { message } : null)} />
      </View>

      <View style={{ gap: 16 }}>
        {error ? <InlineError message={error.message} onRetry={error.retry ? () => void submit() : undefined} /> : null}

        <Field label="Email" error={missing.email}>
          <Input
            label="Email"
            value={email}
            onChangeText={(text) => {
              clear();
              setEmail(text);
              if (missing.email) setMissing((m) => ({ ...m, email: undefined }));
            }}
            {...emailInputProps}
            autoFocus
            editable={!busy}
            invalid={!!missing.email || refused}
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        </Field>

        <PasswordField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={(text) => {
            clear();
            setPassword(text);
            if (missing.password) setMissing((m) => ({ ...m, password: undefined }));
          }}
          autoComplete="current-password"
          error={missing.password}
          invalid={refused}
          action={{ label: 'Forgot password?', onPress: () => router.push('/forgot-password' as Href) }}
          disabled={busy}
          returnKeyType="go"
          onSubmit={submit}
        />

        <Button label="Sign in" onPress={() => void submit()} loading={submitting} disabled={busy && !submitting} block />
      </View>

      <AuthLinks>
        <AuthLink label="New here? Create an account" onPress={() => router.push('/register')} />
        <AuthLink label="Your partner invited you? Join their household" onPress={() => router.push('/join' as Href)} />
      </AuthLinks>
    </AuthShell>
  );
}
