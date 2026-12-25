"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";
import {
  DEFAULT_FINANCE_LEDGER_STATE,
  type FinanceCoachInput,
  type FinanceMemberInput,
  type SwimFinanceLedgerState,
} from "@/lib/swim-finance";
import {
  cashReportFor,
  DEPT_KEYS,
  type DeptInputs,
  type DeptKey,
  type DeptSaleInput,
  type InvoiceInput,
  type SessionExpenseInput,
} from "@/lib/aqa-departments";
import { buildMemberLedger } from "@/lib/swim-finance-views";
import type { PoolBordereau, SwimGroupReference } from "@/lib/swim-pool-dispatch";
import { SwimFinanceBillsTab } from "./SwimFinanceBillsTab";
import { SwimFinanceCashPanel } from "./SwimFinanceCashPanel";
import { SwimFinanceCompareTab } from "./SwimFinanceCompareTab";
import { SwimFinanceGoalsTab } from "./SwimFinanceGoalsTab";
import { SwimFinanceMembersTab } from "./SwimFinanceMembersTab";
import { SwimFinanceStatementTab } from "./SwimFinanceStatementTab";
import { financeLang, makeFinanceT } from "./swim-finance-labels";
import { createVersionedSaver } from "@/lib/versioned-save";

interface SwimFinanceDeskProps {
  members?: FinanceMemberInput[];
  // Kept for the callers that still pass groups. The cash numbers do not need them.
  groups?: SwimGroupReference[];
}

type SubTab = "cash" | "statement" | "compare" | "bills" | "goals" | "members";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export function SwimFinanceDesk({ members: propMembers, groups: propGroups }: SwimFinanceDeskProps) {
  const { locale } = useTranslations("swimFinance");
  return <SwimFinanceDeskInner locale={locale} propMembers={propMembers} needGroups={propGroups === undefined} />;
}

function SwimFinanceDeskInner(props: { locale: string; propMembers?: FinanceMemberInput[]; needGroups: boolean }) {
  const { propMembers } = props;
  const lang = financeLang(props.locale);
  const t = makeFinanceT(props.locale);
  const isRtl = lang === "ar";

  const [subTab, setSubTab] = useState<SubTab>("cash");
  const [selected, setSelected] = useState<readonly DeptKey[]>(DEPT_KEYS);
  const [members, setMembers] = useState<FinanceMemberInput[]>(propMembers || []);
  const [coaches, setCoaches] = useState<FinanceCoachInput[]>([]);
  const [invoices, setInvoices] = useState<InvoiceInput[]>([]);
  const [equipmentSales, setEquipmentSales] = useState<DeptSaleInput[]>([]);
  const [sessionExpenses, setSessionExpenses] = useState<SessionExpenseInput[]>([]);
  const [bordereaux, setBordereaux] = useState<PoolBordereau[]>([]);
  const [ledger, setLedger] = useState<SwimFinanceLedgerState>(DEFAULT_FINANCE_LEDGER_STATE);
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [saver] = useState(() => createVersionedSaver("/api/admin/swim/finance"));
  const [reloadKey, setReloadKey] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (propMembers !== undefined) setMembers(propMembers);
  }, [propMembers]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // One fetch on mount: ledger, coaches, invoices, bordereaux, equipment sales (members when the parent has none).
  useEffect(() => {
    const needMembers = propMembers === undefined || props.needGroups;
    fetch(`/api/admin/swim/finance${needMembers ? "?includeMembers=true" : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        setLoadFailed(!data);
        if (!data) return;
        saver.setVersion(data.ledgerVersion ?? null);
        if (data.ledger) setLedger(data.ledger);
        if (Array.isArray(data.coaches)) setCoaches(data.coaches);
        if (Array.isArray(data.invoices)) setInvoices(data.invoices);
        if (Array.isArray(data.bordereaux)) setBordereaux(data.bordereaux);
        if (Array.isArray(data.sessionExpenses)) setSessionExpenses(data.sessionExpenses);
        if (Array.isArray(data.equipmentSales)) setEquipmentSales(data.equipmentSales);
        if (needMembers && Array.isArray(data.members)) setMembers(data.members);
      })
      .catch(() => setLoadFailed(true));
  }, [propMembers, props.needGroups, saver, reloadKey]);

  const persistLedgerUpdate = useCallback(
    async (partial: Partial<SwimFinanceLedgerState>) => {
      const previousLedger = ledger;
      setLedger({ ...ledger, ...partial, updatedAt: new Date().toISOString() });
      setSaving(true);
      const failNotice =
        lang === "ar"
          ? "فشل الحفظ، لم يتم تسجيل التغيير"
          : lang === "en"
          ? "Save failed, the change was not recorded"
          : "Enregistrement echoue, la modification n'a pas ete prise en compte";
      try {
        const result = await saver.save(partial as Record<string, unknown>);
        if (result === "saved") return;
        setLedger(previousLedger);
        if (result === "failed") return showToast(failNotice);
        // Someone else saved first: show their copy so this change can be made again on top of it.
        setReloadKey((k) => k + 1);
        showToast(
          lang === "ar"
            ? "تغيرت البيانات من جهاز آخر، لم يحفظ التغيير. اعد ادخاله"
            : lang === "en"
            ? "Changed elsewhere, so this was not saved. Please redo it"
            : "Modifie ailleurs, rien n'a ete enregistre. Veuillez refaire la saisie"
        );
      } finally {
        setSaving(false);
      }
    },
    [ledger, showToast, lang, saver]
  );

  const inputs: DeptInputs = useMemo(
    () => ({
      members,
      invoices,
      equipmentSales,
      sessionExpenses,
      bordereaux,
      expenses: ledger.customExpenses || [],
    }),
    [members, invoices, equipmentSales, sessionExpenses, bordereaux, ledger.customExpenses]
  );
  const season = useMemo(() => cashReportFor(inputs, { kind: "all" }, selected), [inputs, selected]);
  const hasSports = selected.includes("sports");
  const toggle = (k: DeptKey) =>
    setSelected((prev) => DEPT_KEYS.filter((x) => (x === k ? !prev.includes(x) : prev.includes(x))));

  const exportCsv = () => {
    const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines: string[] = [];
    lines.push([q(t("dept")), q(selectionLabel)].join(","));
    lines.push([q(t("month")), q(t("income")), q(t("expenses")), q(t("profit"))].join(","));
    for (const m of season.months) lines.push([q(m.monthKey), m.incomeDA, m.expensesDA, m.profitDA].join(","));
    lines.push("");
    lines.push([q(t("season")), q(t("amount"))].join(","));
    const summary: Array<[string, number]> = [
      [t("subscriptions"), season.subscriptionsDA],
      [t("waiting"), season.waitingDA],
      [t("eventsIncome"), season.eventsDA],
      [t("equipmentSales"), season.equipmentSalesDA],
      [t("pool"), season.poolDA],
      [t("coaches"), season.coachDA],
      [t("bills"), season.billsDA],
      [t("equipmentCost"), season.equipmentCostDA],
      [t("profit"), season.profitDA],
      [t("reservedSales"), season.reservedDA],
    ];
    for (const [name, value] of summary) lines.push([q(name), value].join(","));
    if (hasSports) {
      lines.push("");
      lines.push([q(t("name")), q(t("swimId")), q(t("paidCol")), q(t("owedCol"))].join(","));
      for (const r of buildMemberLedger(members)) lines.push([q(r.fullName), q(r.swimId), r.paidDA, r.debtDA].join(","));
    }

    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aqa-bilan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deptLabel = (k: DeptKey) =>
    k === "unassigned"
      ? t("deptUnassigned")
      : k === "sports"
      ? t("deptSports")
      : k === "events"
      ? t("deptEvents")
      : t("deptStore");
  const selectionLabel = selected.map(deptLabel).join(" + ") || "-";
  const activeTab: SubTab = subTab === "members" && !hasSports ? "cash" : subTab;

  const tabs: Array<{ id: SubTab; label: string }> = [
    { id: "cash", label: t("tabCash") },
    { id: "statement", label: t("tabStatement") },
    { id: "compare", label: t("tabCompare") },
    { id: "bills", label: `${t("tabBills")} (${(ledger.customExpenses || []).length})` },
    { id: "goals", label: t("tabGoals") },
    ...(hasSports ? [{ id: "members" as const, label: `${t("tabMembers")} (${members.length})` }] : []),
  ];

  return (
    <div className="space-y-6" dir={isRtl ? "rtl" : "ltr"}>
      {loadFailed && (
        <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-950/90 p-4 text-sm font-semibold text-rose-200">
          {lang === "ar"
            ? "تعذر تحميل البيانات المالية. الارقام المعروضة غير صحيحة، اعد تحميل الصفحة."
            : lang === "en"
            ? "The finance data could not be loaded. The figures shown are not real: reload the page."
            : "Les donnees financieres n'ont pas pu etre chargees. Les chiffres affiches sont faux : rechargez la page."}
        </div>
      )}
      <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-slate-900 via-slate-900/95 to-sky-950/30 p-5 space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-white tracking-tight">{t("title")} · AQA</h2>
            <p className="text-xs text-slate-400 max-w-3xl">{t("subtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {toastMsg && (
              <span className="px-3 py-1.5 rounded-xl bg-rose-950/90 border border-rose-500/40 text-rose-300 text-xs font-semibold">
                {toastMsg}
              </span>
            )}
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              {t("print")}
            </Button>
            <Button variant="primary" size="sm" onClick={exportCsv}>
              {t("csv")}
            </Button>
          </div>
        </div>

        <fieldset className="flex flex-wrap items-center gap-1.5">
          <legend className="sr-only">{t("dept")}</legend>
          {DEPT_KEYS.map((k) => (
            <label
              key={k}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                selected.includes(k)
                  ? "bg-cyan-500/15 text-cyan-200 border-cyan-400/60"
                  : "bg-slate-900/90 text-slate-400 border-white/10"
              }`}
            >
              <input type="checkbox" checked={selected.includes(k)} onChange={() => toggle(k)} />
              {deptLabel(k)}
            </label>
          ))}
          <Button variant="secondary" size="sm" onClick={() => setSelected(DEPT_KEYS)}>
            {t("deptAll")}
          </Button>
        </fieldset>

        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === tab.id
                  ? "bg-sky-500 text-white shadow-[0_0_15px_rgba(14,165,233,0.4)]"
                  : "bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-white/10"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="print:hidden">
        {activeTab === "cash" && (
          <SwimFinanceCashPanel
            locale={props.locale}
            inputs={inputs}
            selected={selected}
          />
        )}
        {activeTab === "statement" && (
          <SwimFinanceStatementTab locale={props.locale} inputs={inputs} selected={selected} season={season} />
        )}
        {activeTab === "compare" && (
          <SwimFinanceCompareTab locale={props.locale} inputs={inputs} selected={selected} season={season} />
        )}
        {activeTab === "bills" && (
          <SwimFinanceBillsTab
            locale={props.locale}
            coaches={coaches}
            expenses={inputs.expenses}
            saving={saving}
            onSave={(next) => persistLedgerUpdate({ customExpenses: next })}
          />
        )}
        {activeTab === "goals" && (
          <SwimFinanceGoalsTab
            locale={props.locale}
            season={season}
            goals={ledger.goals}
            saving={saving}
            onSaveGoals={(goals) => persistLedgerUpdate({ goals })}
          />
        )}
        {activeTab === "members" && <SwimFinanceMembersTab locale={props.locale} members={members} />}
      </div>

      {/* Printed statement: plain black on white, season totals for the selected department. */}
      <div className="hidden print:block bg-white text-black p-8 space-y-4">
        <h1 className="text-xl font-black">
          {t("printTitle")} · {selectionLabel}
        </h1>
        <p className="text-xs">{t("printNote")}</p>
        <table className="w-full text-sm border border-black">
          <tbody>
            {[
              [t("subscriptions"), season.subscriptionsDA],
              [t("waiting"), season.waitingDA],
              [t("eventsIncome"), season.eventsDA],
              [t("equipmentSales"), season.equipmentSalesDA],
              [t("income"), season.totalIncomeDA],
              [t("pool"), season.poolDA],
              [t("coaches"), season.coachDA],
              [t("bills"), season.billsDA],
              [t("equipmentCost"), season.equipmentCostDA],
              [t("expenses"), season.totalExpensesDA],
              [t("profit"), season.profitDA],
            ].map(([name, value]) => (
              <tr key={String(name)} className="border-b border-black">
                <td className="p-2">{name}</td>
                <td className="p-2 text-right font-mono">{fmt(Number(value))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
