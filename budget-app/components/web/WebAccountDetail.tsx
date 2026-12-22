// components/web/WebAccountDetail.tsx
//
// One account of the web app, addressed as /accounts?account=<id>: its balance, what the bank
// says about it, and the state of its connection. The API does not record which account a
// transaction came from, so the page says that activity by account is not available yet.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CONTENT_READING_WIDTH, web } from '@/utils/webLayout';
import { connections, groupOf, signedBalance, typeLabel, type Connection } from './accountsModel';
import { formatDay, formatMoney } from './format';
import { memberFirstName, useHousehold } from './household';
import { Banner, Button, Card, Columns, EmptyState, H2, InlineError, Page, PageHeader, SkeletonCard, StatusTag, TextLink, col, t, useNarrow } from './ui';
import { useAccounts } from './useAccounts';
import { SyncStatus, heldAt } from './WebAccounts';

export default function WebAccountDetail({ accountId }: { accountId: string }) {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const { accounts, links, error, syncing, syncError, reload, sync } = useAccounts();

  const toAccounts = () => router.push('/accounts');
  const account = accounts?.find((a) => String(a.id) === String(accountId)) ?? null;
  const bank = account ? (connections(links, accounts ?? []).find((c) => c.accounts.some((a) => a.id === account.id)) ?? null) : null;
  const crumbs = [{ label: 'Accounts', onPress: toAccounts }, { label: account?.name ?? 'Account' }];

  if (!account) {
    return (
      <Page maxWidth={CONTENT_READING_WIDTH}>
        <PageHeader title="Account" breadcrumb={crumbs} />
        {accounts === null ? (
          <Columns>
            <SkeletonCard rows={3} style={col(3, 540)} />
            <SkeletonCard rows={4} style={col(1, 290)} />
          </Columns>
        ) : error ? (
          <Card>
            <InlineError message="This account could not be loaded. Check your connection and try again." onRetry={reload} />
          </Card>
        ) : (
          <Card>
            <EmptyState
              title="This account is not here"
              body="It may have been disconnected, or the link to it is out of date. All of your accounts are on the Accounts page."
              action="Go to Accounts"
              onAction={toAccounts}
            />
          </Card>
        )}
      </Page>
    );
  }

  const isDebt = groupOf(account) === 'debts';
  const balance = signedBalance(account);
  const owed = balance < 0;
  const broken = !!bank?.broken;
  const owner = household.isCouple && account.user_id != null ? memberFirstName(household, account.user_id) : null;
  const status = <SyncStatus times={[account.updated_at]} syncing={syncing} onSync={sync} />;

  return (
    <Page maxWidth={CONTENT_READING_WIDTH}>
      <PageHeader title={account.name} sub={heldAt(account) || undefined} breadcrumb={crumbs}>
        {narrow ? null : status}
        <Button label="Add transaction" icon="add" onPress={() => router.push('/add-transaction')} />
      </PageHeader>
      {narrow ? status : null}

      {syncError ? <InlineError message="The bank could not be reached, so the balance was not updated. It is shown as last read." onRetry={sync} /> : null}
      {error ? <InlineError message="This account could not be refreshed. This is the balance from the last time it loaded." onRetry={reload} /> : null}
      {bank && broken ? (
        <Banner
          tone="warn"
          icon="alert-circle-outline"
          title={bank.revoked ? `${bank.name} is no longer connected` : `${bank.name} needs you to sign in again`}
          body={account.updated_at ? `This balance was last updated ${formatDay(account.updated_at)}.` : 'This balance is not updating.'}
          action={bank.revoked ? 'Link again' : 'Reconnect'}
          onAction={() => router.push(bank.revoked ? '/link-account' : '/linked-accounts')}
        />
      ) : null}

      <Columns style={{ alignItems: 'flex-start' }}>
        <View style={[col(3, 540), { gap: narrow ? 16 : 20 }]}>
          <Card pad={narrow ? 20 : 24} style={styles.balanceCard}>
            <View style={{ flexShrink: 1 }}>
              {/* "owed" in words: the minus and the colour are not the only cue. */}
              <Text style={[t.body2, t.medium]}>{owed ? 'Balance owed' : 'Balance'}</Text>
              <Text style={[t.hero, styles.balance, owed && t.neg]} numberOfLines={1} adjustsFontSizeToFit>
                {formatMoney(balance)}
              </Text>
              {account.updated_at ? <Text style={[t.meta, broken && t.warn]}>Last updated {formatDay(account.updated_at)}</Text> : null}
            </View>
            {account.available_balance != null ? (
              <View>
                <Text style={t.meta}>{account.type === 'credit' ? 'Credit available' : 'Available'}</Text>
                <Text style={[t.body, t.strong, t.num]}>{formatMoney(account.available_balance)}</Text>
              </View>
            ) : null}
          </Card>

          <Card>
            <View style={styles.activityHead}>
              <H2>Activity</H2>
              <TextLink label="Open in Transactions" onPress={() => router.push('/transaction/list')} />
            </View>
            <Text style={[t.body, t.strong, { marginTop: 8 }]}>Activity by account is not available yet</Text>
            <Text style={[t.body2, { marginTop: 4, maxWidth: 620 }]}>
              Transactions are not yet recorded against the account they came from, so they cannot be listed here. Every transaction from every
              account is on the Transactions page.
            </Text>
          </Card>
        </View>

        <View style={[col(1, 290), { gap: narrow ? 16 : 20 }]}>
          <Card style={{ paddingBottom: 10 }}>
            <H2 style={{ marginBottom: 8 }}>Details</H2>
            <Detail label="Type" value={typeLabel(account)} />
            <Detail label="Counts as" value={isDebt ? 'A debt' : 'An asset'} />
            {account.institution_name ? <Detail label="Institution" value={account.institution_name} /> : null}
            {account.official_name && account.official_name !== account.name ? <Detail label="Name at the bank" value={account.official_name} /> : null}
            {account.mask ? <Detail label="Account number" value={`ending ${account.mask}`} /> : null}
            {account.iso_currency_code ? <Detail label="Currency" value={account.iso_currency_code} /> : null}
            {owner ? <Detail label="Linked by" value={owner} /> : null}
          </Card>

          {bank ? <ConnectionCard bank={bank} onManage={() => router.push('/linked-accounts')} /> : null}
        </View>
      </Columns>
    </Page>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <Text style={t.muted}>{label}</Text>
      <Text style={[t.body, t.strong, t.right, { flexShrink: 1 }]}>{value}</Text>
    </View>
  );
}

function ConnectionCard({ bank, onManage }: { bank: Connection; onManage: () => void }) {
  return (
    <Card style={{ paddingBottom: 10 }}>
      <H2 style={{ marginBottom: 10 }}>Connection</H2>
      <StatusTag
        tone={bank.broken ? 'warn' : 'pos'}
        icon={bank.broken ? 'alert-circle-outline' : 'checkmark-circle-outline'}
        label={bank.revoked ? 'Disconnected' : bank.broken ? 'Sign in again' : 'Connected'}
      />
      <Text style={[t.body2, { marginTop: 8 }]}>
        {bank.revoked
          ? `Access to ${bank.name} was withdrawn. Link the bank again to bring the balance up to date.`
          : bank.broken
            ? `${bank.name} has stopped sending updates until you sign in to it again.`
            : `${bank.name} sends this balance. ${bank.accounts.length === 1 ? 'It is the only account' : `${bank.accounts.length} accounts come`} from this connection.`}
      </Text>
      <View style={styles.cardLink}>
        <TextLink label="Manage connections" onPress={onManage} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  balanceCard: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 },
  balance: { fontSize: 40, lineHeight: 46 },
  activityHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: web.line },
  cardLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
