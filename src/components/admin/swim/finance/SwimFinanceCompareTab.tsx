"use client";

import React, { useMemo, useState } from "react";
import { Card } from "@/components/admin/ui";
import { cashReportFor, type DeptInputs, type DeptKey, type DeptReport } from "@/lib/aqa-departments";
import { compareCashReports, periodFromKey } from "@/lib/swim-finance-views";
import { CompareBars } from "./SwimFinanceCashCharts";
import { makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export function SwimFinanceCompareTab(props: { locale: string; inputs: DeptInputs; selected: readonly DeptKey[]; season: DeptReport }) {
  const t = makeFinanceT(props.locale);
  const past = props.season.months.map((m) => m.monthKey);
  const keys = [...past, ...props.season.futureMonths];
  // Default: latest month against the one before it. Both stay empty-safe when there is no data.
  const [pickedA, setA] = useState(past[past.length - 1] ?? "all");
  const [pickedB, setB] = useState(past[past.length - 2] ?? "all");
  const a = keys.includes(pickedA) ? pickedA : "all";
  const b = keys.includes(pickedB) ? pickedB : "all";
  const rows = useMemo(() => {
    const run = (key: string) =>
      key === "all"
        ? props.season
        : cashReportFor(props.inputs, periodFromKey(key), props.selected);
    return compareCashReports(run(a), run(b));
  }, [a, b, props.season, props.inputs, props.selected]);

  const select = (value: string, onChange: (v: string) => void, label: string) => (
    <label className="text-xs text-slate-400">
      <span className="block mb-1">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
      >
        <option value="all">{t("season")}</option>
        {keys.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
    </label>
  );

  const chartKeys = ["income", "pool", "coaches", "bills", "profit"];
  const nameOf = (key: string) => t(key === "income" ? "income" : key === "bills" ? "bills" : key);

  return (
    <Card>
      <div className="p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">{t("tabCompare")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("cmpIntro")}</p>
          </div>
          <div className="flex gap-3">
            {select(a, setA, t("periodA"))}
            {select(b, setB, t("periodB"))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                <th className="py-2 px-2" />
                <th className="py-2 px-2 text-right">{a === "all" ? t("season") : a}</th>
                <th className="py-2 px-2 text-right">{b === "all" ? t("season") : b}</th>
                <th className="py-2 px-2 text-right">{t("delta")}</th>
                <th className="py-2 px-2 text-right">{t("change")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((r) => {
                const strong = r.key === "income" || r.key === "expenses" || r.key === "profit";
                // For money out, a rise is bad. For money in and profit, a rise is good.
                const good = r.key === "income" || r.key === "profit" || r.key === "subscriptions" || r.key === "eventsIncome" || r.key === "equipmentSales";
                const up = r.deltaDA > 0;
                const tone =
                  r.deltaDA === 0 ? "text-slate-400" : up === good ? "text-emerald-400" : "text-rose-400";
                return (
                  <tr key={r.key} className={strong ? "font-bold" : ""}>
                    <td className="py-2 px-2 text-slate-200">{t(r.key)}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-200">{fmt(r.a)}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-200">{fmt(r.b)}</td>
                    <td className={`py-2 px-2 text-right font-mono ${tone}`}>
                      {r.deltaDA > 0 ? "+" : ""}
                      {fmt(r.deltaDA)}
                    </td>
                    <td className={`py-2 px-2 text-right font-mono ${tone}`}>
                      {r.pct === null ? t("noBase") : `${r.pct > 0 ? "+" : ""}${r.pct}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-slate-950/60 border border-white/5 p-4">
          <CompareBars
            empty={t("empty")}
            labelA={a === "all" ? t("season") : a}
            labelB={b === "all" ? t("season") : b}
            rows={rows.filter((r) => chartKeys.includes(r.key)).map((r) => ({ label: nameOf(r.key), a: r.a, b: r.b }))}
          />
        </div>
      </div>
    </Card>
  );
}
