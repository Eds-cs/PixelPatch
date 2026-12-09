// lib/confirm.js
// App-wide confirmation and notice dialogs, drawn by components/DialogHost.jsx
// (mounted once in app/_layout.jsx) on Android, iOS and web alike. Never use
// Alert.alert, window.confirm or window.alert in screens: call these instead.
import { router } from "expo-router";

let current = null;
const listeners = new Set();
let nextId = 1;

function show(dialog) {
  current = { id: nextId++, ...dialog };
  listeners.forEach((listener) => listener(current));
}

/** Used by DialogHost: closes the dialog that is open. */
export function closeDialog() {
  current = null;
  listeners.forEach((listener) => listener(null));
}

/** Used by DialogHost: follows the dialog that should be on screen. */
export function subscribeDialog(listener) {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

/**
 * Asks before running `onConfirm`. `confirmLabel` names the action
 * (verb + object, e.g. "Delete address"); `destructive` makes it red.
 * `onCancel` runs when the dialog is dismissed without confirming.
 */
export function confirmAction(
  title,
  message,
  onConfirm,
  { confirmLabel = "Confirm", cancelLabel = "Cancel", destructive = false, onCancel } = {}
) {
  show({ kind: "confirm", title, message, onConfirm, onCancel, confirmLabel, cancelLabel, destructive });
}

/** Shows a one-button notice. `tone`: "info" (default), "success" or "error". */
export function notify(title, message, { tone = "info", okLabel = "OK" } = {}) {
  show({ kind: "notice", title, message, tone, confirmLabel: okLabel });
}

/**
 * Asks before signing out; every sign-out button uses this. Afterwards the
 * home page opens (leaving first, so an account-only page doesn't bounce to
 * sign-in on its way out).
 */
export function confirmSignOut(logout) {
  confirmAction("Sign out?", "You'll need to sign in again to use PixelPatch on this device.", async () => {
    router.replace("/");
    await logout();
  }, {
    confirmLabel: "Sign out",
  });
}
