// components/web/WebAuth.tsx
//
// The frame and shared pieces of the signed-out pages (sign in, create account, forgot
// password, join): the dark brand panel with the "left to spend" illustration beside a 400px
// form column, and under 900px the form alone with a compact brand header.
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type TextInput, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import * as Google from 'expo-auth-session/providers/google';
import { APPLE_CANCELED, appleSignInSupported, isAppleSignInAvailable, signInWithApple } from '@/utils/appleSignIn';
import {
  GOOGLE_CLIENT_IDS,
  signInWithAppleCredential,
  signInWithGoogleToken,
  type AuthOutcome,
  type NextRoute,
} from '@/utils/authActions';
import { DISPLAY_FONT, side, web } from '@/utils/webLayout';
import { Button, H1, Input, t, useNarrow } from './ui';

// Colours of the sample card on the brand panel. The panel is the same dark navy in both
// schemes, so these are fixed values from the mock and not scheme tokens.
const PANEL = { card: '#1A2038', cardLine: '#2B3360', onTrack: '#7EE2A8', spent: '#8C9AD6', due: '#3A4368', left: '#2FA36B' } as const;

// The sample card's split. Made-up figures, labelled as a sample on the card itself.
const SAMPLE = { left: '$1,240', spent: 58, due: 16, goals: 13, remaining: 13 } as const;

// ─── Brand ──────────────────────────────────────────────────────

/** The square mark and the name. `onDark` is for the brand panel. */
export function BrandLockup({ onDark }: { onDark?: boolean }) {
  return (
    <View style={styles.brandRow}>
      <View aria-hidden style={styles.brandMark}>
        <Ionicons name="analytics" size={18} color="#FFFFFF" />
      </View>
      <Text style={[styles.brandName, { color: onDark ? side.textStrong : web.text }]}>CoupleFlow</Text>
    </View>
  );
}

/**
 * The "one number first" illustration: what is left to spend, over a bar of where the rest
 * went. Sample figures, said so on the card; the bar's numbers are in its label.
 */
export function LeftToSpendSample({ style }: { style?: object }) {
  return (
    <View style={[styles.sample, style]}>
      <View style={styles.sampleTop}>
        <Text style={styles.sampleLabel}>Left to spend this month</Text>
        <Text style={styles.sampleStatus}>On track</Text>
      </View>
      <Text style={styles.sampleFigure}>{SAMPLE.left}</Text>
      <View
        role="img"
        aria-label={`Sample month: ${SAMPLE.spent}% spent, ${SAMPLE.due}% for bills still due, ${SAMPLE.goals}% to goals, ${SAMPLE.remaining}% left to spend.`}
        style={styles.sampleBar}
      >
        <View style={[styles.sampleSeg, { flexGrow: SAMPLE.spent, backgroundColor: PANEL.spent }]} />
        <View style={[styles.sampleSeg, styles.sampleSegDue, { flexGrow: SAMPLE.due }]} />
        <View style={[styles.sampleSeg, { flexGrow: SAMPLE.goals, backgroundColor: side.brand }]} />
        <View style={[styles.sampleSeg, { flexGrow: SAMPLE.remaining, backgroundColor: PANEL.left }]} />
      </View>
      <Text style={styles.sampleCaption}>Spent, bills still due, goals, left. Sample household.</Text>
    </View>
  );
}

function BrandPanel() {
  return (
    <View role="complementary" aria-label="About CoupleFlow" style={styles.panel}>
      <BrandLockup onDark />
      <View style={styles.panelSpacer} />
      <View>
        <Text style={styles.panelHeadline}>One clear number for two people{'’'}s money.</Text>
        <Text style={styles.panelLead}>See what is left to spend after bills and goals, together or on your own.</Text>
      </View>
      <LeftToSpendSample style={{ maxWidth: 440 }} />
      <View style={styles.panelSpacer} />
      <Text style={styles.panelNote}>Bank connections are read-only. CoupleFlow can never move your money.</Text>
    </View>
  );
}

// ─── Frame ──────────────────────────────────────────────────────

/** The page frame of every signed-out form. The children are the form column's content. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  const narrow = useNarrow();
  const router = useRouter();
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <View style={narrow ? styles.stack : styles.row}>
        {narrow ? (
          <View role="banner" style={styles.compactHeader}>
            <Pressable onPress={() => router.push('/intro')} accessibilityRole="link" accessibilityLabel="CoupleFlow, about the app" style={styles.compactBrand}>
              <BrandLockup />
            </Pressable>
          </View>
        ) : (
          <BrandPanel />
        )}
        <View role="main" style={narrow ? styles.mainNarrow : styles.main}>
          <View style={styles.column}>{children}</View>
        </View>
      </View>
    </ScrollView>
  );
}

/** The page's one H1 with a line beneath it. */
export function AuthTitle({ title, sub }: { title: string; sub?: string }) {
  const narrow = useNarrow();
  return (
    <View style={{ gap: 6 }}>
      <H1 style={narrow ? styles.titleNarrow : styles.title}>{title}</H1>
      {sub ? <Text style={styles.titleSub}>{sub}</Text> : null}
    </View>
  );
}

/** A 44px-high link on its own line: "Back to sign in", "New here? Create an account". */
export function AuthLink({ label, onPress, back }: { label: string; onPress: () => void; back?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={label} style={styles.authLink}>
      {({ hovered }: any) => (
        <>
          {back ? <Ionicons name="arrow-back" size={16} color={hovered ? web.linkStrong : web.link} /> : null}
          <Text style={[t.link, styles.authLinkText, hovered && { color: web.linkStrong }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/** The links under a form, above a rule. */
export function AuthLinks({ children }: { children: React.ReactNode }) {
  return <View style={styles.links}>{children}</View>;
}

// ─── Fields ─────────────────────────────────────────────────────

type PasswordFieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** `current-password` when signing in, `new-password` when choosing one. */
  autoComplete: 'current-password' | 'new-password';
  error?: string | null;
  /** Marks the input as wrong without a message of its own (the message is above the form). */
  invalid?: boolean;
  hint?: string;
  /** A link on the label's line, such as "Forgot password?". */
  action?: { label: string; onPress: () => void };
  disabled?: boolean;
  /** Return in the field. Gets the field's text, which can be a keystroke ahead of `value`. */
  onSubmit?: (text: string) => void;
  children?: React.ReactNode;
} & Pick<TextInputProps, 'returnKeyType'>;

/** A password input with a visible label and a Show / Hide control that says which in words. */
export const PasswordField = React.forwardRef<TextInput, PasswordFieldProps>(function PasswordField(
  { label, value, onChangeText, autoComplete, error, invalid, hint, action, disabled, onSubmit, children, returnKeyType },
  ref,
) {
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.labelRow}>
        <Text style={[t.meta, t.strong, { color: web.text2 }]}>{label}</Text>
        {action ? (
          <Pressable onPress={action.onPress} accessibilityRole="link" hitSlop={12}>
            {({ hovered }: any) => <Text style={[t.link, { fontSize: 13, color: hovered ? web.linkStrong : web.link }]}>{action.label}</Text>}
          </Pressable>
        ) : null}
      </View>
      <View>
        <Input
          ref={ref}
          label={label}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!shown}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          editable={!disabled}
          invalid={!!error || invalid}
          returnKeyType={returnKeyType}
          onSubmitEditing={(e) => onSubmit?.(e.nativeEvent.text)}
          style={styles.passwordInput}
        />
        <Pressable
          onPress={() => setShown((s) => !s)}
          accessibilityRole="button"
          accessibilityLabel={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          {...({ 'aria-pressed': shown } as object)}
          style={styles.showButton}
        >
          <Text style={styles.showLabel}>{shown ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      {children}
      {error ? (
        <Text role="alert" style={[t.meta, t.neg]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={t.meta}>{hint}</Text>
      ) : null}
    </View>
  );
});

/** Props every email input on these pages shares. */
export const emailInputProps: TextInputProps = {
  inputMode: 'email',
  keyboardType: 'email-address',
  autoComplete: 'email',
  autoCapitalize: 'none',
  autoCorrect: false,
  spellCheck: false,
};

// ─── Apple and Google ───────────────────────────────────────────

/** True when this build can sign in with Apple or Google in a browser. */
export function socialSignInAvailable(): boolean {
  return appleSignInSupported() || GOOGLE_CLIENT_IDS.webClientId !== '';
}

/**
 * "Continue with Apple / Google" and the "or use your email" rule beneath them. Renders
 * nothing when neither is set up for the web, so a form never offers a button that cannot work.
 */
export function SocialSignIn({
  ruleLabel,
  busy,
  setBusy,
  onError,
}: {
  ruleLabel: string;
  /** True while any sign-in on the page is in flight: blocks a second one. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const [which, setWhich] = useState<'apple' | 'google' | null>(null);
  const googleReady = GOOGLE_CLIENT_IDS.webClientId !== '';
  const appleReady = appleSignInSupported();

  const [googleRequest, googleResponse, promptGoogleAsync] = Google.useIdTokenAuthRequest({
    ...GOOGLE_CLIENT_IDS,
    selectAccount: true,
  });

  const finish = async (provider: 'apple' | 'google', attempt: () => Promise<AuthOutcome | null>) => {
    const name = provider === 'apple' ? 'Apple' : 'Google';
    onError(null);
    setWhich(provider);
    setBusy(true);
    try {
      const outcome = await attempt();
      if (!outcome) return;
      if (outcome.ok) router.replace(outcome.next as NextRoute as Href);
      else onError(`Signing in with ${name} did not work. Try again, or use your email.`);
    } catch (err: any) {
      // Closing the provider's window is not an error.
      if (err?.code !== APPLE_CANCELED) onError(`Signing in with ${name} did not work. Try again, or use your email.`);
    } finally {
      setBusy(false);
      setWhich(null);
    }
  };

  useEffect(() => {
    if (googleResponse?.type !== 'success') return;
    const idToken = googleResponse.params.id_token;
    // Google's answer arrives through the hook, so this is where the sign-in has to start.
    // It runs once per answer; `finish` is rebuilt on every render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void finish('google', () => signInWithGoogleToken(idToken));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleResponse]);

  const apple = () =>
    finish('apple', async () => {
      if (!(await isAppleSignInAvailable())) {
        onError('Sign in with Apple is not available in this browser.');
        return null;
      }
      return signInWithAppleCredential(await signInWithApple());
    });

  if (!googleReady && !appleReady) return null;

  return (
    <View>
      <View style={{ gap: 10 }}>
        {appleReady ? (
          <Button label="Continue with Apple" icon="logo-apple" variant="secondary" block onPress={apple} loading={which === 'apple'} disabled={busy && which !== 'apple'} />
        ) : null}
        {googleReady ? (
          <Button
            label="Continue with Google"
            icon="logo-google"
            variant="secondary"
            block
            onPress={() => {
              onError(null);
              void promptGoogleAsync();
            }}
            loading={which === 'google'}
            disabled={!googleRequest || (busy && which !== 'google')}
          />
        ) : null}
      </View>
      <View style={styles.rule}>
        <View style={styles.ruleLine} />
        <Text style={t.meta}>{ruleLabel}</Text>
        <View style={styles.ruleLine} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  scrollContent: { flexGrow: 1 },
  row: { flexGrow: 1, flexDirection: 'row', alignItems: 'stretch' },
  stack: { flexGrow: 1 },

  panel: { flexGrow: 1, flexShrink: 1, flexBasis: 420, minWidth: 0, paddingVertical: 40, paddingHorizontal: 48, backgroundColor: side.bg, gap: 32 },
  panelSpacer: { flexGrow: 1 },
  panelHeadline: { color: side.textStrong, fontFamily: DISPLAY_FONT, fontSize: 38, lineHeight: 44, fontWeight: '600', letterSpacing: -0.38, maxWidth: 460 },
  panelLead: { color: side.text, fontSize: 16, lineHeight: 24, marginTop: 14, maxWidth: 440 },
  panelNote: { color: side.muted, fontSize: 13, lineHeight: 18 },

  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 28, height: 28, borderRadius: 8, backgroundColor: side.brand, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontFamily: DISPLAY_FONT, fontSize: 20, lineHeight: 26, fontWeight: '600' },

  sample: { width: '100%', padding: 22, backgroundColor: PANEL.card, borderWidth: 1, borderColor: PANEL.cardLine, borderRadius: 16 },
  sampleTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' },
  sampleLabel: { color: side.text, fontSize: 14, lineHeight: 20 },
  sampleStatus: { color: PANEL.onTrack, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  sampleFigure: { color: side.textStrong, fontFamily: DISPLAY_FONT, fontSize: 40, lineHeight: 50, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sampleBar: { flexDirection: 'row', gap: 3, height: 12, marginTop: 10 },
  sampleSeg: { flexBasis: 0, flexShrink: 1, borderRadius: 4 },
  // Bills still due have not been paid yet, so that part is outlined, not filled.
  sampleSegDue: { backgroundColor: PANEL.due, borderWidth: 1, borderStyle: 'dashed', borderColor: side.muted },
  sampleCaption: { color: side.muted, fontSize: 13, lineHeight: 18, marginTop: 10 },

  compactHeader: { paddingHorizontal: 24, paddingTop: 12 },
  compactBrand: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  main: { flexGrow: 1, flexShrink: 1, flexBasis: 480, minWidth: 0, paddingVertical: 40, paddingHorizontal: 32, alignItems: 'center', justifyContent: 'center' },
  mainNarrow: { flexGrow: 1, paddingTop: 12, paddingHorizontal: 24, paddingBottom: 28, alignItems: 'center' },
  column: { width: '100%', maxWidth: 400 },

  title: { fontSize: 32, lineHeight: 38, letterSpacing: -0.32 },
  titleNarrow: { fontSize: 30, lineHeight: 36, letterSpacing: -0.3 },
  titleSub: { color: web.muted, fontSize: 15, lineHeight: 22 },

  authLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  authLinkText: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  links: { marginTop: 24, paddingTop: 12, borderTopWidth: 1, borderTopColor: web.border },

  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  // Room on the right for the Show / Hide control.
  passwordInput: { paddingRight: 72 },
  showButton: { position: 'absolute', top: 0, right: 4, bottom: 0, minWidth: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  showLabel: { color: web.linkStrong, fontSize: 14, fontWeight: '600' },

  rule: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 22 },
  ruleLine: { flex: 1, height: 1, backgroundColor: web.border },
});
