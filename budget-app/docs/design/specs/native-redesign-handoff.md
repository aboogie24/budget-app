# Handoff spec: CoupleFlow native app redesign (iPhone 18, Android, iPhone Duo)

Design canvas: https://claude.ai/artifact/HibingGWgqavJEFeFYNuRd (private to the owner; 117 artboards in total, 69 of them covered here: 24 iPhone 18, 24 Android, 21 iPhone Duo).
Written 2026-12-20. Scope: the native app (`app/(tabs)/*`, `app/onboarding/*`) on iPhone 18, Android phones and iPhone Duo.
Companion to [web-redesign-handoff.md](./web-redesign-handoff.md). Tokens, components, content rules and the three core ideas (one number first, actual versus projected, whose money) are defined there and are not repeated.

**How to read this.** *As drawn* means taken from the mocks. **Proposed** means not drawn, or drawn but not in the product today; confirm before building. **Estimate** means a device figure Apple has not published in a form I could read. Sample figures are illustrative.

## 1. Overview

The native app today is dark-only and glassmorphic (`utils/design-system.ts`). The redesign moves it onto the same light and dark token set as the web redesign, so one theme serves web and native.

| Area | Artboards (per platform unless noted) | Replaces / adds |
|---|---|---|
| Core | Overview, Transactions, Transaction detail, Budgets, Bills and calendar, Add transaction, Accounts, Goals, Advisor, More, Overview dark | `dashboard`, `budget`, `calendar`, `goals`, `ai-chat` |
| Settings | Settings, Household and sharing, Alerts | `settings` |
| Getting started | Welcome, Sign in, Setup 1 to 6 | `login`, `register`, `onboarding/*` |
| Add, keyboard up | Typing the amount, Typing who was paid | new |
| iPhone Duo, closed | Overview, Transactions, Welcome, Setup 1 and 3 | new |
| iPhone Duo, open | Home and bills, Transactions and detail, Budgets and Advisor, Accounts and goals, Settings and sharing, Home dark, Welcome, Setup 1 to 6 | new |
| iPhone Duo, open, portrait | Home and bills, Transactions and detail, Budgets | new |

Tab structure changes. Today: Home, Calendar, AI, Finance, Settings. As drawn: **Home, Activity, Add (centre action), Budgets, More**. Bills, Accounts, Goals, Advisor and Settings sit under More.

## 2. Devices and layout

| Device | Size used | Source |
|---|---|---|
| iPhone 18 Pro | 402 × 874 pt | Apple spec (2622 × 1206 px at 460 ppi) |
| Android phone | 412 × 915 dp | common large-phone baseline |
| iPhone Duo, outer display | 678 × 466 pt, wide | **Estimate**: App Store screenshot size 2034 × 1398 px, assuming 3x |
| iPhone Duo, inner display | 951 × 669 pt landscape, 669 × 951 pt portrait | **Estimate**: screenshot size 2853 × 2007 px, assuming 3x |

Do not hard-code any of these. Apple's Duo guidance is explicit: read the size of the space you are given (`onLayout`, `useWindowDimensions`), never `Dimensions.get('screen')`, device model, idiom or orientation, because the app is resized mid-session when the device folds.

### Phones (iPhone 18, Android)

- One column, 16pt side margins, 16pt gap between cards.
- Status bar, then a page header (title or the Household switch, 44pt actions on the right), then content, then the tab bar pinned to the bottom.
- Sub-pages (Transaction detail, Settings, Household, Alerts) replace the header with a back button and title.
- Add transaction is a bottom sheet over a dimmed Overview, corner radius 22pt on the top edge.

### iPhone Duo

Layout follows Apple's "Designing for iPhone Duo" guidance.

| State | Width class | Layout as drawn |
|---|---|---|
| Closed (outer display) | compact | One pane. Controls in a vertical strip on the trailing edge. |
| Open, landscape (inner) | regular | Two panes, leading 385pt and trailing fills. Same trailing strip. |
| Open, portrait (inner) | regular | Standard horizontal bars: status bar on top, tab bar at the bottom. Two panes stacked top and bottom, or one pane. |

**Trailing strip (closed, and open landscape).** Top to bottom, as Apple orders it: Dynamic Island (outer display only; the inner camera is hidden), status indicators, toolbar, tab bar.

- Width 68pt. **Estimate**: Apple gives no width.
- Toolbar: Add (accent, 48pt circle) on every screen; Search under it on the open display. Apple reserves the top of the strip for Back or Close, then prominent actions. Setup screens show only status indicators, no tab bar.
- Tab bar: four symbol-only items (Home, Activity, Budgets, More) in a capsule at the bottom of the strip. Apple asks for a symbol and a title on every item; the title is the accessibility label here because text labels force a horizontal bar.
- Each pane keeps its own title and actions at the top of the pane, as in Apple's Mail example.

**Pane pairs as drawn (open, landscape).** Overview + Bills; Transactions + selected transaction; Budgets + Advisor; Accounts + Goals; Settings + Household.

**Folding.** A split view collapses to its leading pane on the outer display and expands on the inner one. Keep scroll position and selection across the change. **Proposed**: when unfolding from a detail screen, show its parent list on the leading side.

Not drawn: half-folded poses, Split View with a second app, the folding region's safe area.

## 3. Tokens

Use the colour, type-scale, radius and spacing tokens from the web spec, section 3, unchanged. Native-only additions:

| Token | Value | Use |
|---|---|---|
| `font.ios` | system (SF Pro) | body text on iOS |
| `font.android` | Roboto | body text on Android |
| `font.display` | Space Grotesk 600 | amounts and page titles on both |
| `size.touch` | 44pt iOS, 48dp Android | minimum target |
| `radius.sheet` | 22 | top corners of bottom sheets |
| `radius.card` | 16 | cards and grouped lists |
| `tabbar.height` | 76 plus the home indicator | phone tab bar |
| `duo.strip` | 68 | trailing strip (**estimate**) |
| `duo.pane.leading` | 385 | leading pane, open landscape |

Dark mode is the same token set under the dark theme. Only Overview (iPhone, Android) and Duo Home are drawn dark; every other screen should follow from tokens.

## 4. Components

| Component | Variants | Notes |
|---|---|---|
| Tab bar | iOS, Android, Duo strip | iOS: five slots with a raised centre Add. Android: Material bar with a pill indicator, Add as a floating button above it. Duo: see section 2. Activity carries a count badge (14 to review). |
| Page header | root, sub-page | Root shows the Household switch or a title. Sub-page shows Back and a title. In a Duo pane the Back button is hidden and the title aligns left. |
| Grouped list | row, switch row, value row, destructive row | Used across Settings, Household, Alerts. Row minimum height 56. Value text sits before the chevron. Destructive rows use the negative colour and no chevron. |
| Switch | on, off | 51 × 31. Label and one line of help text to its left. |
| Status dot | ok, needs attention | Bank rows. Always paired with text ("Needs sign-in"). |
| Banner | warning, positive | "Northway Loans needs you to sign in again"; "Notifications are allowed". |
| Bottom sheet | full form, keyboard-up | See section 5. |
| Suggestion list | merchant row, new-name row | Under the "Paid to" field while typing. |
| Setup header | Back, six-segment progress, Skip | Skip hidden on steps 1 and 6. |
| Setup step list | done, current, upcoming | Duo open only, leading pane. |
| Choice card | selected, unselected | Together / Solo on setup step 1. |

Components shared with web (hero number, split bar, budget row, bill row, transaction row, goal card, advisor proposal card) are specified in the web spec, section 4.

## 5. States and interactions

| Element | State | Behaviour |
|---|---|---|
| Add sheet | Amount focused | Sheet shrinks to: type switch, amount, one summary line ("Blue Door Bistro · Dining out" / account · whose · date) with Edit, the budget-impact line, Save. Save stays directly above the keyboard. |
| Add sheet | "Paid to" focused | Field takes the sheet. Suggestions list under it, each showing the category and account it will fill. Last row keeps the typed text as a new name. Keyboard action key reads "done". |
| Add sheet | Save | Closes to Overview. **Proposed**: toast "Saved · Undo" for 5 seconds. |
| Setup | Continue / Back / Skip | Moves one step. Skip never blocks; skipped steps are reachable later in Settings. |
| Setup step 3 | Bank linked | Row shows "Linked · 4" in the positive colour. Bank sign-in opens in a system sheet. |
| Setup step 5 | Turn on notifications | Triggers the OS permission prompt. "Not now" continues without it. |
| Settings switches | Toggle | Applies immediately, no Save button. Sharing changes reach the partner's device at once. |
| Appearance | System / Light / Dark | Drawn as a three-way control; switching is not wired in the mock. |
| Bank row | Needs sign-in | Row action becomes "Reconnect"; the same warning appears at the top of Settings and More. |
| Duo setup, closed | Scroll | Content scrolls; Continue stays pinned to the bottom. |

**Proposed, not in the product today:** app lock with Face ID or fingerprint, "Lock after", hiding amounts in the app switcher and on the Lock Screen, quiet hours, a Home Screen widget, the read-only "What you can see of Riley's" list, leaving a household, merchant suggestions with visit counts, swipe actions on transaction rows.

Motion was not drawn. Use platform defaults for sheet, push and tab transitions, and honour Reduce Motion.

## 6. Platform differences

| Topic | iOS | Android |
|---|---|---|
| Sign-in order | Apple, then Google | Google, then Apple |
| Biometric wording | "Face ID" | "fingerprint or face" |
| Add | centre tab-bar button | floating action button |
| Back | header chevron, edge swipe | header arrow, system back |
| Widget wording | "Home Screen and Lock Screen widget" | "Home screen widget" |
| Permission copy | "Change this in iOS Settings" | "Change this in Android settings" |
| Bottom inset | home indicator | gesture bar; content needs 96dp bottom padding to clear the floating button |

Keyboards in the mocks are approximations; the system draws the real ones.

## 7. Edge cases (none drawn; all proposed)

- **Empty:** no accounts linked shows the "Link your banks" step in place of Overview's number. No transactions to review hides the review card.
- **Loading:** skeleton rows the height of the real rows. Never show a spinner over the hero number; show the last known value with "updating".
- **Offline:** banner "Showing balances from 4 min ago", Add still works and syncs later.
- **Long text:** merchant and account names truncate with an ellipsis on one line; amounts never truncate.
- **Large type:** rows grow in height; value text wraps under the title at the largest sizes. On the Duo strip, symbols scale but the strip stays one column.
- **One-person household:** hide "What Riley can see" and partner alerts; show "Invite someone".
- **Notification permission denied:** Alerts shows a warning banner and disables the "This phone" switch.
- **Duo, unfolding mid-task:** an open Add sheet stays open and re-centres; do not lose typed input.

## 8. Accessibility

- Targets at least 44pt (iOS) or 48dp (Android), including strip buttons.
- Duo strip tabs are symbol-only, so each needs an accessibility label and the selected one a selected trait.
- Switches expose role, state and the row title as their label.
- Setup progress exposes "Step 3 of 6, Banks"; the Duo step list marks the current step.
- Status never by colour alone: bank dots, budget states and the over-budget warning all carry text.
- Focus order follows reading order within a pane, leading pane before trailing pane, strip last.
- Text contrast was not measured, on web or native. Check body text against 4.5:1 in both themes before building.

## 9. Implementation notes for this codebase

- `utils/design-system.ts` is dark-only. Introduce the shared light and dark token set from the web spec and drive both from one theme provider; `utils/paperScheme.ts` reloads the page on change and should not be copied to native.
- `app/(tabs)/_layout.tsx` defines Home, Calendar, AI, Finance, Settings. Regroup to Home, Activity, Budgets, More, with Add as a modal route, and move Calendar, AI and Settings under More.
- Duo support depends on the SDK tier: Apple states apps on the iOS 27.1 SDK or later get the full display with bars moved to the side. Confirm the Expo and React Native versions that target it before scheduling Duo work.
- Build Duo from size, not device: one pane under a width breakpoint, two panes above it, and choose side strip versus bottom bar from the shape of the space.

## 10. Open questions

1. Duo point sizes, strip width and safe areas: confirm against Apple's design resources or the Xcode 27.1 simulator.
2. Which of the proposed Security and Alerts features (section 5) are in scope?
3. Does the tab regrouping (Calendar, AI and Settings under More) fit how people use the app today?
4. Placeholders still to fill: `[YOUR PRICE]`, `[YOUR EMAIL]`, `[YOUR LIMIT]`.
5. Not yet designed: Duo sign-in, Duo closed-display setup steps 2, 4, 5 and 6, Duo portrait for the remaining screens, dark mode beyond Overview, native forgot-password and invite-code entry, Android tablets and foldables.
