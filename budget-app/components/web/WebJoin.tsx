// components/web/WebJoin.tsx
//
// "Your partner invited you": how joining a household works, for someone who is not signed in.
// An invite is tied to the email address it was sent to and is accepted after signing in, so
// this page explains the steps and leads to sign in / create account. It takes no code itself.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { web } from '@/utils/webLayout';
import { AuthLink, AuthShell, AuthTitle } from './WebAuth';
import { Button, H2, t } from './ui';

// How long an invite works. The API sets it (CreateHouseholdInvite in households_invites.go).
const INVITE_DAYS = 7;

const STEPS = [
  {
    title: 'Use the email address your partner invited',
    body: 'Create an account with it, or sign in if you already have one. The invite only works for that address.',
  },
  {
    title: 'Choose to join during setup',
    body: 'Your invite is listed there with your partner’s household. If it is not, paste the invite code your partner shared with you.',
  },
  {
    title: 'Decide what you share',
    body: 'You keep your own sign-in. Each of you chooses what the other sees.',
  },
];

export default function WebJoin() {
  const router = useRouter();
  return (
    <AuthShell>
      <AuthLink back label="Back to sign in" onPress={() => router.replace('/login')} />
      <View style={{ marginTop: 12 }}>
        <AuthTitle title="Join your partner" sub="Your invite is waiting for you inside CoupleFlow. Here is how to accept it." />
      </View>

      <View role="list" style={styles.steps}>
        {STEPS.map((step, i) => (
          <View key={step.title} role="listitem" style={styles.step}>
            <Text aria-hidden style={styles.stepNumber}>
              {i + 1}
            </Text>
            <View style={styles.stepText}>
              <H2 style={{ fontSize: 15 }}>{step.title}</H2>
              <Text style={t.body2}>{step.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <Button label="Create account" onPress={() => router.push('/register')} block />
        <Button label="Sign in" variant="secondary" onPress={() => router.push('/login')} block />
      </View>

      <Text style={[t.meta, { marginTop: 16 }]}>
        Invites last {INVITE_DAYS} days. If yours has expired, ask your partner to send a new one from their household settings. Already finished setup? Your
        pending invite is in your own household settings.
      </Text>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  steps: { marginTop: 24, padding: 16, gap: 16, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 14 },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNumber: { width: 28, height: 28, lineHeight: 28, borderRadius: 14, textAlign: 'center', backgroundColor: web.accentSoft, color: web.link, fontSize: 13, fontWeight: '700' },
  stepText: { flex: 1, minWidth: 0, gap: 2 },
  actions: { gap: 10, marginTop: 20 },
});
