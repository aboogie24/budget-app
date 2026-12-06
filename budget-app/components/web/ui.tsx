// components/web/ui.tsx
//
// Shared pieces of the wide-screen web pages: the page frame, cards, tiles, buttons and table styles.
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { web } from '@/utils/webLayout';

export function Page({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <ScrollView style={ui.scroll} contentContainerStyle={ui.content}>
      <View style={ui.headerRow}>
        <View style={{ flexShrink: 1 }}>
          <Text style={ui.h1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={ui.muted}>{subtitle}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </ScrollView>
  );
}

export function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={ui.tile}>
      <Text style={ui.label}>{label}</Text>
      <Text style={[ui.tileValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

export function Button({ label, onPress, kind = 'secondary', disabled }: { label: string; onPress: () => void; kind?: 'primary' | 'secondary'; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ hovered }: any) => [kind === 'primary' ? ui.primary : ui.secondary, hovered && { opacity: 0.9 }, disabled && { opacity: 0.6 }]}
    >
      <Text style={kind === 'primary' ? ui.primaryText : ui.secondaryText}>{label}</Text>
    </Pressable>
  );
}

/** What a card shows instead of its rows: loading, a failure with a retry, or an invitation to start. */
export function CardState({ loading, title, body, actionLabel, onAction }: { loading?: boolean; title?: string; body?: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={ui.state}>
      {loading ? <ActivityIndicator color={web.accent} /> : null}
      {title ? <Text style={ui.stateTitle}>{title}</Text> : null}
      {body ? <Text style={[ui.muted, { textAlign: 'center' }]}>{body}</Text> : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

export const ui = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  content: { padding: 28, gap: 16, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 },
  h1: { color: web.text, fontSize: 24, fontWeight: '600' },
  h2: { color: web.text, fontSize: 16, fontWeight: '600' },
  muted: { color: web.textMuted, fontSize: 14 },
  label: { color: web.textMuted, fontSize: 13 },
  tiles: { flexDirection: 'row', gap: 16 },
  tile: { flex: 1, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, padding: 16 },
  tileValue: { color: web.text, fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 4 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 8 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
  state: { alignItems: 'center', gap: 8, paddingVertical: 44 },
  stateTitle: { color: web.text, fontSize: 16, fontWeight: '600' },
  primary: { backgroundColor: web.accent, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '500' },
  secondary: { borderWidth: 1, borderColor: web.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: web.surfaceRaised },
  secondaryText: { color: web.text, fontSize: 14, fontWeight: '500' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 12, paddingHorizontal: 4, gap: 16 },
  thead: { borderTopWidth: 0, paddingVertical: 10 },
  trHover: { backgroundColor: web.surfaceRaised },
  th: { color: web.textMuted, fontSize: 12 },
  td: { color: web.text, fontSize: 14 },
  num: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  dim: { color: web.textMuted },
  tag: { color: web.textMuted, fontSize: 12, marginTop: 2 },
  link: { color: web.accent, fontSize: 13 },
  dangerLink: { color: web.negative, fontSize: 13 },
  track: { height: 8, borderRadius: 4, backgroundColor: web.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  field: {
    color: web.text,
    fontSize: 14,
    borderWidth: 1,
    borderColor: web.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
    backgroundColor: web.bg,
    outlineStyle: 'none' as any,
  },
  fieldLabel: { color: web.textMuted, fontSize: 12, marginBottom: 4 },
  error: { color: web.negative, fontSize: 13 },
});
