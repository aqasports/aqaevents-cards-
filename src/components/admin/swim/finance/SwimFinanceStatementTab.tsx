"use client";

import React, { useMemo, useState } from "react";
import { Card } from "@/components/admin/ui";
import { type CashLine } from "@/lib/swim-finance-cash";
import { cashReportFor, type DeptInputs, type DeptKey, type DeptReport } from "@/lib/aqa-departments";
import { periodFromKey } from "@/lib/swim-finance-views";
import { CostSplitBar } from "./SwimFinanceCashCharts";
import { categoryLabel, makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

function Section(props: {
  title: string;
  total: number;
  tone: string;
  lines: CashLine[];
  noLines: string;
  sign: "+" | "-";
}) {
  return (
    <details className="rounded-xl bg-slate-950/60 border border-white/5 group">
      <summary className="flex items-center justify-between gap-3 p-3 cursor-pointer text-xs list-none">
        <span className="font-semibold text-slate-200">{props.title}</span>
        <span className={`font-mono font-bold ${props.tone}`}>
          {props.sign}
          {fmt(props.total)}
        </span>
      </summary>
      <div className="px-3 pb-3">
        {props.lines.length === 0 ? (
          <p className="text-xs text-slate-500">{props.noLines}</p>
        ) : (
          <ul className="divide-y divide-white/5 text-xs">
            {props.lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-slate-300">
                  <span className="font-mono text-slate-500 mr-2">{l.monthKey}</span>
                  {l.label}
                </span>
                <span className="font-mono text-slate-200">{fmt(l.amountDA)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

function totalRow(label: string, value: number, tone: string) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2.5 text-sm font-bold">
      <span className="text-white">{label}</span>
      <span className={`font-mono ${tone}`}>{fmt(value)}</span>
    </div>
  );
}

export function SwimFinanceStatementTab(props: { locale: string; inputs: DeptInputs; selected: readonly DeptKey[]; season: DeptReport }) {
  const t = makeFinanceT(props.locale);
  const [periodKey, setPeriodKey] = useState("all");
  const monthKeys = [...props.season.months.map((m) => m.monthKey), ...props.season.futureMonths];
  const activeKey = monthKeys.includes(periodKey) ? periodKey : "all";
  const report = useMemo(
    () =>
      activeKey === "all"
        ? props.season
        : cashReportFor(props.inputs, periodFromKey(activeKey), props.selected),
    [activeKey, props.season, props.inputs, props.selected]
  );

  const billsByCategory = Object.entries(report.billsByCategory);
  const profitTone = report.profitDA >= 0 ? "text-emerald-400" : "text-rose-400";

  return (
    <Card>
      <div className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">{t("tabStatement")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("stIntro")}</p>
          </div>
          <label className="text-xs text-slate-400">
            <span className="block mb-1">{t("period")}</span>
            <select
              value={activeKey}
              onChange={(e) => setPeriodKey(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
            >
              <option value="all">{t("season")}</option>
              {monthKeys.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
        </div>

        <h4 className="text-xs font-bold uppercase tracking-wider text-sky-300">{t("stIncome")}</h4>
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-xl bg-slate-950/60 border border-white/5 p-3 text-xs">
            <span className="text-slate-200">{t("subscriptions")}</span>
            <span className="font-mono font-bold text-sky-300">+{fmt(report.subscriptionsDA)}</span>
          </div>
          {report.waitingDA > 0 && (
            <p className="px-3 text-[11px] text-slate-400">
              {t("received")}: {fmt(report.subscriptionsDA - report.waitingDA)} · {t("waiting")}: {fmt(report.waitingDA)}
            </p>
          )}
          <div className="flex items-center justify-between rounded-xl bg-slate-950/60 border border-white/5 p-3 text-xs">
            <span className="text-slate-200">{t("eventsIncome")}</span>
            <span className="font-mono font-bold text-sky-300">+{fmt(report.eventsDA)}</span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-950/60 border border-white/5 p-3 text-xs">
            <span className="text-slate-200">{t("equipmentSales")}</span>
            <span className="font-mono font-bold text-sky-300">+{fmt(report.equipmentSalesDA)}</span>
          </div>
          {totalRow(t("income"), report.totalIncomeDA, "text-sky-300")}
        </div>

        <h4 className="text-xs font-bold uppercase tracking-wider text-orange-300 pt-2">{t("stCosts")}</h4>
        <div className="space-y-2">
          <Section
            title={`${t("pool")} / ${t("stPoolLines")}`}
            total={report.poolDA}
            tone="text-orange-300"
            lines={report.poolLines}
            noLines={t("stNoLines")}
            sign="-"
          />
          <Section
            title={`${t("coaches")} / ${t("stCoachLines")}`}
            total={report.coachDA}
            tone="text-orange-300"
            lines={report.coachLines}
            noLines={t("stNoLines")}
            sign="-"
          />
          {billsByCategory.map(([cat, total]) => (
            <Section
              key={cat}
              title={`${t("stBillLines")} / ${categoryLabel(props.locale, cat)}`}
              total={total}
              tone="text-orange-300"
              // A return fee comes from a store order, whose label is only the order.
              lines={report.billLines
                .filter((l) => l.category === cat)
                .map((l) => (l.id.startsWith("return_") ? { ...l, label: `${t("returnFee")} - ${l.label}` } : l))}
              noLines={t("stNoLines")}
              sign="-"
            />
          ))}
          <div className="flex items-center justify-between rounded-xl bg-slate-950/60 border border-white/5 p-3 text-xs">
            <span className="text-slate-200">{t("equipmentCost")}</span>
            <span className="font-mono font-bold text-orange-300">-{fmt(report.equipmentCostDA)}</span>
          </div>
          {totalRow(t("expenses"), report.totalExpensesDA, "text-orange-300")}
        </div>

        {totalRow(`${t("profit")} (${t("margin")} ${report.marginPct}%)`, report.profitDA, profitTone)}

        <div className="rounded-xl bg-slate-950/60 border border-white/5 p-4 space-y-3">
          <h4 className="text-xs font-bold text-slate-200">{t("stSplit")}</h4>
          <CostSplitBar
            empty={t("empty")}
            items={[
              { label: t("pool"), value: report.poolDA },
              { label: t("coaches"), value: report.coachDA },
              ...billsByCategory.map(([cat, v]) => ({ label: categoryLabel(props.locale, cat), value: v })),
              { label: t("equipmentCost"), value: report.equipmentCostDA },
            ]}
          />
        </div>
      </div>
    </Card>
  );
}
