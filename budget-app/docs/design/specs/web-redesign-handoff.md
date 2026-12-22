# Handoff spec: CoupleFlow web redesign

Design canvas: https://claude.ai/artifact/HibingGWgqavJEFeFYNuRd (private to the owner; 42 artboards when this was written, 117 now).
The native app (iPhone 18, Android, iPhone Duo) is covered in [native-redesign-handoff.md](./native-redesign-handoff.md).
Written 2026-12-20. Scope: the wide-web front end (`components/web/*`, `utils/webLayout.ts`) and its phone-width layout.

**How to read this.** Measurements, colours and copy marked *as drawn* are taken from the mocks. Anything marked **proposed** was not drawn (hover, motion, loading, errors, limits) and is a recommendation to confirm before building. Sample figures in the mocks are illustrative.

## 1. Overview

The redesign replaces the "Paper" look (warm paper, Newsreader serif, plum) with a cooler, denser banking layout, and widens the web app from four screens to the full product.

| Area | Artboards | Replaces / adds |
|---|---|---|
| Getting started | Sign in, Create account, Forgot password, Join with invite code, Onboarding 1 to 5 | `login.tsx`, `register.tsx`, `forgot-password.tsx`, `onboarding/*` |
| Daily money | Overview, Transactions, Budgets, Budget detail, Add transaction, Account detail, Settings | `WebOverview`, `WebTransactions`, `WebBudgets`, `WebSettings`; rest new on web |
| Planning | Bills and calendar, Accounts, Goals, Advisor | new on wide web |
| Dark | every desktop screen above except the auth, onboarding and detail pages | `paperDark` |
| Mobile (390px) | Overview, Transactions, Transaction detail, Budgets, Bills, Add transaction, Accounts, Goals, Advisor, More | phone-width web |

Three ideas carry the design and should survive implementation:

1. **One number first.** "Left to spend this month" leads Overview, the end of onboarding and the sign-in panel. It is income minus spent, minus bills still due, minus money set aside for goals.
2. **Actual versus projected.** Posted money is solid. Expected money (unpaid bills, expected pay) is dashed and prefixed with `~`. Never colour alone. This continues the model in `changelog.md` (2026-06-22).
3. **Whose money.** A Household / Just me switch is global, and anything private carries a text tag ("Riley only", "Private to Sam").

## 2. Layout

| Token | Value | Use |
|---|---|---|
| `layout.sidebar` | 248px basis, grows to fit | Desktop sidebar (`SIDEBAR_WIDTH` today is 248) |
| `layout.content-max` | none: fills the window beside the sidebar | Main column on desktop pages. Single-column pages (More, Transaction detail, Intro) keep their own narrower width |
| `layout.page-pad` | 28px top, 36px sides, 48px bottom | Desktop main |
| `layout.page-pad-mobile` | 6px top, 16px sides, 24px bottom | Mobile main |
| `layout.gap` | 20px desktop, 16px mobile | Between cards and sections |
| `layout.tabbar` | 76px | Mobile bottom bar, sticky |

Desktop pages are a wrapping flex row: sidebar (`flex: 1 1 248px`) plus main (`flex: 999 1 560px`). Two-column page bodies use `flex: 3 1 520–560px` for the main column and `flex: 1 1 280–300px` for the side column, so the side column drops below when there is not room. Card grids use `repeat(auto-fit, minmax(…, 1fr))`. Nothing depends on a fixed viewport width.

### Responsive behaviour

| Width | Behaviour |
|---|---|
| ≥ 900px (`WIDE_WEB_MIN_WIDTH`, unchanged) | Sidebar layout. Side columns sit beside main from roughly 1180px, below it under that. |
| < 900px | Mobile layout: no sidebar, bottom tab bar (Home, Activity, Add, Budgets, More). Bills, Accounts, Goals, Advisor and Settings are reached from More. |
| Mobile specifics | Month calendar grid becomes a week strip plus agenda list. Data tables become stacked rows. Add transaction becomes a bottom sheet. Goals path collapses to a six-segment strip. |

**Proposed:** keep 900px as the single breakpoint so `useIsWideWeb()` continues to decide the layout.

## 3. Design tokens

Replace the `paperLight` / `paperDark` objects in `utils/webLayout.ts`. Names below are the CSS variable names used in the mocks.

### Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | #F4F5F7 | #0B0E19 | Page ground |
| `surface` | #FFFFFF | #151A2B | Cards, inputs |
| `surface-2` | #F8F9FB | #111627 | Inset areas, table footers, chips |
| `border` | #E3E6EB | #262D45 | Card borders |
| `line` | #EEF0F3 | #222940 | Row dividers, bar tracks |
| `border-strong` | #D5D9E0 | #3A4262 | Inputs, secondary buttons |
| `track` | #E7E9EE | #0A0D17 | Segmented control ground |
| `text` | #111827 | #EEF1F8 | Primary text |
| `text-2` | #374151 | #C3C9D9 | Secondary text |
| `muted` | #5B6472 | #9AA3B8 | Captions, meta |
| `accent` | #5B3FD6 | #6D52E6 | Primary buttons, selection, goal bars |
| `link` / `link-strong` | #4B32C3 / #36238F | #B3A4FF / #C9BEFF | Links, text buttons |
| `accent-soft` / `accent-line` | #F3F0FF / #C2B7F0 | #221C45 / #3D3478 | Selected ground and its border |
| `ink` / `ink-muted` | #2A3152 / #B9C0D0 | #93A3DB / #4A5375 | Neutral "spent" bars; projected segment |
| `pos` / `pos-fill` / `pos-soft` / `pos-line` | #0B6B3F / #2FA36B / #E3F5EA / #CDEBD9 | #5FD39A / #2FA36B / #12301F / #1F4A31 | Money in, on track |
| `neg` / `neg-fill` / `neg-soft` / `neg-line` | #A32014 / #B42318 / #FDE7E4 / #E5B5AF | #FF8A7A / #F0705F / #3A1A17 / #6B2E27 | Over budget, destructive |
| `warn` / `warn-fill` / `warn-soft` / `warn-line` | #8A4B00 / #B26A00 / #FFF7E6 / #F1D9A6 | #F2B955 / #D9942B / #2E2410 / #5A4718 | Close to limit, needs attention |
| `dash` | #9AA2B5 | #5A6382 | Dashed outlines for projected items |
| `on-accent` / `on-ink` | #FFFFFF / #FFFFFF | #FFFFFF / #0B0E19 | Text on filled grounds |
| Sidebar (fixed in both themes) | ground #0F1424, text #C5CAD6, active row #262E55, muted #9AA2B5, badge #F5B93A on #1F1500 | same | Sidebar and the sign-in brand panel |

Dark mode sets `color-scheme: dark` so native controls follow. Text tokens were chosen for AA contrast on their grounds but have **not** been measured; run a contrast check on `muted` over `surface-2` and `warn` over `warn-soft` in both themes before release.

### Type

| Token | Value | Use |
|---|---|---|
| `font.body` | Inter 400/500/600/700, system-ui fallback | Everything except display |
| `font.display` | Space Grotesk 500/600 | Page titles, large figures (replaces `DISPLAY_FONT` Newsreader) |
| `type.title` | 28px/600 display, −0.01em (mobile 22–24px) | Page h1 |
| `type.hero` | 40–52px/600 display (mobile 40–44px) | The lead figure on a page |
| `type.figure` | 20–30px/600 display | Card figures |
| `type.h2` | 16–18px/600 | Card and section titles |
| `type.body` | 14px/1.45 desktop, 15px/1.45 mobile | Body |
| `type.meta` | 13px | Row meta, captions |
| `type.micro` | 12px, the floor | Tags, axis labels, uppercase section labels (0.06–0.08em tracking) |

Amounts always use `font-variant-numeric: tabular-nums`. Inputs are 16px on mobile so iOS does not zoom.

### Shape and spacing

| Token | Value | Use |
|---|---|---|
| `radius.card` | 14px desktop, 16px mobile | Cards |
| `radius.control` | 10px desktop, 12px mobile | Buttons, inputs |
| `radius.pill` | 999px | Tags, chips, scope switch |
| `radius.bar` | 4–6px | Progress bars |
| `space` | 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 36 | As drawn; card padding is 20–24px desktop, 16–20px mobile |
| `target.min` | 44px (mobile primary 46–52px) | Every tappable control |

No shadows on cards; separation is by border. The only shadow is under the mobile Add button.

## 4. Components

| Component | Variants | Props | Notes |
|---|---|---|---|
| `Sidebar` | active item | `active`, `scope` | Brand, scope switch, 7 nav items, top 4 accounts plus "All N accounts", profile, settings. Transactions shows the to-review count. |
| `ScopeSwitch` | Household / Just me | `value`, `onChange` | Two-segment control, `aria-pressed`. Global: changes every screen. Exists as `ScopeToggle.json`. |
| `MobileTabBar` | active tab | `active` | Home, Activity (with badge), Add (raised 52px accent square), Budgets, More. `aria-current="page"` on the active tab. |
| `Button` | primary, secondary, text, destructive-text | `label`, `icon?`, `loading?`, `disabled?` | Primary: `accent` fill. Secondary: `surface` with `border-strong`. One primary per view. |
| `SegmentedControl` | 2 to 4 segments | `options`, `value` | `track` ground, selected segment on `surface`. Used for type, range, strategy, appearance. |
| `Switch` | on / off | `checked`, `label` | 48×28, `role="switch"`, `aria-checked`. Always has a visible text label and a one-line consequence. |
| `StatCard` | plain, with status tag | `label`, `value`, `sub` | Label above, figure, one line beneath. |
| `LeftToSpend` | desktop, mobile, onboarding, sign-in | `income`, `spent`, `due`, `goals` | Hero figure plus a four-segment bar (spent, bills still due dashed, goals, left) and legend. The bar needs a text alternative summarising the four amounts. |
| `BudgetBar` | ok, warn, over, paid | `pct`, `todayPct` | 8px bar with a 2px vertical "today" marker. Fill: `ink` ok, `warn-fill` at ≥ 90%, `neg-fill` over. |
| `StatusTag` | on track, behind, over, close, private | `tone`, `label` | Pill on the `*-soft` ground with matching text token. Always text, never colour only. |
| `AttentionRow` | warn, neg, accent | `mark`, `title`, `sub`, `action` | Overview "Needs your attention". Each row deep-links to where the problem is fixed. |
| `DateChip` | paid, due, income-expected | `month`, `day`, `state` | 42px tile. Paid: `ink` fill. Due: dashed `muted`. Expected income: dashed `pos`. |
| `TransactionRow` | list, table, review | `who`, `name`, `category`, `account`, `amount` | Avatar initial with `aria-label` of the person. Uncategorised uses the dashed warn chip "No category". |
| `ReviewCard` | needs category, possible duplicate | `tx`, `suggestion` | One-tap suggested category, Other, Skip, and "Always file X this way". |
| `DataTable` | accounts activity, budgets, category transactions | columns | Real `<table>` with `scope` on headers, right-aligned numeric columns, horizontal scroll inside the card under 620–680px. |
| `GoalCard` | on track, behind | `name`, `saved`, `target`, `line`, `cta` | When behind, the fix ("Raise to $350") is the primary action. |
| `PathStrip` | cards (desktop), strip (mobile) | `steps`, `current` | Six steps: done, in progress, later (dashed). |
| `ApprovalCard` | pending | `action`, `detail` | "Advisor wants to". Approve, Change, Not now. Nothing is applied until Approve. Exists today in `ai-chat.tsx`. |
| `OnboardingShell` | steps 1 to 5 | `step` | Named progress, time estimate, Back, Continue, Skip, "Save and finish later", and the "Your overview is filling in" checklist. |
| `AuthShell` | sign in, create, forgot, join | — | Dark brand panel plus a 400px form column. |
| `BottomSheet` | add transaction | — | Mobile only. Grab handle, title, close. |
| `CodeInput` | 8 characters, 4–4 | `value` | Join screen. Must accept a pasted code in one go. |

## 5. States and interactions

*As drawn* unless marked proposed.

| Element | State | Behaviour |
|---|---|---|
| Primary button | Hover | **Proposed:** darken `accent` about 8%. |
| Primary button | Loading | **Proposed:** keep width, swap label for a spinner, `aria-busy`, block second submit. |
| Any control | Focus | **Proposed:** 2px `accent` outline, 2px offset, visible in both themes. Not drawn; required. |
| Any control | Disabled | **Proposed:** 50% opacity, `aria-disabled`, with the reason shown nearby. |
| Nav item | Active | Sidebar: #262E55 ground, white, 600. Tab bar: `link` colour, 700. |
| Budget amount (Budgets table) | Editing | Inline input with 2px `accent` border; saves on blur or Enter, Esc cancels (**proposed** keys). |
| Add transaction | Type switch | Expense, Income, Transfer change labels, fields and the "What this changes" panel. Transfers never count as spending. |
| Add transaction | Before save | Shows the effect on the budget, left to spend and account balance; warns on a likely duplicate of an imported transaction. |
| Settings | Appearance | System, Light, Dark applies immediately. Today `paperScheme` reloads the page; the design assumes no reload. |
| Settings | Any change | "Changes save as you make them": no Save button. **Proposed:** a brief inline "Saved" per row, and an undo for sharing changes. |
| Onboarding | Continue / Back / Skip | Moves between steps; every step is skippable and resumable from Settings. |
| Advisor | Approve | Applies the change, logs it in household activity, replaces the card with a confirmation and an undo (**proposed**). |
| Bills | Mark as paid | Swaps the estimate for the real transaction so nothing is counted twice. |
| Mobile transaction row | Swipe | **Proposed, not current behaviour:** left to split, right to recategorise. Must have a non-gesture route (the detail screen has both). |
| Forgot password | Submitted | Same confirmation whether or not the account exists. |

### Motion (all proposed; nothing was drawn)

| Element | Trigger | Animation | Duration | Easing |
|---|---|---|---|---|
| Bottom sheet | Open / close | Slide up, scrim fade | 240ms / 180ms | ease-out / ease-in |
| Progress and budget bars | First paint, value change | Width | 300ms | ease-out |
| Switch, segmented control | Toggle | Knob / selection slide | 150ms | ease-out |
| Theme change | Appearance switch | Colour cross-fade | 150ms | linear |
| Onboarding step | Continue / Back | Cross-fade | 180ms | ease-out |

Honour `prefers-reduced-motion`: drop slides and width animations, keep instant state changes.

## 6. Content rules

- **Money:** `$1,240` for round figures, cents in transaction lists and account balances. Negative uses a true minus (`−$62.00`). Estimates are prefixed `~`. Income is `+` and `pos`; transfers are unsigned and `muted`.
- **Dates:** "Today", "Yesterday", then "Dec 17"; add the weekday where the day matters (bills).
- **Voice:** plain sentences that say what happened and what to do ("Shopping is $48 over", "Cover $48 from Transport"). No exclamation marks.
- **Truncation:** payee and account names are single-line with an ellipsis; amounts never truncate or wrap. **Proposed limits:** nickname 30 characters, budget and goal names 24, note 140.
- **Placeholders to replace before shipping:** `[YOUR PRICE]` and `[YOUR EMAIL]` in Settings, `[YOUR LIMIT]` in Advisor. Bank names, the invite code format `FLOW-XXXX` and its 7-day life, the 30-minute reset link, and "imported transactions can be hidden but not deleted" are assumptions to confirm.

## 7. Edge cases (none drawn; all proposed)

| Case | Behaviour |
|---|---|
| New household, no data | Overview shows the onboarding checklist in place of empty cards; each card that has no data says what will fill it and links to that step. |
| No budgets | Budgets leads with the "Start with a few budgets" suggestions from onboarding. |
| No transactions to review | Hide the review card and the badge; do not show "0". |
| Solo user | Hide the scope switch, avatars, sharing switches and "Who spent it". |
| Partner invited, not joined | Show "Invite pending" in Household with Resend and Cancel. |
| Bank connection broken | Warn banner on Accounts, Settings, More and the Advisor "can see" list; balances from that bank are marked "last updated <date>". |
| Left to spend is negative | Figure in `neg`, tag "Over", and the first attention row explains which part caused it. |
| Very large amounts | Hero figures step down one size instead of wrapping (up to `$1,000,000.00`). |
| Long lists | Transactions paginate or virtualise at 50 rows; tables keep a sticky header. |
| Loading | Skeleton blocks in the shape of each card (an `activity-feed-skeleton` already exists); never a full-page spinner after first load. |
| Sync in progress / stale | Sidebar status reads "Syncing…" then "Synced N min ago"; over 24 hours it turns `warn` with "Sync now". |
| Offline or request failed | Inline error in the card with Retry; keep the last good data visible and labelled. |
| Advisor limit reached | Composer is replaced by the "Free advisor this week" panel with the Plus link, as the app does today. |
| Longer languages | Buttons grow and wrap to two lines before truncating; segmented controls with four options may stack on mobile. |

## 8. Accessibility

- **Structure:** one `h1` per page, cards use `h2`, landmarks for `nav`, `main`, `aside`. Breadcrumbs on detail pages use `nav aria-label="Breadcrumb"`.
- **Focus order:** sidebar, page header actions, then content in reading order; side columns come after the main column. In the bottom sheet and any dialog, trap focus, close on Esc, return focus to the trigger.
- **Roles as drawn:** `aria-pressed` on segmented buttons, `role="switch"` with `aria-checked`, `aria-current` on the active nav item and onboarding step, `role="dialog" aria-modal` on the add sheet, `role="status"` on the reset confirmation and the invite summary.
- **Charts:** every chart and bar has a text alternative that states the numbers (as drawn on the left-to-spend bar, net worth line, path strip and six-month bars). Decorative icons are `aria-hidden`.
- **Not colour alone:** over, close, paid, private and projected each have text or a pattern (dashed, `~`) besides colour.
- **Targets:** 44px minimum everywhere; text no smaller than 12px.
- **Live updates:** announce inline saves and Advisor replies with a polite live region (**proposed**).
- **Keyboard (proposed):** `N` opens Add transaction when focus is not in a field; table rows are reachable with Tab and open with Enter.

## 9. Implementation notes for this codebase

- `utils/webLayout.ts`: swap the colour objects for the table in section 3, change `DISPLAY_FONT`, keep `WIDE_WEB_MIN_WIDTH` and `SIDEBAR_WIDTH`.
- `utils/paperScheme.ts` decides the scheme once at load and reloads on change. The Appearance control assumes live switching, which needs styles to read the scheme at render time (context or CSS variables on web).
- `components/web/WebShell.tsx` becomes `Sidebar` plus the mobile tab bar under 900px. Only dashboard, transactions, budget, settings and intro have wide layouts today; Bills, Accounts, Goals and Advisor need new `Web*` screens.
- Suggested build order: tokens and shell; Overview; Transactions with Add; Budgets with detail; Bills; Accounts with detail; Goals; Settings; Advisor; auth and onboarding; mobile widths throughout.

## 10. Open questions

1. Does the bank link return three months of history at first connect? Onboarding step 4 depends on it.
2. Which Advisor conversations does a partner see? The mocks assume shared-money ones are visible and personal ones are private.
3. Can imported transactions be deleted, or only hidden?
4. What are the real free-tier Advisor limit and the Plus price?
5. Are swipe actions wanted on mobile web at all?
