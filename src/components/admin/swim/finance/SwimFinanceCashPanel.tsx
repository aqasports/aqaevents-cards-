"use client";

import React, { useMemo, useState } from "react";
import { Card } from "@/components/admin/ui";
import { cashReportFor, type DeptInputs, type DeptKey } from "@/lib/aqa-departments";
import { SwimFinanceCashCharts } from "./SwimFinanceCashCharts";
import { makeFinanceT } from "./swim-finance-labels";
import type { CashWarningCode } from "@/lib/swim-finance-cash";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export interface SwimFinanceCashPanelProps {
  locale: string;
  inputs: DeptInputs;
  selected: readonly DeptKey[];
  receivablesDA: number | null; // null when Sports Academy is not ticked
}

export function SwimFinanceCashPanel(props: SwimFinanceCashPanelProps) {
  const t = makeFinanceT(props.locale);
  const [periodKey, setPeriodKey] = useState<string>("all");
  const { inputs, selected } = props;

  const season = useMemo(() => cashReportFor(inputs, { kind: "all" }, selected), [inputs, selected]);
  // A month picked for another selection may not exist in this one: fall back to the season.
  const activeKey = season.months.some((m) => m.monthKey === periodKey) ? periodKey : "all";
  const period = useMemo(
    () => (activeKey === "all" ? { kind: "all" as const } : { kind: "month" as const, monthKey: activeKey }),
    [activeKey]
  );
  const report = useMemo(() => cashReportFor(inputs, period, selected), [inputs, period, selected]);

  // The same period, one line per ticked department.
  const rows = useMemo(
    () => selected.map((k) => ({ k, r: cashReportFor(inputs, period, [k]) })),
    [inputs, period, selected]
  );

  const deptLabel = (k: DeptKey) =>
    k === "unassigned"
      ? t("deptUnassigned")
      : k === "sports"
      ? t("deptSports")
      : k === "events"
      ? t("deptEvents")
      : t("deptStore");

  const unassignedCount = inputs.expenses.filter((e) => !e.department).length;
  const profitTone = report.profitDA >= 0 ? "text-emerald-400" : "text-rose-400";
  const row = (name: string, value: number, strong = false) => (
    <div className={`flex items-center justify-between py-1.5 text-xs ${strong ? "font-bold text-white" : "text-slate-300"}`}>
      <span>{name}</span>
      <span className="font-mono">{fmt(value)}</span>
    </div>
  );

  return (
    <div className="space-y-5">
      <Card>
        <div className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                {t("title")} · {selected.map(deptLabel).join(" + ") || "-"}
              </h3>
              <p className="text-xs text-slate-400 max-w-2xl">{t("intro")}</p>
              <p className="text-[11px] text-slate-500 mt-1">{t("deptNote")}</p>
            </div>
            <label className="text-xs text-slate-400">
              <span className="block mb-1">{t("period")}</span>
              <select
                value={activeKey}
                onChange={(e) => setPeriodKey(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
              >
                <option value="all">{t("season")}</option>
                {season.months.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.monthKey}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
              <div className="text-[11px] text-slate-400">{t("income")}</div>
              <div className="text-lg font-black text-sky-300 font-mono">{fmt(report.totalIncomeDA)}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
              <div className="text-[11px] text-slate-400">{t("expenses")}</div>
              <div className="text-lg font-black text-orange-300 font-mono">{fmt(report.totalExpensesDA)}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
              <div className="text-[11px] text-slate-400">{t("profit")}</div>
              <div className={`text-lg font-black font-mono ${profitTone}`}>{fmt(report.profitDA)}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
              <div className="text-[11px] text-slate-400">{t("margin")}</div>
              <div className={`text-lg font-black font-mono ${profitTone}`}>{report.marginPct}%</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 divide-y divide-white/5">
              {row(t("subscriptions"), report.subscriptionsDA)}
              {row(t("eventsIncome"), report.eventsDA)}
              {row(t("equipmentSales"), report.equipmentSalesDA)}
              {row(t("income"), report.totalIncomeDA, true)}
            </div>
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 divide-y divide-white/5">
              {row(t("pool"), report.poolDA)}
              {row(t("coaches"), report.coachDA)}
              {row(t("bills"), report.billsDA)}
              {row(t("equipmentCost"), report.equipmentCostDA)}
              {row(t("expenses"), report.totalExpensesDA, true)}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {props.receivablesDA !== null && (
              <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
                <div className="text-slate-400">{t("receivables")}</div>
                <div className="font-mono font-bold text-amber-300">{fmt(props.receivablesDA)}</div>
              </div>
            )}
            <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
              <div className="text-slate-400">{t("pending")}</div>
              <div className="font-mono font-bold text-amber-300">{fmt(report.pendingBillsDA)}</div>
            </div>
            {selected.includes("store") && (
              <>
                <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
                  <div className="text-slate-400">
                    {t("reservedSales")} ({report.reservedCount})
                  </div>
                  <div className="font-mono font-bold text-amber-300">{fmt(report.reservedDA)}</div>
                </div>
                <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
                  <div className="text-slate-400">{t("creditSales")}</div>
                  <div className="font-mono font-bold text-slate-200">{report.creditSalesCount}</div>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <div className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">{t("byDeptTitle")}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <th className="py-2 px-2">{t("dept")}</th>
                  <th className="py-2 px-2 text-right">{t("income")}</th>
                  <th className="py-2 px-2 text-right">{t("expenses")}</th>
                  <th className="py-2 px-2 text-right">{t("profit")}</th>
                  <th className="py-2 px-2 text-right">{t("margin")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {[
                  ...rows.map(({ k, r }) => ({ key: k, name: deptLabel(k), r, strong: false })),
                  { key: "total", name: t("deptTotal"), r: report, strong: true },
                ].map(({ key, name, r, strong }) => (
                  <tr key={key} className={strong ? "font-bold" : ""}>
                    <td className="py-2 px-2 text-slate-200">{name}</td>
                    <td className="py-2 px-2 text-right font-mono text-sky-300">{fmt(r.totalIncomeDA)}</td>
                    <td className="py-2 px-2 text-right font-mono text-orange-300">{fmt(r.totalExpensesDA)}</td>
                    <td
                      className={`py-2 px-2 text-right font-mono font-bold ${
                        r.profitDA >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {fmt(r.profitDA)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-300">{r.marginPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <SwimFinanceCashCharts
        report={report}
        months={season.months}
        labels={{
          flowTitle: t("chartFlow"),
          monthsTitle: t("chartMonths"),
          income: t("income"),
          pool: t("pool").replace(/ \(.*\)$/, ""),
          coaches: t("coaches"),
          bills: t("bills"),
          equipmentCost: t("equipmentCost"),
          profit: t("profit"),
          inLabel: t("inCol"),
          outLabel: t("outCol"),
          empty: t("empty"),
        }}
      />

      <Card>
        <div className="p-5 space-y-2">
          <h3 className="text-sm font-bold text-white">{t("warnings")}</h3>
          {report.warnings.length === 0 ? (
            <p className="text-xs text-slate-400">{t("noWarnings")}</p>
          ) : (
            <ul className="space-y-1.5">
              {report.warnings.map((w) => (
                <li key={w.code} className="text-xs text-amber-300">
                  {w.count} {t(`w.${w.code satisfies CashWarningCode}`)}
                </li>
              ))}
            </ul>
          )}
          {unassignedCount > 0 && <p className="text-xs text-amber-300">{unassignedCount} {t("unassignedWarn")}</p>}
        </div>
      </Card>

      <Card>
        <div className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">{t("byMonth")}</h3>
          {season.months.length === 0 ? (
            <p className="text-xs text-slate-400">{t("empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                    <th className="py-2 px-2">{t("month")}</th>
                    <th className="py-2 px-2 text-right">{t("inCol")}</th>
                    <th className="py-2 px-2 text-right">{t("outCol")}</th>
                    <th className="py-2 px-2 text-right">{t("netCol")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {season.months.map((m) => (
                    <tr key={m.monthKey}>
                      <td className="py-2 px-2 font-mono text-slate-200">{m.monthKey}</td>
                      <td className="py-2 px-2 text-right font-mono text-sky-300">{fmt(m.incomeDA)}</td>
                      <td className="py-2 px-2 text-right font-mono text-orange-300">{fmt(m.expensesDA)}</td>
                      <td
                        className={`py-2 px-2 text-right font-mono font-bold ${
                          m.profitDA >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {fmt(m.profitDA)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

