/**
 * Alert.alert for the web.
 *
 * react-native-web ships `Alert.alert` as an empty function, so on the web
 * every error message, success notice and "Are you sure?" in the app silently
 * did nothing — and any action wired to an alert button never ran.
 *
 * `installWebAlert()` replaces that empty function with a real dialog, so the
 * existing `Alert.alert(title, message, buttons, options)` call sites work
 * unchanged. Native platforms are untouched.
 *
 * The dialog is built with plain DOM (not React) because Alert.alert is an
 * imperative API that can be called from anywhere, including outside a render.
 */
import { Alert, Platform } from 'react-native';
import type { AlertButton, AlertOptions } from 'react-native';

const OVERLAY_ATTR = 'data-web-alert';

type Queued = {
  title: string;
  message?: string;
  buttons: AlertButton[];
  options?: AlertOptions;
};

// Alerts fired while one is showing wait their turn, as they do on iOS.
const queue: Queued[] = [];
let showing = false;

function buttonColors(style: AlertButton['style']) {
  if (style === 'destructive') return { bg: '#dc2626', fg: '#ffffff', border: '#dc2626' };
  if (style === 'cancel') return { bg: 'transparent', fg: '#cbd5e1', border: '#475569' };
  return { bg: '#7c3aed', fg: '#ffffff', border: '#7c3aed' };
}

function showNext() {
  const next = queue.shift();
  if (!next) {
    showing = false;
    return;
  }
  showing = true;
  render(next);
}

function render({ title, message, buttons, options }: Queued) {
  const previouslyFocused = document.activeElement as HTMLElement | null;

  const overlay = document.createElement('div');
  overlay.setAttribute(OVERLAY_ATTR, '');
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    background: 'rgba(2, 6, 23, 0.72)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  } as Partial<CSSStyleDeclaration>);

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-modal', 'true');
  Object.assign(dialog.style, {
    width: '100%',
    maxWidth: '420px',
    maxHeight: '80vh',
    overflowY: 'auto',
    boxSizing: 'border-box',
    padding: '24px',
    borderRadius: '16px',
    background: '#1e1b3a',
    border: '1px solid #3b3566',
    color: '#f8fafc',
    boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)',
  } as Partial<CSSStyleDeclaration>);

  const heading = document.createElement('h2');
  heading.id = 'web-alert-title';
  heading.textContent = title;
  Object.assign(heading.style, { margin: '0', fontSize: '18px', fontWeight: '700', lineHeight: '1.3' });
  dialog.setAttribute('aria-labelledby', heading.id);
  dialog.appendChild(heading);

  if (message) {
    const body = document.createElement('p');
    body.id = 'web-alert-message';
    body.textContent = message;
    Object.assign(body.style, {
      margin: '10px 0 0',
      fontSize: '15px',
      lineHeight: '1.5',
      color: '#cbd5e1',
      whiteSpace: 'pre-wrap',
    });
    dialog.setAttribute('aria-describedby', body.id);
    dialog.appendChild(body);
  }

  const row = document.createElement('div');
  Object.assign(row.style, {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: '10px',
    marginTop: '22px',
  });
  dialog.appendChild(row);

  const close = (after?: () => void) => {
    document.removeEventListener('keydown', onKeyDown, true);
    overlay.remove();
    previouslyFocused?.focus?.();
    try {
      after?.();
    } finally {
      showNext();
    }
  };

  // Escape and a click outside behave like the cancel button when there is
  // one; otherwise they dismiss only if the caller allowed it (`cancelable`).
  const cancelButton = buttons.find((b) => b.style === 'cancel');
  const dismiss = () => {
    if (cancelButton) {
      close(() => cancelButton.onPress?.());
    } else if (options?.cancelable || buttons.length <= 1) {
      close(() => (buttons.length === 1 ? buttons[0].onPress?.() : options?.onDismiss?.()));
    }
  };

  const elements: HTMLButtonElement[] = [];
  // Cancel goes first (left), the way a two-button alert reads on iOS.
  const ordered = [...buttons].sort(
    (a, b) => Number(b.style === 'cancel') - Number(a.style === 'cancel'),
  );
  for (const button of ordered) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = button.text ?? 'OK';
    const c = buttonColors(button.style);
    Object.assign(el.style, {
      minHeight: '44px',
      padding: '0 18px',
      borderRadius: '10px',
      border: `1px solid ${c.border}`,
      background: c.bg,
      color: c.fg,
      fontSize: '15px',
      fontWeight: '600',
      cursor: 'pointer',
      fontFamily: 'inherit',
    } as Partial<CSSStyleDeclaration>);
    el.addEventListener('click', () => close(() => button.onPress?.()));
    row.appendChild(el);
    elements.push(el);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    // Keep Tab inside the dialog.
    if (event.key === 'Tab' && elements.length > 0) {
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) dismiss();
  });
  document.addEventListener('keydown', onKeyDown, true);

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  // Focus the safe choice: cancel when there is one, so Enter never confirms
  // a destructive action by accident; otherwise the only/primary button.
  const cancelEl = elements[ordered.findIndex((b) => b.style === 'cancel')];
  (cancelEl ?? elements[elements.length - 1])?.focus();
}

/** Same signature as React Native's Alert.alert. */
export function webAlert(
  title: string,
  message?: string,
  buttons?: AlertButton[],
  options?: AlertOptions,
): void {
  if (typeof document === 'undefined') return; // static rendering at build time
  queue.push({
    title: String(title ?? ''),
    message: message == null ? undefined : String(message),
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
    options,
  });
  if (!showing) showNext();
}

/** Call once at startup. Does nothing on iOS and Android. */
export function installWebAlert(): void {
  if (Platform.OS !== 'web') return;
  (Alert as { alert: typeof webAlert }).alert = webAlert;
}
