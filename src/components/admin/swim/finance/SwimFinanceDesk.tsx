"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { Button } from "@/components/admin/ui";
import {
  DEFAULT_FINANCE_LEDGER_STATE,
  type FinanceEquipmentSaleInput,
  type FinanceMemberInput,
  type SwimFinanceLedgerState,
} from "@/lib/swim-finance";
import { computeCashReport } from "@/lib/swim-finance-cash";
import { buildMemberLedger, type CashInputs } from "@/lib/swim-finance-views";
import { getMemberPaymentSituation } from "@/lib/swim-groups";
import type { PoolBordereau, SwimGroupReference } from "@/lib/swim-pool-dispatch";
import { SwimFinanceBillsTab } from "./SwimFinanceBillsTab";
import { SwimFinanceCashPanel } from "./SwimFinanceCashPanel";
import { SwimFinanceCompareTab } from "./SwimFinanceCompareTab";
import { SwimFinanceGoalsTab } from "./SwimFinanceGoalsTab";
import { SwimFinanceMembersTab } from "./SwimFinanceMembersTab";
import { SwimFinanceStatementTab } from "./SwimFinanceStatementTab";
import { financeLang, makeFinanceT } from "./swim-finance-labels";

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
  const props = { locale, needGroups: propGroups === undefined };
  const lang = financeLang(props.locale);
  const t = makeFinanceT(props.locale);
  const isRtl = lang === "ar";

  const [subTab, setSubTab] = useState<SubTab>("cash");
  const [members, setMembers] = useState<FinanceMemberInput[]>(propMembers || []);
  const [equipmentSales, setEquipmentSales] = useState<FinanceEquipmentSaleInput[]>([]);
  const [bordereaux, setBordereaux] = useState<PoolBordereau[]>([]);
  const [ledger, setLedger] = useState<SwimFinanceLedgerState>(DEFAULT_FINANCE_LEDGER_STATE);
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (propMembers !== undefined) setMembers(propMembers);
  }, [propMembers]);

  // One fetch on mount: ledger, bordereaux, equipment sales (and members when the parent has none).
  useEffect(() => {
    const needMembers = propMembers === undefined || props.needGroups;
    fetch(`/api/admin/swim/finance${needMembers ? "?includeMembers=true" : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.ledger) setLedger(data.ledger);
        if (Array.isArray(data.bordereaux)) setBordereaux(data.bordereaux);
        if (Array.isArray(data.equipmentSales)) setEquipmentSales(data.equipmentSales);
        if (needMembers && Array.isArray(data.members)) setMembers(data.members);
      })
      .catch(() => {});
  }, [propMembers, props.needGroups]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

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
        const res = await fetch("/api/admin/swim/finance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(partial),
        });
        if (!res.ok) {
          setLedger(previousLedger);
          showToast(failNotice);
        }
      } catch {
        setLedger(previousLedger);
        showToast(failNotice);
      } finally {
        setSaving(false);
      }
    },
    [ledger, showToast, lang]
  );

  const inputs: CashInputs = useMemo(
    () => ({
      payments: members.flatMap((m) => (Array.isArray(m.payments) ? m.payments : [])),
      equipmentSales,
      bordereaux,
      expenses: ledger.customExpenses || [],
    }),
    [members, equipmentSales, bordereaux, ledger.customExpenses]
  );
  const season = useMemo(() => computeCashReport({ ...inputs, period: { kind: "all" } }), [inputs]);

  // Indicative only: the existing per-member debt rule, summed. Never part of profit.
  const receivablesDA = useMemo(
    () =>
      members.reduce((sum, m) => {
        const sit = getMemberPaymentSituation(m);
        return sit.isLinkedToPayment ? sum + Math.max(0, sit.debt) : sum;
      }, 0),
    [members]
  );

  const exportCsv = () => {
    const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines: string[] = [];
    lines.push([q(t("month")), q(t("income")), q(t("expenses")), q(t("profit"))].join(","));
    for (const m of season.months) lines.push([q(m.monthKey), m.incomeDA, m.expensesDA, m.profitDA].join(","));
    lines.push("");
    lines.push([q(t("season")), q(t("amount"))].join(","));
    const summary: Array<[string, number]> = [
      [t("subscriptions"), season.subscriptionsDA],
      [t("equipmentSales"), season.equipmentSalesDA],
      [t("pool"), season.poolDA],
      [t("coaches"), season.coachDA],
      [t("bills"), season.billsDA],
      [t("equipmentCost"), season.equipmentCostDA],
      [t("profit"), season.profitDA],
    ];
    for (const [name, value] of summary) lines.push([q(name), value].join(","));
    lines.push("");
    lines.push([q(t("name")), q(t("swimId")), q(t("paidCol")), q(t("owedCol"))].join(","));
    for (const r of buildMemberLedger(members)) lines.push([q(r.fullName), q(r.swimId), r.paidDA, r.debtDA].join(","));

    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aqa-swim-bilan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: SubTab; label: string }> = [
    { id: "cash", label: t("tabCash") },
    { id: "statement", label: t("tabStatement") },
    { id: "compare", label: t("tabCompare") },
    { id: "bills", label: `${t("tabBills")} (${(ledger.customExpenses || []).length})` },
    { id: "goals", label: t("tabGoals") },
    { id: "members", label: `${t("tabMembers")} (${members.length})` },
  ];

  return (
    <div className="space-y-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-slate-900 via-slate-900/95 to-sky-950/30 p-5 space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-white tracking-tight">{t("title")} · AQA Swim</h2>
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

        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                subTab === tab.id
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
        {subTab === "cash" && (
          <SwimFinanceCashPanel
            locale={props.locale}
            payments={inputs.payments}
            equipmentSales={equipmentSales}
            bordereaux={bordereaux}
            expenses={inputs.expenses}
            receivablesDA={receivablesDA}
            saving={saving}
            onSaveExpenses={(next) => persistLedgerUpdate({ customExpenses: next })}
          />
        )}
        {subTab === "statement" && (
          <SwimFinanceStatementTab locale={props.locale} inputs={inputs} season={season} />
        )}
        {subTab === "compare" && <SwimFinanceCompareTab locale={props.locale} inputs={inputs} season={season} />}
        {subTab === "bills" && (
          <SwimFinanceBillsTab
            locale={props.locale}
            expenses={inputs.expenses}
            saving={saving}
            onSave={(next) => persistLedgerUpdate({ customExpenses: next })}
          />
        )}
        {subTab === "goals" && (
          <SwimFinanceGoalsTab
            locale={props.locale}
            season={season}
            goals={ledger.goals}
            saving={saving}
            onSaveGoals={(goals) => persistLedgerUpdate({ goals })}
          />
        )}
        {subTab === "members" && <SwimFinanceMembersTab locale={props.locale} members={members} />}
      </div>

      {/* Printed statement: plain black on white, season totals from the same cash report. */}
      <div className="hidden print:block bg-white text-black p-8 space-y-4">
        <h1 className="text-xl font-black">{t("printTitle")}</h1>
        <p className="text-xs">{t("printNote")}</p>
        <table className="w-full text-sm border border-black">
          <tbody>
            {[
              [t("subscriptions"), season.subscriptionsDA],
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
