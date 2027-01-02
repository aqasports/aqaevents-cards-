"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, ConfirmModal, Input, PageHeader, SkeletonCard, Textarea } from "@/components/admin/ui";
import { callErp, useAppAccessLabels } from "./app-access-ui";

interface CoachAppSettings {
  loginOpen: boolean;
  announcement: string;
  reminderMinutes: number;
}

const URL = "/api/admin/swim/coach-app/settings";

/** Settings of the AQA Coaches app, each described by what the installed app really does with it. */
export function AppSettingsDesk() {
  const { L, dir } = useAppAccessLabels();
  const [saved, setSaved] = useState<CoachAppSettings | null>(null);
  const [form, setForm] = useState({ loginOpen: true, announcement: "", reminder: "" });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ text: string; tone: "success" | "danger" } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await callErp<CoachAppSettings>(URL);
      setSaved(data);
      setForm({ loginOpen: data.loginOpen, announcement: data.announcement, reminder: String(data.reminderMinutes) });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const minutes = Number(form.reminder);
  const badMinutes = !Number.isInteger(minutes) || minutes < 5 || minutes > 60;

  const save = async () => {
    setConfirming(false);
    setBusy(true);
    setResult(null);
    const next = { loginOpen: form.loginOpen, announcement: form.announcement, reminderMinutes: minutes };
    try {
      await callErp(URL, "PUT", next);
      setSaved(next);
      setResult({ text: L.settingsSaved, tone: "success" });
    } catch {
      setResult({ text: L.err_FAILED, tone: "danger" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={dir} className="max-w-2xl space-y-4">
      <PageHeader title={L.settingsTitle} />
      {failed && (
        <Alert tone="danger">
          <span className="me-3">{L.loadFailed}</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {L.retry}
          </Button>
        </Alert>
      )}
      {!saved ? (
        !failed && <SkeletonCard rows={5} />
      ) : (
        <Card>
          <form
            className="space-y-6"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (badMinutes) return;
              if (saved.loginOpen && !form.loginOpen) setConfirming(true);
              else void save();
            }}
          >
            <Textarea
              label={L.announcement}
              hint={L.announcementHint}
              maxLength={300}
              value={form.announcement}
              onChange={(event) => setForm({ ...form, announcement: event.target.value })}
            />
            <Input
              label={L.reminder}
              hint={L.reminderHint}
              error={badMinutes ? L.reminderBad : undefined}
              type="number"
              inputMode="numeric"
              min={5}
              max={60}
              value={form.reminder}
              onChange={(event) => setForm({ ...form, reminder: event.target.value })}
            />
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary)]"
                checked={form.loginOpen}
                onChange={(event) => setForm({ ...form, loginOpen: event.target.checked })}
              />
              <span>
                <span className="block text-sm font-medium text-[var(--foreground)]">{L.loginOpen}</span>
                <span className="mt-1 block text-xs text-[var(--muted)]">{L.loginOpenHint}</span>
              </span>
            </label>
            {result && <Alert tone={result.tone}>{result.text}</Alert>}
            <Button type="submit" loading={busy}>
              {L.save}
            </Button>
          </form>
        </Card>
      )}
      <ConfirmModal
        isOpen={confirming}
        title={L.loginOpen}
        message={L.loginOffText}
        confirmLabel={L.confirm}
        cancelLabel={L.cancel}
        isDanger
        onConfirm={() => void save()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
