// components/web/WebGoals.tsx
//
// The goals page of the wide-screen web layout: savings goals with their progress, and debts
// with what is left to pay. Adding and changing them happens on their own pages.
import React, { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '@/utils/apiClient';
import { web } from '@/utils/webLayout';
import { formatDay, formatMoney } from './format';
import { Button, CardState, Page, Tile, ui } from './ui';

type Goal = { id: string; name: string; target_amount: number; current_amount: number; target_date?: string; is_shared?: boolean };
type Debt = { id: string; name: string; balance: number; original_balance?: number; apr?: number; min_payment?: number; is_shared?: boolean };

/** The rest of the money pages, which keep their own layout. */
const MORE = [
  { label: 'Plans', href: '/plans' },
  { label: 'Priorities', href: '/priorities' },
  { label: 'Payoff calculator', href: '/payoff-calculator' },
  { label: 'Properties', href: '/properties' },
  { label: 'Investments', href: '/investments' },
  { label: 'Insights', href: '/insights' },
  { label: 'Spending alerts', href: '/spending-alerts' },
  { label: 'Activity', href: '/activity-feed' },
];

/** Share of a goal reached, or of a debt paid off: 0 to 1. */
export function progress(done: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, done / total));
}

export default function WebGoals() {
  const router = useRouter();
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const [g, d] = await Promise.all([
        api.get<Goal[]>('/auth/savings-goals', { user_id: userId }),
        api.get<Debt[]>('/auth/debts', { user_id: userId }),
      ]);
      setGoals(Array.isArray(g) ? g : []);
      setDebts(Array.isArray(d) ? d : []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const saved = (goals || []).reduce((s, g) => s + (g.current_amount || 0), 0);
  const target = (goals || []).reduce((s, g) => s + (g.target_amount || 0), 0);
  const owed = debts.reduce((s, d) => s + (d.balance || 0), 0);

  return (
    <Page
      title="Goals"
      subtitle="What you are saving toward and paying down"
    >
      <View style={ui.tiles}>
        <Tile label="Saved toward goals" value={formatMoney(saved)} color={saved > 0 ? web.positive : undefined} />
        <Tile label="Goal targets" value={formatMoney(target)} />
        <Tile label="Debt left" value={formatMoney(owed)} color={owed > 0 ? web.negative : undefined} />
      </View>

      {failed && !goals ? (
        <View style={ui.card}>
          <CardState title="Couldn't load goals" body="Check your connection and try again." actionLabel="Try again" onAction={load} />
        </View>
      ) : !goals ? (
        <View style={ui.card}>
          <CardState loading />
        </View>
      ) : (
        <>
          <View style={ui.card} accessibilityRole={'table' as any}>
            <View style={ui.cardHeader}>
              <Text style={ui.h2}>Savings goals</Text>
              <Pressable onPress={() => router.push('/savings')} accessibilityRole="link">
                <Text style={ui.link}>Add or change</Text>
              </Pressable>
            </View>
            {goals.length === 0 ? (
              <CardState title="Set your first goal" body="A trip, a deposit, an emergency fund: give it a target and a date." actionLabel="Add a goal" onAction={() => router.push('/savings')} />
            ) : (
              goals.map((g) => {
                const p = progress(g.current_amount || 0, g.target_amount || 0);
                return (
                  <View key={g.id} style={ui.tr}>
                    <View style={{ flex: 2, minWidth: 0 }}>
                      <Text style={ui.td} numberOfLines={1}>
                        {g.name}
                      </Text>
                      <Text style={ui.tag}>{[g.target_date ? `By ${formatDay(g.target_date)}` : null, g.is_shared ? 'Shared' : null].filter(Boolean).join(' · ') || ' '}</Text>
                    </View>
                    <View style={{ flex: 2 }}>
                      <View style={ui.track} accessibilityLabel={`${Math.round(p * 100)}% saved`}>
                        <View style={[ui.fill, { width: `${Math.round(p * 100)}%`, backgroundColor: web.accent }]} />
                      </View>
                    </View>
                    <Text style={[ui.td, ui.num, { width: 200 }]}>
                      {formatMoney(g.current_amount || 0, { cents: false })} of {formatMoney(g.target_amount || 0, { cents: false })}
                    </Text>
                    <Text style={[ui.td, ui.num, ui.dim, { width: 60 }]}>{Math.round(p * 100)}%</Text>
                  </View>
                );
              })
            )}
          </View>

          <View style={ui.card} accessibilityRole={'table' as any}>
            <View style={ui.cardHeader}>
              <Text style={ui.h2}>Debts</Text>
              <Pressable onPress={() => router.push('/debts')} accessibilityRole="link">
                <Text style={ui.link}>Add or change</Text>
              </Pressable>
            </View>
            {debts.length === 0 ? (
              <CardState title="No debts listed" body="Add a card or a loan to track paying it down." actionLabel="Add a debt" onAction={() => router.push('/debts')} />
            ) : (
              debts.map((d) => {
                const original = d.original_balance && d.original_balance > 0 ? d.original_balance : 0;
                const p = original ? progress(original - (d.balance || 0), original) : 0;
                return (
                  <View key={d.id} style={ui.tr}>
                    <View style={{ flex: 2, minWidth: 0 }}>
                      <Text style={ui.td} numberOfLines={1}>
                        {d.name}
                      </Text>
                      <Text style={ui.tag}>
                        {[d.apr ? `${d.apr}% APR` : null, d.min_payment ? `${formatMoney(d.min_payment, { cents: false })} minimum` : null, d.is_shared ? 'Shared' : null]
                          .filter(Boolean)
                          .join(' · ') || ' '}
                      </Text>
                    </View>
                    <View style={{ flex: 2 }}>
                      {original ? (
                        <View style={ui.track} accessibilityLabel={`${Math.round(p * 100)}% paid off`}>
                          <View style={[ui.fill, { width: `${Math.round(p * 100)}%`, backgroundColor: web.positive }]} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={[ui.td, ui.num, { width: 200 }]}>{formatMoney(d.balance || 0)} left</Text>
                    <Text style={[ui.td, ui.num, ui.dim, { width: 60 }]}>{original ? `${Math.round(p * 100)}%` : ''}</Text>
                  </View>
                );
              })
            )}
          </View>

          <View style={ui.card}>
            <View style={ui.cardHeader}>
              <Text style={ui.h2}>More</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
              {MORE.map((m) => (
                <Button key={m.href} label={m.label} onPress={() => router.push(m.href as any)} />
              ))}
            </View>
          </View>
        </>
      )}
    </Page>
  );
}
