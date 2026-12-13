// app/settings/account.tsx
//
// Account screen for phones and narrow browser windows: edit profile, change password, delete
// account. A wide browser window shows the same forms inside the settings page instead.
import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import GradientBackground from '@/components/GradientBackground';
import { BackButton } from '@/components/BackButton';
import AccountForms from '@/components/AccountForms';
import { api } from '@/utils/apiClient';
import { signOut } from '@/utils/session';
import { colors, displayFont, spacing } from '@/utils/design-system';

export default function AccountScreen() {
  const router = useRouter();

  return (
    <GradientBackground>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <BackButton fallback="/(tabs)/settings" />
          <Text style={styles.headerTitle}>Account</Text>
          <View style={styles.headerSpacer} />
        </View>
        <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <AccountForms
              onDeleted={async () => {
                await signOut(api.getBaseUrl());
                router.replace('/login');
              }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { color: colors.text, fontSize: 18, fontWeight: '600', fontFamily: displayFont },
  headerSpacer: { width: 40 },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
