// app/forgot-password.tsx
//
// Forgotten password, for someone who is not signed in. Two steps on one screen: ask for a
// six-digit code by email, then enter the code with a new password.
//
// The API answers the same whether or not the email has an account, so this screen never says
// "no such account": it says a code was sent if the address has one.
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import GradientBackground from '@/components/GradientBackground';
import { BackButton } from '@/components/BackButton';
import { ApiError } from '@/utils/apiClient';
import { EMAIL_PATTERN, MIN_PASSWORD, requestPasswordResetCode, resetPasswordWithCode } from '@/utils/authActions';
import WebForgotPassword from '@/components/web/WebForgotPassword';
import { isWeb } from '@/utils/webLayout';
import { colors, displayFont, isPaper, onPrimary, radius, spacing } from '@/utils/design-system';

type Notice = { kind: 'ok' | 'error'; text: string } | null;
type Step = 'email' | 'code' | 'done';


function messageFrom(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message.trim();
  return fallback;
}

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textDark}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={[styles.input, input.style]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

function PrimaryButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      style={({ pressed }) => [styles.button, (pressed || busy) && styles.buttonPressed]}
    >
      {busy ? <ActivityIndicator size="small" color={onPrimary} /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

// In a browser the reset page is the web one, at every width. It asks for the code and sets the
// new password with the same functions as the screen below (utils/authActions).
export default function ForgotPasswordScreen() {
  return isWeb ? <WebForgotPassword /> : <ForgotPasswordScreenPhone />;
}

function ForgotPasswordScreenPhone() {
  const router = useRouter();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const requestCode = async (): Promise<boolean> => {
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setNotice({ kind: 'error', text: 'Enter a valid email address.' });
      return false;
    }
    try {
      await requestPasswordResetCode(trimmed);
      return true;
    } catch (e) {
      setNotice({ kind: 'error', text: messageFrom(e, "Couldn't send a code. Try again.") });
      return false;
    }
  };

  const sendCode = async () => {
    setBusy(true);
    setNotice(null);
    if (await requestCode()) setStep('code');
    setBusy(false);
  };

  const sendAgain = async () => {
    setResending(true);
    setNotice(null);
    if (await requestCode()) {
      setNotice({ kind: 'ok', text: 'If a minute has passed, a new code is on its way.' });
    }
    setResending(false);
  };

  const resetPassword = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setNotice({ kind: 'error', text: 'Enter the 6-digit code from the email.' });
      return;
    }
    if (newPassword.length < MIN_PASSWORD) {
      setNotice({ kind: 'error', text: `Use at least ${MIN_PASSWORD} characters.` });
      return;
    }
    if (newPassword !== repeatPassword) {
      setNotice({ kind: 'error', text: "The new passwords don't match." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await resetPasswordWithCode(email, code, newPassword);
      setNewPassword('');
      setRepeatPassword('');
      setCode('');
      setStep('done');
    } catch (e) {
      setNotice({ kind: 'error', text: messageFrom(e, "Couldn't reset your password. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const noticeLine = notice ? (
    <Text
      accessibilityLiveRegion="polite"
      style={[styles.notice, notice.kind === 'error' ? styles.noticeError : styles.noticeOk]}
    >
      {notice.text}
    </Text>
  ) : null;

  return (
    <GradientBackground>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <BackButton />
        </View>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.title}>
              {step === 'done' ? 'Password reset' : step === 'code' ? 'Check your email' : 'Forgot password'}
            </Text>

            {step === 'email' ? (
              <>
                <Text style={styles.intro}>Enter your email and we{"'"}ll send you a 6-digit code to reset your password.</Text>
                <View style={styles.card}>
                  <Field
                    label="Email"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoComplete="email"
                    placeholder="name@example.com"
                    returnKeyType="send"
                    onSubmitEditing={sendCode}
                  />
                  {noticeLine}
                  <PrimaryButton label="Send code" onPress={sendCode} busy={busy} />
                </View>
              </>
            ) : null}

            {step === 'code' ? (
              <>
                <Text style={styles.intro}>
                  If {email.trim()} has a CoupleFlow account, a 6-digit code is on its way. It works for 15 minutes.
                </Text>
                <View style={styles.card}>
                  <Field
                    label="Code from the email"
                    value={code}
                    onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    textContentType="oneTimeCode"
                    maxLength={6}
                    placeholder="123456"
                    style={styles.codeInput}
                  />
                  <Field
                    label="New password"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    autoComplete="new-password"
                    hint={`At least ${MIN_PASSWORD} characters.`}
                  />
                  <Field
                    label="Repeat new password"
                    value={repeatPassword}
                    onChangeText={setRepeatPassword}
                    secureTextEntry
                    autoComplete="new-password"
                    returnKeyType="done"
                    onSubmitEditing={resetPassword}
                  />
                  {noticeLine}
                  <PrimaryButton label="Reset password" onPress={resetPassword} busy={busy} />
                </View>
                <View style={styles.linkRow}>
                  <Pressable onPress={resending ? undefined : sendAgain} accessibilityRole="button" hitSlop={10}>
                    <Text style={styles.link}>{resending ? 'Sending…' : 'Send a new code'}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setNotice(null);
                      setStep('email');
                    }}
                    accessibilityRole="button"
                    hitSlop={10}
                  >
                    <Text style={styles.link}>Use a different email</Text>
                  </Pressable>
                </View>
              </>
            ) : null}

            {step !== 'done' ? (
              <Pressable onPress={() => router.replace('/login')} accessibilityRole="link" hitSlop={10} style={styles.backToLogin}>
                <Text style={styles.link}>Back to log in</Text>
              </Pressable>
            ) : null}

            {step === 'done' ? (
              <>
                <Text style={styles.intro}>Your password has been changed. Log in with the new one.</Text>
                <PrimaryButton label="Log in" onPress={() => router.replace('/login')} />
              </>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, alignItems: 'flex-start' },
  scroll: {
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: { color: colors.text, fontSize: 26, fontWeight: '600', letterSpacing: -0.5, fontFamily: displayFont },
  intro: { color: colors.textMuted, fontSize: 15, lineHeight: 22 },
  card: {
    backgroundColor: isPaper ? colors.surface : colors.glassLight,
    borderWidth: 1,
    borderColor: isPaper ? colors.border : colors.borderGlass,
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.lg,
  },
  field: { gap: 6 },
  label: { color: colors.textMuted, fontSize: 13, fontWeight: '500' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 16,
    backgroundColor: isPaper ? colors.surface : colors.glassMedium,
  },
  codeInput: { fontSize: 22, letterSpacing: 6, fontVariant: ['tabular-nums'] },
  hint: { color: colors.textMuted, fontSize: 12 },
  notice: { fontSize: 14 },
  noticeOk: { color: colors.success },
  noticeError: { color: colors.error },
  button: {
    minHeight: 50,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: onPrimary, fontSize: 16, fontWeight: '600' },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.md },
  link: { color: colors.primary2, fontSize: 14, fontWeight: '600' },
  backToLogin: { alignSelf: 'center', marginTop: spacing.sm },
});
