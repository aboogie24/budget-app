// components/web/WebOnboarding.tsx
//
// First-run setup in a browser, at every width: named progress, one step at a time, and the
// "Your overview is filling in" list beside it. The steps, their state, validation and API
// calls are the phone wizard's own (useOnboardingWizard); this file only draws them.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useOnboardingWizard } from '@/app/onboarding/CoupleFlowWizard';
import { BANK_PROVIDERS } from '@/utils/onboarding';
import {
  invitePreviewLine,
  migrateBody,
  migrateHeadline,
  previewChipsFromBlockers,
  primaryCtaForAction,
} from '@/utils/householdInvites';
import { DISPLAY_FONT, side, web } from '@/utils/webLayout';
import { formatRound } from './format';
import { memberFirstName, refreshHousehold, useHousehold } from './household';
import { budgetedTotal, checklist, finishNumber, parseAmount, stageIndex, stepFromParam, STAGES, STEP, type ChecklistItem } from './onboardingModel';
import { Banner, Button, Card, col, Field, H2, IconButton, InlineError, Input, Skeleton, t, TextLink, useNarrow } from './ui';

const FADE_MS = 180;
const dom = (props: Record<string, unknown>) => props as object;

type Wizard = ReturnType<typeof useOnboardingWizard>;
type Action = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** Not a plain skip: at phone width it is shown by name under the main button, not as "Skip". */
  named?: boolean;
};
type Actions = { primary: Action; skip?: Action; back: boolean };

/** Local choices that are not wizard state: which card is picked, and amounts as typed. */
type Local = {
  choice: 'start' | 'invite';
  setChoice: (c: 'start' | 'invite') => void;
  amounts: Record<string, string>;
  setAmount: (id: string, raw: string) => void;
  firstName: string | null;
};

const FOOTNOTES = [
  'Every step can be skipped. Setup opens again the next time you sign in, until it is finished.',
  'Your partner gets their own sign-in and joins your household with the invite.',
  'Budgets are a starting point. Change any of them later from Budgets.',
  'Connections use your bank’s own sign-in page. CoupleFlow never sees your password.',
  'Anything you skipped can be set up later from inside the app.',
];

export default function WebOnboarding() {
  const router = useRouter();
  const params = useLocalSearchParams<{ step?: string | string[] }>();
  // Read once: the wizard owns the step after the first render.
  const [initialStep] = useState(() => stepFromParam(params.step));
  const wizard = useOnboardingWizard({ initialStep, instant: true });
  const narrow = useNarrow();
  const household = useHousehold();
  const { stepProps: p, booting, noSession } = wizard;
  // The phone's welcome step has no web page: treat it as the first real step.
  const step = Math.max(wizard.currentStep, STEP.JOIN);
  const stage = stageIndex(step);

  const [choice, setChoice] = useState<'start' | 'invite'>('start');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const local: Local = {
    choice,
    setChoice,
    amounts,
    setAmount: (id, raw) => {
      const clean = raw.replace(/[^0-9.]/g, '');
      setAmounts((prev) => ({ ...prev, [id]: clean }));
      wizard.setExpenseAmount(id, parseAmount(clean));
    },
    // The name falls back to the email when none was given: not something to greet with.
    firstName: household.userName && !household.userName.includes('@') ? memberFirstName(household, household.userId) : null,
  };

  // The sidebar and Overview read the household from a shared copy: refresh it once one exists.
  useEffect(() => {
    if (p.hhReady) refreshHousehold();
  }, [p.hhReady]);

  // Cross-fade between steps: the old step stays on top for 180ms and fades out while the new
  // one fades in. A CSS transition, so the global reduced-motion rule turns it off.
  const prevStep = useRef(step);
  const titleRef = useRef<Text>(null);
  const [fade, setFade] = useState<{ from: number | null; entered: boolean }>({ from: null, entered: true });
  useLayoutEffect(() => {
    if (prevStep.current === step) return;
    const from = prevStep.current;
    prevStep.current = step;
    setFade({ from, entered: false });
    // Two frames, so the browser has drawn the starting opacity before it changes.
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setFade({ from, entered: true }));
    });
    const done = setTimeout(() => {
      setFade({ from: null, entered: true });
      // Keyboard and screen-reader users land on the new step's title.
      (titleRef.current as unknown as HTMLElement | null)?.focus?.();
    }, FADE_MS + 60);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(done);
    };
  }, [step]);

  // Leaves without marking setup complete: app/_layout.tsx and login send an unfinished
  // account back to /onboarding at the next sign-in or cold start, never from inside the app.
  const finishLater = () => router.replace('/(tabs)/dashboard');

  const actions = actionsFor(step, wizard, local);
  const items = checklist({
    step,
    hhReady: p.hhReady,
    joinedViaInvite: wizard.joinedViaInvite,
    invitePending: p.invitePending,
    budgetsCreated: wizard.budgetsCreated,
    incomeCreated: wizard.incomeCreated,
  });
  const ready = !booting && !noSession;
  const showBack = ready && actions.back;
  const headerSkip = ready && actions.skip && !actions.skip.named ? actions.skip : null;

  const progress = (
    <View role="list" aria-label="Setup progress" style={[styles.progress, narrow && styles.progressNarrow]}>
      {STAGES.map((s, i) => (
        <View key={s.key} role="listitem" {...dom({ 'aria-current': i === stage ? 'step' : undefined, 'aria-label': narrow ? s.label : undefined })} style={styles.progressItem}>
          <View style={[styles.progressBar, narrow && styles.progressBarNarrow, i <= stage && styles.progressBarOn]} />
          {narrow ? null : <Text style={[t.micro, styles.progressLabel, i === stage && styles.progressLabelNow]}>{s.label}</Text>}
        </View>
      ))}
    </View>
  );

  const body = booting ? (
    <View style={{ gap: 14 }} aria-busy>
      <Skeleton width={180} height={16} />
      <Skeleton width="70%" height={34} />
      <Skeleton width="90%" height={18} />
      <Skeleton height={120} radius={16} style={{ marginTop: 10 }} />
    </View>
  ) : noSession ? (
    <View style={{ gap: 12 }}>
      <Text role="heading" aria-level={1} style={[styles.title, narrow && styles.titleNarrow]}>
        Sign in to set up CoupleFlow
      </Text>
      <Text style={styles.lede}>You need an account before setup can start.</Text>
      <Button label="Sign in" onPress={() => router.replace('/login')} style={{ marginTop: 12 }} />
    </View>
  ) : (
    <>
      <Text style={styles.eyebrow}>
        Step {stage + 1} of {STAGES.length} · {narrow ? `${STAGES[stage].label} · ` : ''}
        {STAGES[stage].estimate}
      </Text>
      {wizard.edgeVisible ? (
        <View style={{ marginTop: 12 }}>
          <Banner tone="warn" icon="alert-circle-outline" title={wizard.edgeMessage} action="Dismiss" onAction={wizard.closeEdge} />
        </View>
      ) : null}
      <View style={styles.fadeWrap}>
        <View style={[styles.fadeLayer, { opacity: fade.entered ? 1 : 0 }]}>
          <StepBody step={step} wizard={wizard} local={local} narrow={narrow} titleRef={titleRef} />
        </View>
        {fade.from != null ? (
          <View aria-hidden pointerEvents="none" style={[styles.fadeLayer, styles.fadeOld, { opacity: fade.entered ? 0 : 1 }]}>
            <StepBody step={fade.from} wizard={wizard} local={local} narrow={narrow} />
          </View>
        ) : null}
      </View>

      {narrow ? (
        <View style={styles.actionsNarrow}>
          <Button block label={actions.primary.label} onPress={actions.primary.onPress} loading={actions.primary.loading} disabled={actions.primary.disabled} style={styles.bigButton} />
          {actions.skip?.named ? <Button block variant="text" label={actions.skip.label} onPress={actions.skip.onPress} disabled={actions.skip.disabled} /> : null}
          <Button block variant="text" label="Save and finish later" onPress={finishLater} />
        </View>
      ) : (
        <View style={styles.actions}>
          {actions.back ? <Button variant="secondary" label="Back" onPress={wizard.goBack} style={styles.bigButton} /> : null}
          <Button label={actions.primary.label} onPress={actions.primary.onPress} loading={actions.primary.loading} disabled={actions.primary.disabled} style={[styles.bigButton, { minWidth: 160 }]} />
          {actions.skip ? <Button variant="text" label={actions.skip.label} onPress={actions.skip.onPress} disabled={actions.skip.disabled} style={styles.bigButton} /> : null}
        </View>
      )}
    </>
  );

  return (
    <View style={styles.root}>
      {narrow ? (
        <View style={styles.headerNarrow}>
          <View style={styles.headerSlot}>{showBack ? <IconButton icon="chevron-back" label="Back" onPress={wizard.goBack} /> : null}</View>
          {progress}
          <View style={[styles.headerSlot, { minWidth: 56 }]}>
            {headerSkip ? <Button variant="text" label="Skip" accessibilityLabel={headerSkip.label} onPress={headerSkip.onPress} disabled={headerSkip.disabled} style={{ paddingHorizontal: 8 }} /> : null}
          </View>
        </View>
      ) : (
        <View role="banner" style={styles.header}>
          <View style={styles.brandRow}>
            <View aria-hidden style={styles.brandMark}>
              <Ionicons name="analytics" size={18} color="#FFFFFF" />
            </View>
            <Text style={styles.brand}>CoupleFlow</Text>
          </View>
          <View style={styles.headerProgress}>{progress}</View>
          {noSession ? null : (
            <View style={styles.finishLater}>
              <TextLink label="Save and finish later" onPress={finishLater} />
            </View>
          )}
        </View>
      )}

      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scroll, narrow && styles.scrollNarrow]} keyboardShouldPersistTaps="handled">
        <View style={styles.columns}>
          <View role="main" style={[narrow ? styles.mainNarrow : styles.main]}>
            {body}
          </View>
          {narrow || !ready ? null : (
            <View role="complementary" aria-label="What setup unlocks" style={styles.aside}>
              <Card>
                <H2 style={{ fontSize: 15 }}>Your overview is filling in</H2>
                <View role="list" style={{ marginTop: 12 }}>
                  {items.map((item, i) => (
                    <ChecklistRow key={item.key} item={item} index={i} />
                  ))}
                </View>
                <Text style={[t.meta, { marginTop: 12 }]}>{FOOTNOTES[stage]}</Text>
              </Card>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Which buttons each step shows ──────────────────────────────

function actionsFor(step: number, wizard: Wizard, local: Local): Actions {
  const p = wizard.stepProps;

  if (step <= STEP.JOIN) {
    if (p.joinMode === 'migrate' && p.selectedInvite) {
      return { back: true, primary: { label: 'Move my data and join', onPress: p.handleMigrateConfirm, loading: p.joinBusy } };
    }
    if (p.joinMode === 'enter_code') {
      return { back: true, primary: { label: 'Continue', onPress: p.handleEnterCodeContinue, loading: p.joinBusy, disabled: !p.inviteCode.trim() } };
    }
    // Back on this step after joining: nothing left to choose.
    if (wizard.joinedViaInvite) return { back: false, primary: { label: 'Continue', onPress: p.goNext } };
    const pending = p.pendingIncoming[0];
    if (pending) {
      const cta = primaryCtaForAction(pending.accept_preview?.action);
      return {
        back: false,
        primary: { label: cta.label, onPress: () => p.handleJoinPrimary(pending), loading: p.joinBusy, disabled: cta.disabled || !!p.joinSuccessName },
        skip: { label: 'Start my own instead', onPress: p.handleStartOwn, disabled: p.joinBusy || !!p.joinSuccessName, named: true },
      };
    }
    return { back: false, primary: { label: 'Continue', onPress: local.choice === 'invite' ? p.handleShowEnterCode : p.handleStartOwn } };
  }

  if (step === STEP.HOUSEHOLD) {
    if (wizard.joinedViaInvite) return { back: true, primary: { label: 'Continue', onPress: p.goNext } };
    if (p.hhReady) return { back: true, primary: { label: 'Continue', onPress: p.inviteError ? p.continueAfterInviteError : p.goNext } };
    return {
      back: true,
      primary: { label: p.partnerEmail.trim() ? 'Send invite' : 'Continue', onPress: p.handleHouseholdContinue, loading: p.hhBusy },
      skip: { label: 'Invite later', onPress: wizard.handleHouseholdWithoutInvite, disabled: p.hhBusy },
    };
  }

  if (step === STEP.BUDGETS) {
    // Budgets already made on an earlier visit to this step are not made twice.
    if (wizard.budgetsCreated) return { back: true, primary: { label: 'Continue', onPress: p.goNext } };
    return {
      back: true,
      primary: { label: 'Create budgets', onPress: p.handleCreateBudgets, loading: p.budgetBusy },
      skip: { label: 'Skip budgets', onPress: p.handleSkipBudgets, disabled: p.budgetBusy },
    };
  }

  if (step === STEP.BANKS) {
    return { back: true, primary: { label: 'Link later from Accounts', onPress: p.handleConnectLater }, skip: { label: 'Skip', onPress: p.handleConnectLater } };
  }

  return { back: true, primary: { label: 'Go to your overview', onPress: p.handleComplete, loading: p.completing } };
}

// ─── The steps ──────────────────────────────────────────────────

function StepBody({ step, wizard, local, narrow, titleRef }: { step: number; wizard: Wizard; local: Local; narrow: boolean; titleRef?: React.RefObject<Text | null> }) {
  const p = wizard.stepProps;
  const title = (text: string) => (
    <Text ref={titleRef} role="heading" aria-level={1} {...dom({ tabIndex: -1 })} style={[styles.title, narrow && styles.titleNarrow]}>
      {text}
    </Text>
  );
  const lede = (text: string) => <Text style={styles.lede}>{text}</Text>;

  if (step <= STEP.JOIN) {
    if (p.joinMode === 'migrate' && p.selectedInvite) {
      const chips = previewChipsFromBlockers(p.selectedInvite.accept_preview?.blockers);
      return (
        <View>
          {title(migrateHeadline(p.selectedInvite))}
          {lede(migrateBody(p.selectedInvite))}
          {chips ? (
            <Card style={styles.block}>
              <Text style={t.body2}>{chips}</Text>
            </Card>
          ) : null}
          {p.joinError ? (
            <View style={styles.block}>
              <InlineError message={p.joinError} />
            </View>
          ) : null}
        </View>
      );
    }

    if (p.joinMode === 'enter_code') {
      return (
        <View>
          {title('Enter your invite code')}
          {lede('Paste the code your partner shared. You will see what joining means before anything moves.')}
          <Field label="Invite code" error={p.joinError} style={[styles.block, { maxWidth: 360 }]}>
            <Input
              label="Invite code"
              value={p.inviteCode}
              onChangeText={p.setInviteCode}
              placeholder="Paste invite code"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!p.joinBusy}
              onSubmitEditing={p.handleEnterCodeContinue}
              invalid={!!p.joinError}
              style={styles.input}
            />
          </Field>
        </View>
      );
    }

    const pending = p.pendingIncoming[0];
    return (
      <View>
        {title('Together or solo first?')}
        {lede(
          pending
            ? 'Your partner has invited you. Join their household, or start your own.'
            : 'Either way works. Start your own household and invite a partner now or later, or join one with a code.',
        )}
        {p.joinSuccessName ? (
          <View style={styles.block}>
            <Banner tone="pos" icon="checkmark-circle-outline" title={`You are in ${p.joinSuccessName}`} />
          </View>
        ) : null}
        {p.joinError ? (
          <View style={styles.block}>
            <InlineError message={p.joinError} />
          </View>
        ) : null}
        {pending ? (
          <Card style={styles.block}>
            <H2>{invitePreviewLine(pending)}</H2>
            <Text style={[t.muted, { marginTop: 4 }]}>
              {pending.household_name || 'Household'}
              {pending.inviter_email ? ` · from ${pending.inviter_email}` : ''}
            </Text>
          </Card>
        ) : (
          <View style={styles.choiceRow}>
            <ChoiceCard
              on={local.choice === 'start'}
              onPress={() => local.setChoice('start')}
              title="Start a new household"
              sub="Set it up yourself. Invite a partner in the next step, or whenever you are ready."
            />
            <ChoiceCard
              on={local.choice === 'invite'}
              onPress={() => local.setChoice('invite')}
              title="Join with an invite code"
              sub="Your partner already uses CoupleFlow and shared a code with you."
            />
          </View>
        )}
      </View>
    );
  }

  if (step === STEP.HOUSEHOLD) {
    if (wizard.joinedViaInvite) {
      return (
        <View>
          {title('You are in a shared household')}
          {lede('You joined with an invite, so there is nobody left to invite.')}
          {p.joinSuccessName ? (
            <View style={styles.block}>
              <Banner tone="pos" icon="checkmark-circle-outline" title={`You are in ${p.joinSuccessName}`} />
            </View>
          ) : null}
        </View>
      );
    }
    return (
      <View>
        {title('Invite your partner')}
        {lede('This creates your household. Your partner gets their own sign-in and joins it with the invite. Leave the email empty to go solo for now.')}
        <Field label="Partner’s email (optional)" style={[styles.block, { maxWidth: 420 }]}>
          <Input
            label="Partner’s email (optional)"
            value={p.partnerEmail}
            onChangeText={p.setPartnerEmail}
            placeholder="partner@example.com"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!p.hhBusy && !p.hhReady}
            onSubmitEditing={p.hhReady ? undefined : p.handleHouseholdContinue}
            style={styles.input}
          />
        </Field>
        {p.hhReady && !p.inviteError ? (
          <View style={styles.block}>
            <Banner
              tone="pos"
              icon="checkmark-circle-outline"
              title={p.invitePending ? 'Invite sent' : 'Your household is ready'}
              body={p.invitePending ? 'They will see it when they open CoupleFlow.' : 'You can invite a partner later from Settings.'}
            />
          </View>
        ) : null}
        {p.inviteError && p.hhReady ? (
          <View style={styles.block}>
            <Banner tone="warn" icon="alert-circle-outline" title="The invite could not be sent" body="Your household is ready. You can invite again from Settings." />
          </View>
        ) : null}
        {p.hhCreateError && !p.hhReady ? (
          <View style={styles.block}>
            <InlineError message="Your household could not be created." onRetry={p.handleHouseholdContinue} />
          </View>
        ) : null}
        {!p.hhReady ? (
          <View style={styles.inlineLine}>
            <Text style={t.muted}>Joining instead?</Text>
            <TextLink
              label="Enter your partner’s invite code"
              onPress={() => {
                p.handleShowEnterCode();
                wizard.goBack();
              }}
            />
          </View>
        ) : null}
      </View>
    );
  }

  if (step === STEP.BUDGETS) {
    const locked = p.budgetBusy || wizard.budgetsCreated;
    const { total, count } = budgetedTotal(p.expenses);
    const income = parseAmount(p.income);
    return (
      <View>
        {title('Start with a few budgets')}
        {lede('Typical starting amounts. Change any of them, or switch one off.')}
        <Field label="Monthly take-home income (optional)" hint="Used for the number CoupleFlow leads with: what is left to spend this month." style={[styles.block, { maxWidth: 320 }]}>
          <Input
            label="Monthly take-home income (optional)"
            value={p.income}
            onChangeText={(v) => p.setIncome(v.replace(/[^0-9.]/g, ''))}
            placeholder="e.g. 7200"
            inputMode="decimal"
            editable={!locked}
            style={[styles.input, t.num]}
          />
        </Field>
        <Card pad={0} label="Starter budgets" style={[styles.block, { paddingHorizontal: narrow ? 16 : 20 }]}>
          {p.expenses.map((exp, i) => (
            <View key={exp.id} style={[styles.budgetRow, i > 0 && styles.rowLine]}>
              <Pressable
                role="checkbox"
                aria-checked={exp.on}
                aria-label={`Use ${exp.name}`}
                aria-disabled={locked || undefined}
                onPress={locked ? undefined : () => p.toggleExpense(exp.id)}
                style={styles.checkTarget}
              >
                <View style={[styles.checkBox, exp.on && styles.checkBoxOn]}>{exp.on ? <Ionicons name="checkmark" size={15} color={web.onAccent} /> : null}</View>
                <Text style={[t.body, t.strong, styles.budgetName, !exp.on && { color: web.muted }]}>{exp.name}</Text>
              </Pressable>
              <View style={styles.amountWrap}>
                <Text style={t.muted}>$</Text>
                <Input
                  label={`${exp.name} budget`}
                  value={local.amounts[exp.id] ?? String(exp.amount)}
                  onChangeText={(v) => local.setAmount(exp.id, v)}
                  inputMode="decimal"
                  editable={!locked && exp.on}
                  style={[styles.amountInput, narrow && { width: 84 }, t.num, !exp.on && { opacity: 0.5 }]}
                />
              </View>
            </View>
          ))}
        </Card>
        <View style={styles.summaryLine}>
          <Text style={[t.body, t.strong, t.num]}>
            {formatRound(total)} budgeted in {count} {count === 1 ? 'budget' : 'budgets'}
            {income > 0 ? ` of ${formatRound(income)} income` : ''}
          </Text>
          <Text style={t.muted}>These become shared budgets when your partner joins.</Text>
        </View>
        {wizard.budgetsCreated ? (
          <View style={styles.block}>
            <Banner tone="pos" icon="checkmark-circle-outline" title="Budgets created" body="Change them any time from Budgets." />
          </View>
        ) : null}
        {p.budgetNeedOne ? (
          <View style={styles.block}>
            <Banner tone="accent" icon="information-circle-outline" title="Nothing to create yet" body="Switch on at least one budget with an amount, add your income, or skip for now." />
          </View>
        ) : null}
        {p.budgetError ? (
          <View style={styles.block}>
            <InlineError message="The budgets could not be created. Retry, or skip and set them up later." onRetry={p.handleCreateBudgets} />
          </View>
        ) : null}
      </View>
    );
  }

  if (step === STEP.BANKS) {
    return (
      <View>
        {title('Link your banks')}
        {lede('Once a bank is linked, transactions and balances come in on their own, so you never type them. Read-only: CoupleFlow cannot move money.')}
        <Card style={styles.block}>
          <H2>Link later from Accounts</H2>
          <Text style={[t.body2, { marginTop: 6 }]}>
            Linking opens your bank’s own sign-in page, so it is done from Accounts once setup is finished. Until then you can add transactions by hand.
          </Text>
          <Text style={[t.meta, { marginTop: 10 }]}>Connections supported: {BANK_PROVIDERS.join(', ')}.</Text>
        </Card>
      </View>
    );
  }

  // Finish: the one number first.
  const n = finishNumber({ income: p.income, incomeCreated: wizard.incomeCreated, budgetsCreated: wizard.budgetsCreated, expenses: p.expenses }, new Date());
  return (
    <View>
      {title(local.firstName ? `You are set, ${local.firstName}` : 'You are set')}
      {lede('Here is the number CoupleFlow is built around. It updates as transactions arrive.')}
      <Card pad={narrow ? 20 : 24} style={styles.block}>
        <Text style={[t.body2, t.medium, { fontSize: 15 }]}>Left to spend this month</Text>
        {n.known ? (
          <>
            <Text style={[t.hero, narrow && t.heroNarrow]}>{formatRound(n.parts.left)}</Text>
            <Text style={[t.body2, t.num]}>
              {formatRound(n.parts.income)} income, minus {formatRound(0)} spent, {formatRound(0)} in bills still due and {formatRound(0)} for goals.
            </Text>
            {/* Nothing is spent, due or set aside yet, so the whole bar is "left". The sentence above carries the numbers. */}
            <View aria-hidden style={styles.heroBar} />
          </>
        ) : (
          <>
            <Text style={[t.h2, { marginTop: 8 }]}>Waiting for your income</Text>
            <Text style={[t.body2, { marginTop: 4 }]}>
              It is income minus what is spent, bills still due and money set aside for goals. Add your income in the app and the number appears on your overview.
            </Text>
          </>
        )}
      </Card>
      {n.budgetCount > 0 ? (
        <Text style={[t.muted, t.num, styles.note]}>
          {n.budgetCount} {n.budgetCount === 1 ? 'budget' : 'budgets'} created, {formatRound(n.budgeted)} a month in total.
        </Text>
      ) : p.budgetsSkipped ? (
        <Text style={[t.muted, styles.note]}>Budgets were skipped. Add them any time from Budgets.</Text>
      ) : null}
      {p.invitePending ? (
        <Text style={[t.muted, styles.note]}>
          {p.partnerEmail.trim() || 'Your partner'} has not accepted the invite yet. They appear in your household when they join.
        </Text>
      ) : null}
      {p.completeError ? (
        <View style={styles.block}>
          <InlineError message="Setup could not be finished. Retry before leaving, or it will open again next time." onRetry={p.handleComplete} />
        </View>
      ) : null}
    </View>
  );
}

function ChoiceCard({ on, onPress, title, sub }: { on: boolean; onPress: () => void; title: string; sub: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      aria-pressed={on}
      style={({ hovered }: any) => [styles.choice, on ? styles.choiceOn : hovered && { borderColor: web.accentLine }]}
    >
      <View style={styles.choiceHead}>
        <View aria-hidden style={[styles.radio, on && styles.radioOn]} />
        <Text style={styles.choiceTitle}>{title}</Text>
      </View>
      <Text style={[t.body2, { marginTop: 8, fontSize: 15, lineHeight: 22 }]}>{sub}</Text>
    </Pressable>
  );
}

const STATUS_WORD: Record<ChecklistItem['status'], string> = { done: 'done', now: 'current step', later: 'for later', todo: 'not started' };

function ChecklistRow({ item, index }: { item: ChecklistItem; index: number }) {
  const done = item.status === 'done';
  const now = item.status === 'now';
  return (
    <View role="listitem" aria-label={`${item.name}: ${STATUS_WORD[item.status]}. ${item.sub}`} style={[styles.checkRow, styles.rowLine]}>
      <View aria-hidden style={[styles.checkMark, done ? styles.checkMarkDone : now ? styles.checkMarkNow : styles.checkMarkTodo]}>
        {done ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : <Text style={[styles.checkNum, now && { color: web.linkStrong }]}>{index + 1}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[t.body, { fontWeight: now ? '700' : '600', color: done || now ? web.text : web.text2 }]}>{item.name}</Text>
        <Text style={t.meta}>{item.sub}</Text>
      </View>
    </View>
  );
}

const fadeStyle = { transitionProperty: 'opacity', transitionDuration: `${FADE_MS}ms`, transitionTimingFunction: 'ease-out' } as unknown as ViewStyle;

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: '100vh' as unknown as number, backgroundColor: web.bg },

  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 24, rowGap: 12, paddingVertical: 16, paddingHorizontal: 32, backgroundColor: web.surface, borderBottomWidth: 1, borderBottomColor: web.border },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 28, height: 28, borderRadius: 8, backgroundColor: side.brand, alignItems: 'center', justifyContent: 'center' },
  brand: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 19, fontWeight: '600' },
  headerProgress: { flexGrow: 1, flexShrink: 1, flexBasis: 320, minWidth: 0 },
  finishLater: { minHeight: 44, justifyContent: 'center' },
  headerNarrow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6, paddingLeft: 6, paddingRight: 12 },
  headerSlot: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },

  progress: { flexDirection: 'row', gap: 6, maxWidth: 520 },
  progressNarrow: { flex: 1, gap: 5, maxWidth: undefined },
  progressItem: { flex: 1, minWidth: 0 },
  progressBar: { height: 6, borderRadius: 3, backgroundColor: web.track },
  progressBarNarrow: { height: 5 },
  progressBarOn: { backgroundColor: web.accent },
  progressLabel: { marginTop: 4, fontWeight: '500' },
  progressLabelNow: { color: web.text, fontWeight: '700' },

  scroll: { flexGrow: 1, paddingTop: 44, paddingHorizontal: 32, paddingBottom: 32 },
  scrollNarrow: { paddingTop: 12, paddingHorizontal: 24, paddingBottom: 20 },
  columns: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'flex-start', gap: 32, width: '100%', maxWidth: 1040, alignSelf: 'center' },
  main: { ...col(3, 520), maxWidth: 680 },
  mainNarrow: { flexGrow: 1, flexBasis: '100%', minWidth: 0, alignSelf: 'stretch' },
  aside: { ...col(1, 300), maxWidth: 340 },

  eyebrow: { color: web.linkStrong, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  title: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 32, lineHeight: 38, fontWeight: '600', letterSpacing: -0.32, marginTop: 6, outlineStyle: 'none' } as unknown as TextStyle,
  titleNarrow: { fontSize: 26, lineHeight: 31, marginTop: 4 },
  lede: { color: web.text2, fontSize: 16, lineHeight: 24, marginTop: 8 },
  block: { marginTop: 22 },
  note: { marginTop: 14 },
  input: { minHeight: 48, borderRadius: 12, fontSize: 16 },
  inlineLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2, marginTop: 14, minHeight: 44 },

  fadeWrap: { position: 'relative' },
  fadeLayer: fadeStyle,
  fadeOld: { position: 'absolute', top: 0, left: 0, right: 0 },

  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 32 },
  actionsNarrow: { marginTop: 'auto', paddingTop: 24, gap: 4 },
  bigButton: { minHeight: 48, borderRadius: 12 },

  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 24 },
  choice: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0, padding: 20, borderRadius: 16, borderWidth: 2, borderColor: web.borderStrong, backgroundColor: web.surface },
  choiceOn: { borderColor: web.accent, backgroundColor: web.accentSoft },
  choiceHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  choiceTitle: { flex: 1, color: web.text, fontSize: 17, lineHeight: 22, fontWeight: '600' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: web.borderStrong, backgroundColor: web.surface },
  radioOn: { borderWidth: 6, borderColor: web.accent },

  rowLine: { borderTopWidth: 1, borderTopColor: web.line },
  budgetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  checkTarget: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: web.borderStrong, backgroundColor: web.surface, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { borderColor: web.accent, backgroundColor: web.accent },
  budgetName: { flex: 1, minWidth: 0, fontSize: 15 },
  amountWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amountInput: { width: 104, minHeight: 44, paddingHorizontal: 12, fontSize: 16, fontWeight: '600', textAlign: 'right' },
  summaryLine: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 20, rowGap: 6, marginTop: 12, paddingHorizontal: 4 },

  heroBar: { height: 14, borderRadius: 4, marginTop: 14, backgroundColor: web.posFill },

  checkRow: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  checkMark: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: web.surface },
  checkMarkDone: { backgroundColor: web.posFill, borderWidth: 1, borderColor: web.posFill },
  checkMarkNow: { borderWidth: 2, borderColor: web.accent },
  checkMarkTodo: { borderWidth: 1, borderStyle: 'dashed', borderColor: web.dash },
  checkNum: { color: web.muted, fontSize: 13, lineHeight: 16, fontWeight: '700' },
});
