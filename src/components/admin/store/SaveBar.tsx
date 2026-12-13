"use client";

import { Alert, Button } from "@/components/admin/ui";

export type Message = { tone: "success" | "warning" | "danger"; text: string };

/** The save button of a long form, above the phone's bottom menu, with what the last save said. */
export function SaveBar({
  message,
  label,
  busy,
  disabled,
  onSave,
}: {
  message: Message | null;
  label: string;
  busy: boolean;
  disabled: boolean;
  onSave: () => void;
}) {
  return (
    <div className="sticky z-30 mt-4 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <Button className="w-full" loading={busy} disabled={disabled} onClick={onSave}>
        {label}
      </Button>
    </div>
  );
}
