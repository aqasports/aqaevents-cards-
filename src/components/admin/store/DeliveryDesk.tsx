"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, SkeletonCard } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";
import { SaveBar, type Message } from "./SaveBar";
import { ratesToSend, toRateDraft, type Rate, type RateDraft } from "./settings-input";
import { storeError, storeLabel, type StoreKey } from "./store-labels";
import { post } from "./store-post";

// The price of delivery per wilaya. Staff look; only the super admin changes.

const byCode = (rates: Rate[]) => [...rates].sort((a, b) => a.wilaya_code - b.wilaya_code);

export function DeliveryDesk({ canEdit }: { canEdit: boolean }) {
  const { locale: lang, dir } = useTranslations();
  const l = (key: StoreKey, values?: Record<string, string | number>) => storeLabel(lang, key, values);

  const [saved, setSaved] = useState<Rate[] | null>(null);
  const [rows, setRows] = useState<RateDraft[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const show = (rates: Rate[]) => {
    setSaved(byCode(rates));
    setRows(byCode(rates).map(toRateDraft));
  };

  const load = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/store/delivery", { cache: "no-store" });
      const answer = await res.json().catch(() => null);
      if (res.ok && answer?.rates) {
        show(answer.rates);
        setProblem(null);
      } else setProblem(String(answer?.error ?? "store unavailable"));
    } catch {
      setProblem("store unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (problem === "store not connected") {
    return <EmptyState title={l("notConnected")} description={l("notConnectedHint")} />;
  }

  const built = ratesToSend(rows, saved ?? []);
  const change = (index: number, changes: Partial<RateDraft>) => {
    setMessage(null);
    setRows((now) => now.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  };

  const save = async () => {
    if (busy) return;
    if ("error" in built) return setMessage({ tone: "danger", text: l(built.error, built.values) });
    setBusy(true);
    setMessage(null);
    const answer = await post("/api/admin/store/delivery", built);
    setBusy(false);
    if ("error" in answer) {
      setMessage({ tone: "danger", text: answer.error === "store unavailable" ? l("serr_unavailable") : storeError(lang, answer.error) });
      return;
    }
    show(answer.data.rates as Rate[]);
    setMessage({ tone: "success", text: l("dSaved") });
  };

  return (
    <div dir={dir}>
      <PageHeader
        title={l("dTitle")}
        description={l("dSubtitle")}
        action={
          <Button variant="secondary" loading={loading} onClick={() => void load()}>
            {l("refresh")}
          </Button>
        }
      />

      <div className="mb-3 space-y-2">
        {problem && (
          <Alert tone="warning">{problem === "store unavailable" ? l("shopDown") : storeError(lang, problem)}</Alert>
        )}
        {!canEdit && <p className="text-xs text-[var(--muted)]">{l("ownerOnly")}</p>}
      </div>

      {saved === null && loading && <SkeletonCard rows={4} />}
      {saved && rows.length === 0 && <EmptyState title={l("dEmpty")} />}
      {saved && (
        <>
          <fieldset disabled={!canEdit || busy} className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((row, i) => (
              <Card key={i} className="space-y-3 text-sm">
                {row.isNew ? (
                  <div className="grid grid-cols-[6rem_1fr] gap-2">
                    <Input label={l("dNumber")} dir="ltr" inputMode="numeric" value={row.code} onChange={(e) => change(i, { code: e.target.value })} />
                    <Input label={l("dName")} value={row.name} onChange={(e) => change(i, { name: e.target.value })} />
                  </div>
                ) : (
                  <h3 className="flex gap-2 font-bold text-[var(--foreground)]">
                    <bdi className="tabular-nums">{row.code.padStart(2, "0")}</bdi>
                    <bdi>{row.name}</bdi>
                  </h3>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Input label={l("dHome")} dir="ltr" inputMode="numeric" value={row.home} onChange={(e) => change(i, { home: e.target.value })} />
                  <Input label={l("dDesk")} dir="ltr" inputMode="numeric" value={row.desk} onChange={(e) => change(i, { desk: e.target.value })} />
                </div>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={row.active} onChange={(e) => change(i, { active: e.target.checked })} />
                  {l("dActive")}
                </label>
                {row.isNew && (
                  <Button variant="ghost" onClick={() => setRows((now) => now.filter((_, j) => j !== i))}>
                    {l("fRemovePhoto")}
                  </Button>
                )}
              </Card>
            ))}
          </fieldset>
          {canEdit && (
            <>
              <Button
                variant="secondary"
                className="mt-3 w-full"
                disabled={busy}
                onClick={() => setRows((now) => [...now, { code: "", name: "", home: "", desk: "", active: true, isNew: true }])}
              >
                {l("dAdd")}
              </Button>
              <SaveBar
                message={message}
                label={l("dSave")}
                busy={busy}
                disabled={"rates" in built && built.rates.length === 0}
                onSave={() => void save()}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
