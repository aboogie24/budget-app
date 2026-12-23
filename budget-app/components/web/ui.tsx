// components/web/ui.tsx
//
// The shared pieces of the web app's screens, as named in
// docs/design/specs/web-redesign-handoff.md (section 4): page frame, cards, buttons, segmented
// control, switch, status tag, budget bar, date chip, table and so on. Colours come from
// `web` (CSS variables), so everything here follows the light or dark scheme as it changes.
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DISPLAY_FONT, useIsNarrowWeb, web } from '@/utils/webLayout';
import { initials } from './format';

export type IconName = keyof typeof Ionicons.glyphMap;
export type Tone = 'pos' | 'neg' | 'warn' | 'accent' | 'neutral';

/** Props React Native's types do not list but react-native-web passes to the DOM. */
const dom = (props: Record<string, unknown>) => props as object;

/** True in a browser window narrower than the sidebar layout (the 390px mocks). */
export const useNarrow = useIsNarrowWeb;

// ─── Text ───────────────────────────────────────────────────────

export const t = StyleSheet.create({
  h1: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.28 },
  h1Narrow: { fontSize: 23, lineHeight: 28 },
  h2: { color: web.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { color: web.text, fontSize: 14, lineHeight: 20 },
  body2: { color: web.text2, fontSize: 14, lineHeight: 20 },
  muted: { color: web.muted, fontSize: 14, lineHeight: 20 },
  meta: { color: web.muted, fontSize: 13, lineHeight: 18 },
  micro: { color: web.muted, fontSize: 12, lineHeight: 16 },
  label: { color: web.muted, fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.9, textTransform: 'uppercase' },
  medium: { fontWeight: '500' },
  strong: { fontWeight: '600' },
  num: { fontVariant: ['tabular-nums'] },
  right: { textAlign: 'right' },
  figure: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 26, lineHeight: 32, fontWeight: '600', letterSpacing: -0.26, fontVariant: ['tabular-nums'] },
  hero: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 52, lineHeight: 58, fontWeight: '600', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  heroNarrow: { fontSize: 42, lineHeight: 48 },
  pos: { color: web.pos },
  neg: { color: web.neg },
  warn: { color: web.warn },
  link: { color: web.link, fontWeight: '600' },
});

export function H1({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const narrow = useNarrow();
  return (
    <Text role="heading" aria-level={1} style={[t.h1, narrow && t.h1Narrow, style]}>
      {children}
    </Text>
  );
}

export function H2({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <Text role="heading" aria-level={2} style={[t.h2, style]}>
      {children}
    </Text>
  );
}

// ─── Page frame ─────────────────────────────────────────────────

/**
 * A scrolling page: the page ground and the spec's padding. The column fills the window; pages
 * that are a single reading column pass `maxWidth` and are centred beyond it.
 */
export function Page({ children, maxWidth, gap }: { children: React.ReactNode; maxWidth?: number; gap?: number }) {
  const narrow = useNarrow();
  return (
    <ScrollView style={styles.page} contentContainerStyle={narrow ? styles.pagePadNarrow : styles.pagePad}>
      <View role="main" style={[styles.pageColumn, { maxWidth, gap: gap ?? (narrow ? 16 : 20) }]}>
        {children}
      </View>
    </ScrollView>
  );
}

/** Page title with a line beneath it and the page's actions to the right (they wrap under it when narrow). */
export function PageHeader({
  title,
  sub,
  breadcrumb,
  children,
}: {
  title: string;
  sub?: string;
  breadcrumb?: { label: string; onPress?: () => void }[];
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        {breadcrumb ? <Breadcrumb items={breadcrumb} /> : null}
        <H1>{title}</H1>
        {sub ? <Text style={[t.muted, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Breadcrumb({ items }: { items: { label: string; onPress?: () => void }[] }) {
  return (
    <View role="navigation" aria-label="Breadcrumb" style={styles.breadcrumb}>
      {items.map((item, i) => (
        <React.Fragment key={item.label}>
          {i > 0 ? (
            <Text aria-hidden style={t.meta}>
              /
            </Text>
          ) : null}
          {item.onPress ? (
            <Pressable onPress={item.onPress} accessibilityRole="link" style={styles.breadcrumbLink}>
              <Text style={[t.meta, t.link]}>{item.label}</Text>
            </Pressable>
          ) : (
            <Text style={t.meta} {...dom({ 'aria-current': 'page' })}>
              {item.label}
            </Text>
          )}
        </React.Fragment>
      ))}
    </View>
  );
}

/** A wrapping row of cards or columns. Give each child a `col(grow, basis)` style. */
export function Columns({ children, gap, style }: { children: React.ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  const narrow = useNarrow();
  return <View style={[styles.columns, { gap: gap ?? (narrow ? 16 : 20) }, style]}>{children}</View>;
}

/** `flex: <grow> 1 <basis>px` with `min-width: 0`: the column drops below when there is no room. */
export function col(grow: number, basis: number): ViewStyle {
  return { flexGrow: grow, flexShrink: 1, flexBasis: basis, minWidth: 0 };
}

/** A white card with a hairline border. No shadow: separation is by the border. */
export function Card({
  children,
  style,
  pad,
  label,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  pad?: number;
  /** Names the card for screen readers when it has no visible heading. */
  label?: string;
}) {
  const narrow = useNarrow();
  return (
    <View role={label ? 'region' : undefined} aria-label={label} style={[styles.card, narrow && styles.cardNarrow, pad != null && { padding: pad }, style]}>
      {children}
    </View>
  );
}

/** A card's heading with an optional link on the right and a caption beneath. */
export function CardHeader({ title, sub, action, onAction }: { title: string; sub?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ marginBottom: sub ? 12 : 10 }}>
      <View style={styles.cardHeader}>
        <H2 style={{ flexShrink: 1 }}>{title}</H2>
        {action && onAction ? <TextLink label={action} onPress={onAction} small /> : null}
      </View>
      {sub ? <Text style={[t.meta, { marginTop: 2 }]}>{sub}</Text> : null}
    </View>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

// ─── Buttons and links ──────────────────────────────────────────

type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'text' | 'destructive';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the width of the container. */
  block?: boolean;
  /** 36px high instead of 44px, for use inside rows and tables. */
  small?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, variant = 'primary', icon, loading, disabled, block, small, accessibilityLabel, style }: ButtonProps) {
  const off = disabled || loading;
  const fg = variant === 'primary' ? web.onAccent : variant === 'destructive' ? web.neg : variant === 'text' ? web.link : web.text;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={off || undefined}
      aria-busy={loading || undefined}
      style={({ hovered, pressed }: any) => [
        styles.button,
        small && styles.buttonSmall,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        (variant === 'text' || variant === 'destructive') && styles.buttonText,
        block && styles.buttonBlock,
        !off && (hovered || pressed) && (variant === 'primary' ? styles.buttonPrimaryHover : styles.buttonHover),
        disabled && styles.disabled,
        style,
      ]}
    >
      {/* The label keeps its place while loading, so the button does not change width. */}
      <View style={[styles.buttonInner, loading && { opacity: 0 }]}>
        {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
        <Text style={[styles.buttonLabel, { color: fg }]}>{label}</Text>
      </View>
      {loading ? <ActivityIndicator size="small" color={fg} style={StyleSheet.absoluteFill} /> : null}
    </Pressable>
  );
}

/** A link in running text or at the end of a row. */
export function TextLink({ label, onPress, small, tone, accessibilityLabel }: { label: string; onPress?: () => void; small?: boolean; tone?: 'neg'; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={accessibilityLabel} hitSlop={8}>
      {({ hovered }: any) => (
        <Text style={[t.link, { fontSize: small ? 13 : 14, color: tone === 'neg' ? web.neg : hovered ? web.linkStrong : web.link }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A 44px square button that shows only an icon. Always needs a label for screen readers. */
export function IconButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress?: () => void; color?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ hovered }: any) => [styles.iconButton, hovered && styles.buttonHover]}
    >
      <Ionicons name={icon} size={18} color={color ?? web.text2} />
    </Pressable>
  );
}

// ─── Segmented control and switch ───────────────────────────────

/** Two to four choices on a track; the chosen one sits on a raised surface. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** What the control chooses, for screen readers. */
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View role="group" aria-label={label} style={[styles.segmented, style]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            {...dom({ 'aria-pressed': active })}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** An on/off switch with its label and one line saying what it changes. */
export function Toggle({
  checked,
  onChange,
  label,
  detail,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  detail?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : () => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      style={[styles.toggleRow, disabled && styles.disabled]}
    >
      <View style={styles.toggleText}>
        <Text style={[t.body, t.medium]}>{label}</Text>
        {detail ? <Text style={t.meta}>{detail}</Text> : null}
      </View>
      <View style={[styles.switchTrack, checked && styles.switchTrackOn]}>
        <View style={[styles.switchKnob, checked && styles.switchKnobOn]} />
      </View>
    </Pressable>
  );
}

// ─── Status, bars, chips ────────────────────────────────────────

const TONE_GROUND: Record<Tone, string> = { pos: web.posSoft, neg: web.negSoft, warn: web.warnSoft, accent: web.accentSoft, neutral: web.surface2 };
const TONE_TEXT: Record<Tone, string> = { pos: web.pos, neg: web.neg, warn: web.warn, accent: web.link, neutral: web.text2 };

/** A pill that says a state in words (never by colour alone). */
export function StatusTag({ tone, label, icon }: { tone: Tone; label: string; icon?: IconName }) {
  return (
    <View style={[styles.tag, { backgroundColor: TONE_GROUND[tone] }, tone === 'neutral' && styles.tagNeutral]}>
      {icon ? <Ionicons name={icon} size={14} color={TONE_TEXT[tone]} /> : null}
      <Text style={[styles.tagLabel, { color: TONE_TEXT[tone] }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** The tone of a budget from how much of it is used: ink, warn from 90%, neg once over. */
export function budgetTone(pct: number): 'ok' | 'warn' | 'over' {
  if (pct > 100) return 'over';
  if (pct >= 90) return 'warn';
  return 'ok';
}

/**
 * An 8px progress bar with an optional 2px "today" marker.
 * `label` states the numbers for screen readers, since the bar itself says nothing to them.
 */
export function BudgetBar({ pct, todayPct, label, tone }: { pct: number; todayPct?: number; label: string; tone?: 'ok' | 'warn' | 'over' | 'accent' | 'pos' }) {
  const resolved = tone ?? budgetTone(pct);
  const fill =
    resolved === 'over' ? web.negFill : resolved === 'warn' ? web.warnFill : resolved === 'accent' ? web.accent : resolved === 'pos' ? web.posFill : web.ink;
  const width = Math.max(0, Math.min(100, pct));
  return (
    <View role="img" aria-label={label} style={styles.bar}>
      <View style={[styles.barFill, { width: `${width}%`, backgroundColor: fill }]} />
      {todayPct != null ? <View aria-hidden style={[styles.barToday, { left: `${Math.max(0, Math.min(100, todayPct))}%` }]} /> : null}
    </View>
  );
}

/** A 42px date tile. Paid is solid; due and expected income are dashed outlines. */
export function DateChip({ month, day, state = 'due' }: { month: string; day: string; state?: 'paid' | 'due' | 'income' }) {
  const paid = state === 'paid';
  return (
    <View
      aria-hidden
      style={[styles.dateChip, paid ? styles.dateChipPaid : state === 'income' ? styles.dateChipIncome : styles.dateChipDue]}
    >
      <Text style={[styles.dateChipMonth, paid && { color: web.onInk }, state === 'income' && { color: web.pos }]}>{month}</Text>
      <Text style={[styles.dateChipDay, paid && { color: web.onInk }]}>{day}</Text>
    </View>
  );
}

/** A person's initials in a circle. The label names the person for screen readers. */
export function Avatar({ name, size = 34 }: { name: string | null | undefined; size?: number }) {
  return (
    <View role="img" aria-label={name || 'Unknown'} style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={styles.avatarText}>{initials(name)}</Text>
    </View>
  );
}

/** A filter chip: pressed once to turn on, again to turn off. */
export function Chip({ label, active, onPress, dashed }: { label: string; active?: boolean; onPress?: () => void; dashed?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      {...dom({ 'aria-pressed': !!active })}
      style={({ hovered }: any) => [styles.chip, dashed && styles.chipDashed, active && styles.chipActive, hovered && !active && styles.buttonHover]}
    >
      <Text style={[styles.chipLabel, active && { color: web.link }, dashed && { color: web.warn }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A small square mark at the start of an attention row or a list item. */
export function Mark({ tone, icon, text }: { tone: Tone; icon?: IconName; text?: string }) {
  return (
    <View aria-hidden style={[styles.mark, { backgroundColor: TONE_GROUND[tone] }]}>
      {icon ? <Ionicons name={icon} size={16} color={TONE_TEXT[tone]} /> : <Text style={[styles.markText, { color: TONE_TEXT[tone] }]}>{text}</Text>}
    </View>
  );
}

/** One thing that needs attention, with the link to where it is fixed. */
export function AttentionRow({ tone, icon, mark, title, sub, action, onPress }: { tone: Tone; icon?: IconName; mark?: string; title: string; sub?: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.attentionRow}>
      <Mark tone={tone} icon={icon} text={mark} />
      <View style={styles.flexText}>
        <Text style={[t.body, t.strong]}>{title}</Text>
        {sub ? <Text style={t.meta}>{sub}</Text> : null}
        {action && onPress ? (
          <View style={{ alignSelf: 'flex-start', paddingTop: 8 }}>
            <TextLink label={action} onPress={onPress} small accessibilityLabel={`${action}: ${title}`} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A label, a figure and one line beneath, with an optional status tag. */
export function StatCard({ label, value, sub, tag, valueTone, style }: { label: string; value: string; sub?: string; tag?: { tone: Tone; label: string }; valueTone?: 'pos' | 'neg'; style?: StyleProp<ViewStyle> }) {
  return (
    <Card style={[{ gap: 4 }, style]} pad={18}>
      <View style={styles.statTop}>
        <Text style={[t.meta, t.medium, { flexShrink: 1 }]}>{label}</Text>
        {tag ? <StatusTag tone={tag.tone} label={tag.label} /> : null}
      </View>
      {/* Hero figures step down a size instead of wrapping. */}
      <Text style={[t.figure, valueTone === 'pos' && t.pos, valueTone === 'neg' && t.neg]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub ? <Text style={t.meta}>{sub}</Text> : null}
    </Card>
  );
}

// ─── Lists and tables ───────────────────────────────────────────

/** A row in a list inside a card: a hairline above it, and a hover ground when it can be opened. */
export function ListRow({
  children,
  onPress,
  first,
  label,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  first?: boolean;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  if (!onPress) return <View style={[styles.listRow, !first && styles.listRowRule, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={({ hovered }: any) => [styles.listRow, !first && styles.listRowRule, hovered && styles.listRowHover, style]}
    >
      {children}
    </Pressable>
  );
}

/**
 * A block that fills the width it is given and scrolls sideways only below `minWidth`.
 * A horizontal ScrollView sizes its content to the content's own width, so long text inside
 * would push the block wider than its card; measuring the frame and setting that width on the
 * content keeps it to the card and lets the text truncate instead.
 */
export function FitScroll({ children, minWidth = 640, style, ...rest }: ViewProps & { minWidth?: number }) {
  const [frame, setFrame] = useState(0);
  return (
    <ScrollView
      horizontal
      onLayout={(e) => setFrame(Math.floor(e.nativeEvent.layout.width))}
      showsHorizontalScrollIndicator={frame > 0 && frame < minWidth}
    >
      <View {...rest} style={[{ width: Math.max(minWidth, frame) }, style]}>
        {children}
      </View>
    </ScrollView>
  );
}

/**
 * A data table. React Native has no <table>, so the rows carry table roles instead; a table
 * wider than its card scrolls sideways inside the card (`minWidth`).
 */
export function Table({ children, label, minWidth = 640 }: { children: React.ReactNode; label: string; minWidth?: number }) {
  return (
    <FitScroll role="table" aria-label={label} minWidth={minWidth}>
      {children}
    </FitScroll>
  );
}

export function Tr({ children, head, onPress, label, style }: { children: React.ReactNode; head?: boolean; onPress?: () => void; label?: string; style?: StyleProp<ViewStyle> }) {
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        role="row"
        accessibilityLabel={label}
        tabIndex={0}
        style={({ hovered }: any) => [styles.tr, hovered && styles.listRowHover, style]}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View role="row" style={[styles.tr, head && styles.trHead, style]}>
      {children}
    </View>
  );
}

export function Th({ children, flex = 1, width, right }: { children?: React.ReactNode; flex?: number; width?: number; right?: boolean }) {
  return (
    <View role="columnheader" style={[styles.cell, width != null ? { width } : { flex }]}>
      <Text style={[t.label, right && t.right]}>{children}</Text>
    </View>
  );
}

export function Td({ children, flex = 1, width, right, style }: { children?: React.ReactNode; flex?: number; width?: number; right?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View role="cell" style={[styles.cell, width != null ? { width } : { flex }, right && { alignItems: 'flex-end' }, style]}>
      {typeof children === 'string' || typeof children === 'number' ? (
        <Text style={[t.body, right && [t.right, t.num]]} numberOfLines={1}>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

// ─── Form fields ────────────────────────────────────────────────

/** A visible label above a control, with an optional hint or error beneath. */
export function Field({ label, hint, error, children, style }: { label: string; hint?: string; error?: string | null; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <Text style={[t.meta, t.strong, { color: web.text2 }]}>{label}</Text>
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
}

/** A text input. 16px in the phone-width layout so iOS does not zoom the page. */
export const Input = React.forwardRef<TextInput, TextInputProps & { invalid?: boolean; label?: string }>(function Input(
  { style, invalid, label, ...rest },
  ref,
) {
  const narrow = useNarrow();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      ref={ref}
      accessibilityLabel={label}
      placeholderTextColor={web.muted}
      {...rest}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={[styles.input, narrow && styles.inputNarrow, focused && styles.inputFocused, invalid && styles.inputInvalid, style]}
    />
  );
});

/** A search box with a magnifier. */
export function SearchField({ value, onChangeText, placeholder, label = 'Search', onSubmit, style }: { value: string; onChangeText: (text: string) => void; placeholder?: string; label?: string; onSubmit?: () => void; style?: StyleProp<ViewStyle> }) {
  const narrow = useNarrow();
  return (
    <View style={[styles.search, style]}>
      <Ionicons name="search" size={16} color={web.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={web.muted}
        accessibilityLabel={label}
        inputMode="search"
        style={[styles.searchInput, narrow && { fontSize: 16 }]}
      />
    </View>
  );
}

// ─── Empty, error and loading states ────────────────────────────

/** What a card says when it has no data: what will fill it, and the step that does. */
export function EmptyState({ title, body, action, onAction, icon }: { title: string; body?: string; action?: string; onAction?: () => void; icon?: IconName }) {
  return (
    <View style={styles.empty}>
      {icon ? <Mark tone="accent" icon={icon} /> : null}
      <Text style={[t.body, t.strong, { textAlign: 'center' }]}>{title}</Text>
      {body ? <Text style={[t.meta, { textAlign: 'center', maxWidth: 420 }]}>{body}</Text> : null}
      {action && onAction ? <Button label={action} onPress={onAction} variant="secondary" style={{ marginTop: 6, alignSelf: 'center' }} /> : null}
    </View>
  );
}

/** A failed request, said inside the card, with Retry. Whatever loaded before stays on screen around it. */
export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View role="alert" style={styles.inlineError}>
      <Ionicons name="alert-circle-outline" size={18} color={web.neg} />
      <Text style={[t.body, { color: web.neg, flex: 1 }]}>{message}</Text>
      {onRetry ? <Button label="Retry" onPress={onRetry} variant="secondary" small /> : null}
    </View>
  );
}

/** A banner across the top of a page or card. */
export function Banner({ tone, title, body, action, onAction, icon }: { tone: 'warn' | 'neg' | 'accent' | 'pos'; title: string; body?: string; action?: string; onAction?: () => void; icon?: IconName }) {
  const line = tone === 'warn' ? web.warnLine : tone === 'neg' ? web.negLine : tone === 'pos' ? web.posLine : web.accentLine;
  return (
    <View role={tone === 'neg' ? 'alert' : 'status'} style={[styles.banner, { backgroundColor: TONE_GROUND[tone], borderColor: line }]}>
      {icon ? <Ionicons name={icon} size={18} color={TONE_TEXT[tone]} /> : null}
      <View style={[styles.flexText, { flexBasis: 220 }]}>
        <Text style={[t.body, t.strong]}>{title}</Text>
        {body ? <Text style={t.body2}>{body}</Text> : null}
      </View>
      {action && onAction ? <Button label={action} onPress={onAction} variant="secondary" small /> : null}
    </View>
  );
}

/** A grey block in the shape of what is loading. */
export function Skeleton({ height = 16, width = '100%', radius = 6, style }: { height?: number; width?: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle> }) {
  return <View aria-hidden style={[{ height, width, borderRadius: radius, backgroundColor: web.line }, style]} />;
}

/** A card-shaped skeleton: a title line and a few rows. Never a full-page spinner. */
export function SkeletonCard({ rows = 3, style }: { rows?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Card style={[{ gap: 14 }, style]} label="Loading">
      <Skeleton height={18} width="40%" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} height={14} width={`${90 - i * 12}%` as `${number}%`} />
      ))}
    </Card>
  );
}

/** Brief "Saved" beside a setting, announced politely to screen readers. */
export function SavedNote({ show, text = 'Saved' }: { show: boolean; text?: string }) {
  return (
    <Text role="status" aria-live="polite" style={[t.meta, t.pos, t.strong, { minWidth: 44 }]}>
      {show ? text : ''}
    </Text>
  );
}

/** True for a moment after `flash()` is called: drives a SavedNote. */
export function useSavedFlash(ms = 2000): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return [
    on,
    () => {
      setOn(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setOn(false), ms);
    },
  ];
}

// ─── Sheet ──────────────────────────────────────────────────────

/**
 * A dialog: a bottom sheet in the phone-width layout (grab handle, title, close), a centred
 * panel in a wide window. Esc closes it; focus stays inside while it is open.
 */
export function Sheet({ title, onClose, children, width = 560 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  const narrow = useNarrow();
  const panel = useRef<View>(null);
  // The latest onClose, so the effect below runs once for the sheet's life. Run again on every
  // new onClose, it moved focus each time, and a field that marks itself on blur made that a loop.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const previous = document.activeElement as HTMLElement | null;
    const node = panel.current as unknown as HTMLElement | null;
    const focusable = () =>
      node ? Array.from(node.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute('disabled')) : [];
    // A field that asked for focus keeps it.
    if (!node?.contains(document.activeElement)) focusable()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, []);

  return (
    <View style={[styles.scrim, narrow ? styles.scrimNarrow : styles.scrimWide]}>
      <Pressable aria-hidden tabIndex={-1} onPress={onClose} style={StyleSheet.absoluteFill} />
      <View ref={panel} role="dialog" aria-modal aria-label={title} style={[styles.sheet, narrow ? styles.sheetNarrow : [styles.sheetWide, { maxWidth: width }]]}>
        {narrow ? <View aria-hidden style={styles.grabber} /> : null}
        <View style={styles.sheetHeader}>
          <H2 style={{ fontSize: 18, flex: 1 }}>{title}</H2>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ padding: narrow ? 16 : 22, paddingTop: 4, gap: 16 }}>{children}</ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: web.bg },
  pagePad: { paddingTop: 28, paddingHorizontal: 36, paddingBottom: 48 },
  pagePadNarrow: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 24 },
  pageColumn: { width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  headerText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0 },
  breadcrumb: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' },
  breadcrumbLink: { minHeight: 28, justifyContent: 'center' },
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch' },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 14, padding: 22 },
  cardNarrow: { borderRadius: 16, padding: 18 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  divider: { height: 1, backgroundColor: web.line },

  button: { minHeight: 44, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  buttonSmall: { minHeight: 36, paddingHorizontal: 14, borderRadius: 8 },
  buttonBlock: { alignSelf: 'stretch' },
  buttonInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonPrimary: { backgroundColor: web.accent },
  buttonPrimaryHover: { backgroundColor: web.accentHover },
  buttonSecondary: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.borderStrong },
  buttonText: { paddingHorizontal: 10 },
  buttonHover: { backgroundColor: web.surface2 },
  buttonLabel: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.5 },
  iconButton: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  segmented: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: web.track, borderRadius: 10, alignSelf: 'flex-start', flexShrink: 0 },
  segment: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minHeight: 36, paddingHorizontal: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: web.surface },
  segmentLabel: { color: web.text2, fontSize: 13, fontWeight: '500' },
  segmentLabelActive: { color: web.text, fontWeight: '600' },

  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 44, paddingVertical: 10 },
  toggleText: { flex: 1, minWidth: 0, gap: 2 },
  switchTrack: { width: 48, height: 28, borderRadius: 14, backgroundColor: web.borderStrong, padding: 3, justifyContent: 'center' },
  switchTrackOn: { backgroundColor: web.accent },
  switchKnob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', transitionProperty: 'transform', transitionDuration: '150ms' } as ViewStyle,
  switchKnobOn: { transform: [{ translateX: 20 }] },

  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  tagNeutral: { borderWidth: 1, borderColor: web.border, paddingVertical: 2 },
  tagLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },

  bar: { height: 8, borderRadius: 4, backgroundColor: web.line },
  barFill: { height: 8, borderRadius: 4, transitionProperty: 'width', transitionDuration: '300ms', transitionTimingFunction: 'ease-out' } as ViewStyle,
  barToday: { position: 'absolute', top: -3, width: 2, height: 14, backgroundColor: web.text },

  dateChip: { width: 44, paddingVertical: 4, borderRadius: 8, alignItems: 'center', borderWidth: 1 },
  dateChipPaid: { backgroundColor: web.ink, borderColor: web.ink },
  dateChipDue: { borderStyle: 'dashed', borderColor: web.dash },
  dateChipIncome: { borderStyle: 'dashed', borderColor: web.pos },
  dateChipMonth: { color: web.muted, fontSize: 12, lineHeight: 16, textTransform: 'uppercase' },
  dateChipDay: { color: web.text, fontSize: 14, lineHeight: 18, fontWeight: '600' },

  avatar: { backgroundColor: web.line, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: web.text2, fontSize: 12, fontWeight: '600' },

  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: web.borderStrong, backgroundColor: web.surface, alignItems: 'center', justifyContent: 'center' },
  chipActive: { backgroundColor: web.accentSoft, borderColor: web.accentLine },
  chipDashed: { borderStyle: 'dashed', borderColor: web.warnFill, backgroundColor: web.warnSoft },
  chipLabel: { color: web.text2, fontSize: 13, fontWeight: '500' },

  mark: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  markText: { fontSize: 14, fontWeight: '700' },
  attentionRow: { flexDirection: 'row', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line },
  flexText: { flex: 1, minWidth: 0 },
  statTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },

  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 44 },
  listRowRule: { borderTopWidth: 1, borderTopColor: web.line },
  listRowHover: { backgroundColor: web.surface2 },
  tr: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderTopWidth: 1, borderTopColor: web.line },
  trHead: { minHeight: 40, borderTopWidth: 0, backgroundColor: web.surface2 },
  cell: { paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center', minWidth: 0 },

  input: { minHeight: 44, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: web.borderStrong, backgroundColor: web.surface, color: web.text, fontSize: 14 },
  inputNarrow: { fontSize: 16, minHeight: 48, borderRadius: 12 },
  inputFocused: { borderColor: web.accent },
  inputInvalid: { borderColor: web.negFill },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: web.borderStrong, backgroundColor: web.surface },
  searchInput: { flex: 1, minWidth: 0, color: web.text, fontSize: 14, minHeight: 40, outlineStyle: 'none' } as unknown as TextStyle,

  empty: { alignItems: 'center', gap: 6, paddingVertical: 24, paddingHorizontal: 12 },
  inlineError: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, backgroundColor: web.negSoft, borderWidth: 1, borderColor: web.negLine },
  banner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1 },

  scrim: { position: 'fixed' as 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, backgroundColor: web.scrim },
  scrimNarrow: { justifyContent: 'flex-end' },
  scrimWide: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: web.surface, borderColor: web.border, borderWidth: 1, maxHeight: '92%' },
  sheetNarrow: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderBottomWidth: 0 },
  sheetWide: { width: '100%', borderRadius: 14 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 22, paddingRight: 8, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: web.borderStrong, marginTop: 8 },
});
