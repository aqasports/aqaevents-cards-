"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where Tab should jump to keep focus inside the dialog, or null to let the browser move it. */
export function wrapFocusTarget<T>(focusables: T[], active: T | null, shift: boolean): T | null {
  if (focusables.length === 0) return null;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const inside = active !== null && focusables.includes(active);
  if (shift && (active === first || !inside)) return last;
  if (!shift && (active === last || !inside)) return first;
  return null;
}

/**
 * Modal focus contract (WCAG 2.4.3): on mount, focus moves into the dialog; Tab and
 * Shift+Tab stay inside; on unmount, focus returns to the control that opened it.
 * Runs once per mount so parent re-renders never steal focus from a field being typed in.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    const dialog = ref.current;
    if (!active || !dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    const list = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));

    if (!dialog.contains(document.activeElement)) {
      // Prefer a field the page marked autoFocus, else the first form control, else the dialog itself.
      const target =
        dialog.querySelector<HTMLElement>("[autofocus]") ??
        dialog.querySelector<HTMLElement>("input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])") ??
        dialog;
      target.focus({ preventScroll: true });
    }

    function onKey(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const target = wrapFocusTarget(list(), document.activeElement as HTMLElement | null, event.shiftKey);
      if (target) {
        event.preventDefault();
        target.focus();
      }
    }
    dialog.addEventListener("keydown", onKey);
    return () => {
      dialog.removeEventListener("keydown", onKey);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref, active]);
}
