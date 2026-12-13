// components/AccountForms.tsx
//
// The signed-in user's own account: edit the name and email, change the password, delete the
// account. Used by the Account section of the wide web settings page and by the Account screen
// on phones and in narrow browser windows.
//
// An account made with Google or Apple has no password: its email is fixed, the password card
// says so, and deleting it is confirmed by typing DELETE alone.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from '@/utils/apiClient';
import { colors, isPaper, onPrimary, radius, spacing } from '@/utils/design-system';
import { SESSION_KEY } from '@/utils/session';

type Account = {
  id: string;
  email: string;
  full_name: string;
  auth_provider: string;
  has_password: boolean;
};

type Notice = { kind: 'ok' | 'error'; text: string } | null;

const PROVIDER_NAMES: Record<string, string> = { google: 'Google', apple: 'Apple' };
const MIN_PASSWORD = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function messageFrom(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message.trim();
  return fallback;
}

/** Keep the name and email stored on this device in step with the account. */
async function updateStoredUser(account: Account) {
  const json = await AsyncStorage.getItem(SESSION_KEY);
  if (!json) return;
  const stored = JSON.parse(json);
  await AsyncStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ ...stored, full_name: account.full_name, email: account.email }),
  );
}

function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textDark}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={[styles.input, input.editable === false && styles.inputFixed]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

function Button({
  label,
  onPress,
  busy,
  danger,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      style={({ pressed }) => [styles.button, danger && styles.buttonDanger, (pressed || busy) && styles.buttonPressed]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={danger ? colors.error : onPrimary} />
      ) : (
        <Text style={[styles.buttonText, danger && styles.buttonTextDanger]}>{label}</Text>
      )}
    </Pressable>
  );
}

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={[styles.notice, notice.kind === 'error' ? styles.noticeError : styles.noticeOk]}
    >
      {notice.text}
    </Text>
  );
}

export type AccountFormsProps = {
  /** Called after the name or email was saved, with the new values. */
  onProfileSaved?: (profile: { full_name: string; email: string }) => void;
  /** Called after the account was deleted on the server; the caller signs out and leaves. */
  onDeleted: () => void | Promise<void>;
};

export default function AccountForms({ onProfileSaved, onDeleted }: AccountFormsProps) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loadError, setLoadError] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<Notice>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<Notice>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<Notice>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Account>('/auth/account');
      setAccount(data);
      setName(data.full_name);
      setEmail(data.email);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loadError) {
    return (
      <View style={styles.card}>
        <Text style={styles.body}>{"Couldn't load your account."}</Text>
        <View style={styles.actions}>
          <Button label="Try again" onPress={load} />
        </View>
      </View>
    );
  }
  if (!account) {
    return (
      <View style={[styles.card, styles.loading]}>
        <ActivityIndicator color={colors.primary2} />
      </View>
    );
  }

  const provider = PROVIDER_NAMES[account.auth_provider] ?? 'another provider';
  const emailChanged = email.trim().toLowerCase() !== account.email.toLowerCase();

  const saveProfile = async () => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setProfileNotice({ kind: 'error', text: 'Enter your name.' });
      return;
    }
    if (emailChanged && !EMAIL_PATTERN.test(trimmedEmail)) {
      setProfileNotice({ kind: 'error', text: 'Enter a valid email address.' });
      return;
    }
    if (emailChanged && !emailPassword) {
      setProfileNotice({ kind: 'error', text: 'Enter your password to change your email.' });
      return;
    }
    setProfileBusy(true);
    setProfileNotice(null);
    try {
      const body: Record<string, string> = { full_name: trimmedName };
      if (emailChanged) {
        body.email = trimmedEmail;
        body.current_password = emailPassword;
      }
      const saved = await api.patch<Account>('/auth/account', body);
      setAccount(saved);
      setName(saved.full_name);
      setEmail(saved.email);
      setEmailPassword('');
      await updateStoredUser(saved);
      onProfileSaved?.({ full_name: saved.full_name, email: saved.email });
      setProfileNotice({ kind: 'ok', text: 'Changes saved' });
    } catch (e) {
      setProfileNotice({ kind: 'error', text: messageFrom(e, "Couldn't save your changes. Try again.") });
    } finally {
      setProfileBusy(false);
    }
  };

  const changePassword = async () => {
    if (!currentPassword) {
      setPasswordNotice({ kind: 'error', text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < MIN_PASSWORD) {
      setPasswordNotice({ kind: 'error', text: `Use at least ${MIN_PASSWORD} characters.` });
      return;
    }
    if (newPassword !== repeatPassword) {
      setPasswordNotice({ kind: 'error', text: "The new passwords don't match." });
      return;
    }
    setPasswordBusy(true);
    setPasswordNotice(null);
    try {
      await api.post('/auth/account/password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setRepeatPassword('');
      setPasswordNotice({ kind: 'ok', text: 'Password changed' });
    } catch (e) {
      setPasswordNotice({ kind: 'error', text: messageFrom(e, "Couldn't change your password. Try again.") });
    } finally {
      setPasswordBusy(false);
    }
  };

  const deleteAccount = async () => {
    if (deleteConfirm.trim() !== 'DELETE') {
      setDeleteNotice({ kind: 'error', text: 'Type DELETE in capitals to confirm.' });
      return;
    }
    if (account.has_password && !deletePassword) {
      setDeleteNotice({ kind: 'error', text: 'Enter your password.' });
      return;
    }
    setDeleteBusy(true);
    setDeleteNotice(null);
    try {
      await api.post('/auth/account/delete', { confirm: 'DELETE', password: deletePassword });
    } catch (e) {
      setDeleteNotice({ kind: 'error', text: messageFrom(e, "Couldn't delete your account. Try again.") });
      setDeleteBusy(false);
      return;
    }
    await onDeleted();
  };

  return (
    <View style={styles.stack}>
      <View style={styles.card}>
        <Text style={styles.title}>Profile</Text>
        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          editable={account.has_password}
          keyboardType="email-address"
          autoComplete="email"
          hint={account.has_password ? undefined : `You sign in with ${provider}, so your email is managed there.`}
        />
        {emailChanged && account.has_password ? (
          <Field
            label="Current password"
            value={emailPassword}
            onChangeText={setEmailPassword}
            secureTextEntry
            autoComplete="current-password"
            hint="Needed to change your email."
          />
        ) : null}
        <NoticeLine notice={profileNotice} />
        <View style={styles.actions}>
          <Button label="Save changes" onPress={saveProfile} busy={profileBusy} />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Password</Text>
        {account.has_password ? (
          <>
            <Field
              label="Current password"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              autoComplete="current-password"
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
            />
            <NoticeLine notice={passwordNotice} />
            <View style={styles.actions}>
              <Button label="Change password" onPress={changePassword} busy={passwordBusy} />
            </View>
          </>
        ) : (
          <Text style={styles.body}>You sign in with {provider}, so this account has no password.</Text>
        )}
      </View>

      <View style={[styles.card, styles.cardDanger]}>
        <Text style={styles.title}>Delete account</Text>
        <Text style={styles.body}>
          Deletes your account and everything you added: transactions, budgets, bills, goals, bank
          connections and advisor conversations. If you share a household, your partner keeps their own
          data. This can{"'"}t be undone.
        </Text>
        {deleteOpen ? (
          <>
            <Field
              label="Type DELETE to confirm"
              value={deleteConfirm}
              onChangeText={setDeleteConfirm}
              autoCapitalize="characters"
              placeholder="DELETE"
            />
            {account.has_password ? (
              <Field
                label="Password"
                value={deletePassword}
                onChangeText={setDeletePassword}
                secureTextEntry
                autoComplete="current-password"
              />
            ) : null}
            <NoticeLine notice={deleteNotice} />
            <View style={styles.actions}>
              <Pressable
                onPress={() => {
                  setDeleteOpen(false);
                  setDeleteConfirm('');
                  setDeletePassword('');
                  setDeleteNotice(null);
                }}
                accessibilityRole="button"
                style={styles.quietButton}
              >
                <Text style={styles.quietButtonText}>Cancel</Text>
              </Pressable>
              <Button label="Delete my account" onPress={deleteAccount} busy={deleteBusy} danger />
            </View>
          </>
        ) : (
          <View style={styles.actions}>
            <Button label="Delete account" onPress={() => setDeleteOpen(true)} danger />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  card: {
    backgroundColor: isPaper ? colors.surface : colors.glassLight,
    borderWidth: 1,
    borderColor: isPaper ? colors.border : colors.borderGlass,
    borderRadius: radius.lg,
    padding: spacing.lg + 4,
    gap: spacing.md,
  },
  cardDanger: { borderColor: `${colors.error}55` },
  loading: { alignItems: 'center', paddingVertical: spacing.xxl },
  title: { color: colors.text, fontSize: 16, fontWeight: '600' },
  body: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  field: { gap: 6 },
  label: { color: colors.textMuted, fontSize: 13, fontWeight: '500' },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 15,
    backgroundColor: isPaper ? colors.surface : colors.glassMedium,
  },
  inputFixed: { color: colors.textMuted, backgroundColor: isPaper ? colors.surface2 : colors.glassLight },
  hint: { color: colors.textMuted, fontSize: 12 },
  notice: { fontSize: 13 },
  noticeOk: { color: colors.success },
  noticeError: { color: colors.error },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.md, marginTop: 2 },
  button: {
    minHeight: 44,
    minWidth: 120,
    paddingHorizontal: spacing.lg + 2,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDanger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.error },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: onPrimary, fontSize: 14, fontWeight: '600' },
  buttonTextDanger: { color: colors.error },
  quietButton: { minHeight: 44, paddingHorizontal: spacing.md, justifyContent: 'center' },
  quietButtonText: { color: colors.textMuted, fontSize: 14, fontWeight: '500' },
});
