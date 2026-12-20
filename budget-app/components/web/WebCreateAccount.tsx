// components/web/WebCreateAccount.tsx
//
// The create-account page in a browser: name, email and a password with a strength line.
// Creating the account and signing in to it is utils/authActions, the same code the phone
// screen runs; afterwards it goes to onboarding, as the phone does.
import React, { useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View, type TextInput } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { registerAndSignIn } from '@/utils/authActions';
import { web } from '@/utils/webLayout';
import { passwordStrength, registerErrors, type RegisterErrors } from './authForm';
import { AuthLink, AuthLinks, AuthShell, AuthTitle, PasswordField, SocialSignIn, emailInputProps } from './WebAuth';
import { Button, Field, InlineError, Input, t } from './ui';

export default function WebCreateAccount() {
  const router = useRouter();
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const strength = useMemo(() => passwordStrength(password), [password]);

  const submit = async (typed?: unknown) => {
    const pw = typeof typed === 'string' ? typed : password;
    if (busy) return;
    const found = registerErrors({ fullName, email, password: pw });
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setFormError(null);
    setBusy(true);
    setSubmitting(true);
    try {
      const outcome = await registerAndSignIn({ fullName: fullName.trim(), email: email.trim(), password: pw });
      if (outcome.status === 'rejected') {
        setFormError(outcome.message);
      } else if (outcome.status === 'login-needed') {
        Alert.alert('Account created', 'Sign in to continue.');
        router.replace('/login');
      } else {
        router.replace('/onboarding');
      }
    } catch {
      setFormError('CoupleFlow could not be reached. Check your connection and try again.');
    } finally {
      setBusy(false);
      setSubmitting(false);
    }
  };

  const edit = (field: keyof RegisterErrors, set: (text: string) => void) => (text: string) => {
    set(text);
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
    if (formError) setFormError(null);
  };

  return (
    <AuthShell>
      <AuthTitle title="Create your account" sub="It takes your name, an email address and a password." />

      <View style={{ marginTop: 28 }}>
        <SocialSignIn ruleLabel="or sign up with email" busy={busy} setBusy={setBusy} onError={setFormError} />
      </View>

      <View style={{ gap: 16 }}>
        {formError ? <InlineError message={formError} /> : null}

        <Field label="Your name" error={errors.fullName}>
          <Input
            label="Your name"
            value={fullName}
            onChangeText={edit('fullName', setFullName)}
            autoComplete="name"
            autoCapitalize="words"
            autoFocus
            editable={!busy}
            invalid={!!errors.fullName}
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
        </Field>

        <Field label="Email" error={errors.email}>
          <Input
            ref={emailRef}
            label="Email"
            value={email}
            onChangeText={edit('email', setEmail)}
            {...emailInputProps}
            editable={!busy}
            invalid={!!errors.email}
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        </Field>

        <PasswordField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={edit('password', setPassword)}
          autoComplete="new-password"
          error={errors.password}
          disabled={busy}
          returnKeyType="go"
          onSubmit={submit}
        >
          {/* The words under the bar carry the meaning; the bar only repeats it. */}
          <View aria-hidden style={styles.meter}>
            {[1, 2, 3, 4].map((n) => (
              <View key={n} style={[styles.meterSeg, n <= strength.level && (strength.level >= 3 ? styles.meterGood : strength.level === 2 ? styles.meterFair : styles.meterWeak)]} />
            ))}
          </View>
          {errors.password ? null : (
            <Text style={t.meta} {...({ 'aria-live': 'polite' } as object)}>
              {strength.label ? <Text style={[t.strong, { color: web.text2 }]}>{strength.label}. </Text> : null}
              {strength.hint}
            </Text>
          )}
        </PasswordField>

        <Button label="Create account" onPress={() => void submit()} loading={submitting} disabled={busy && !submitting} block />
      </View>

      <AuthLinks>
        <AuthLink label="Already have an account? Sign in" onPress={() => router.push('/login')} />
        <AuthLink label="Your partner invited you? Join their household" onPress={() => router.push('/join' as Href)} />
      </AuthLinks>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  meter: { flexDirection: 'row', gap: 4, marginTop: 2 },
  meterSeg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: web.line },
  meterWeak: { backgroundColor: web.negFill },
  meterFair: { backgroundColor: web.warnFill },
  meterGood: { backgroundColor: web.posFill },
});
