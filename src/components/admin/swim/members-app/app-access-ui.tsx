"use client";

import { useState } from "react";
import { Badge, Button } from "@/components/admin/ui";
import { useLocale } from "@/lib/i18n";
import type { AppAccessState } from "@/lib/app-access";
import { APP_ACCESS_LABELS, type AppAccessLabels } from "./app-access-labels";

export const useAppAccessLabels = () => {
  const { locale, dir } = useLocale();
  return { L: APP_ACCESS_LABELS[locale], locale, dir };
};

const STATE_TONE = {
  none: "default",
  invited: "info",
  expired: "warning",
  never: "info",
  connected: "success",
  signed_out: "default",
  blocked: "danger",
} as const satisfies Record<AppAccessState, string>;

export const StateBadge = ({ state, L }: { state: AppAccessState; L: AppAccessLabels }) => (
  <Badge tone={STATE_TONE[state]}>{L[`state_${state}`]}</Badge>
);

/** Calls an ERP route. Throws the error code or text of the server; "FAILED" when it gave none. */
export async function callErp<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error || "FAILED");
  return data as T;
}

export const errorLabel = (err: unknown, L: AppAccessLabels) =>
  L[`err_${err instanceof Error ? err.message : ""}` as keyof AppAccessLabels] ?? L.err_FAILED;

export function CopyButton({ text, label, L }: { text: string; label: string; L: AppAccessLabels }) {
  const [result, setResult] = useState<"copied" | "copyFailed" | null>(null);
  return (
    <>
      <Button
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setResult("copied"),
            () => setResult("copyFailed")
          )
        }
      >
        {result === "copied" ? L.copied : label}
      </Button>
      <span role="status" className={result === "copyFailed" ? "text-sm text-[var(--danger-text)]" : "sr-only"}>
        {result ? L[result] : ""}
      </span>
    </>
  );
}

export const WhatsAppLink = ({ href, L }: { href: string; L: AppAccessLabels }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
  >
    {L.openWhatsapp}
  </a>
);

/** A button that first says what will happen, then asks. */
export function AskButton({
  label,
  text,
  danger,
  busy,
  onConfirm,
  L,
}: {
  label: string;
  text: string;
  danger?: boolean;
  busy: boolean;
  onConfirm: () => void;
  L: AppAccessLabels;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={label} className="w-full space-y-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-2)] p-3">
      <p className="text-sm text-[var(--foreground)]">{text}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={danger ? "danger" : "primary"}
          loading={busy}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {label}
        </Button>
        <Button size="sm" variant="ghost" autoFocus onClick={() => setAsking(false)}>
          {L.cancel}
        </Button>
      </div>
    </div>
  );
}
