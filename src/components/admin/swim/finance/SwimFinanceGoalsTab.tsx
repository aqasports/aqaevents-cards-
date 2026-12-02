"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Card, Button, Input } from "@/components/admin/ui";
import type { SwimFinanceGoals } from "@/lib/swim-finance";
import type { CashReport } from "@/lib/swim-finance-cash";
import {
  goalProgressPct,
  monthlyBaseline,
  projectScenario,
  type Scenario,
} from "@/lib/swim-finance-views";
import { makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

function signed(n: number): string {
  return `${n > 0 ? "+" : ""}${fmt(n)}`;
}

function ProgressBar(props: { pct: number | null; noTarget: string; reached: string }) {
  if (props.pct === null) return <p className="text-[11px] text-slate-500">{props.noTarget}</p>;
  const width = Math.min(100, props.pct);
  return (
    <div className="space-y-1">
      <div className="h-2.5 rounded-full bg-slate-900 overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{ width: `${width}%`, background: props.pct >= 100 ? "#34d399" : "#38bdf8" }}
        />
      </div>
      <p className="text-[11px] text-slate-400">
        {props.pct}% {props.pct >= 100 ? props.reached : ""}
      </p>
    </div>
  );
}

export function SwimFinanceGoalsTab(props: {
  locale: string;
  season: CashReport;
  goals: SwimFinanceGoals;
  saving: boolean;
  onSaveGoals: (goals: SwimFinanceGoals) => void;
}) {
  const t = makeFinanceT(props.locale);
  const base = useMemo(() => monthlyBaseline(props.season), [props.season]);

  const [draft, setDraft] = useState({
    profit: String(props.goals.netProfitTargetDA || ""),
    income: String(props.goals.revenueTargetDA || ""),
    ratio: String(props.goals.maxExpenseRatioPct || ""),
  });
  useEffect(() => {
    setDraft({
      profit: String(props.goals.netProfitTargetDA || ""),
      income: String(props.goals.revenueTargetDA || ""),
      ratio: String(props.goals.maxExpenseRatioPct || ""),
    });
  }, [props.goals]);

  const [scenario, setScenario] = useState<Scenario>({
    incomeChangePct: 0,
    poolChangePct: 0,
    coachChangePct: 0,
    billsChangePct: 0,
    extraIncomeDA: 0,
  });
  const projected = useMemo(() => projectScenario(base, scenario), [base, scenario]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    props.onSaveGoals({
      ...props.goals,
      netProfitTargetDA: Math.max(0, Math.round(Number(draft.profit) || 0)),
      revenueTargetDA: Math.max(0, Math.round(Number(draft.income) || 0)),
      maxExpenseRatioPct: Math.max(0, Math.min(100, Number(draft.ratio) || 0)),
    });
  };

  const expenseRatio = base.incomeDA > 0 ? Math.round((base.expensesDA / base.incomeDA) * 1000) / 10 : null;
  const gap = base.expensesDA - base.incomeDA;

  const field = (key: "profit" | "income" | "ratio", label: string) => (
    <div>
      <label className="block text-[10px] font-semibold text-slate-400 mb-1">{label}</label>
      <Input type="number" min={0} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </div>
  );

  const scenarioField = (key: keyof Scenario, label: string) => (
    <div>
      <label className="block text-[10px] font-semibold text-slate-400 mb-1">{label}</label>
      <Input
        type="number"
        value={scenario[key] === 0 ? "" : String(scenario[key])}
        placeholder="0"
        onChange={(e) => setScenario({ ...scenario, [key]: Number(e.target.value) || 0 })}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      <Card>
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-white">{t("tabGoals")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("glIntro")}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              {t("basedOn")}: {base.monthsCount} {t("monthsWord")}
            </p>
          </div>

          <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            {field("profit", t("goalProfit"))}
            {field("income", t("goalIncome"))}
            {field("ratio", t("goalRatio"))}
            <Button type="submit" disabled={props.saving}>
              {t("saveGoals")}
            </Button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 space-y-2">
              <div className="text-[11px] text-slate-400">{t("goalProfit")}</div>
              <div className="font-mono font-bold text-white">{fmt(base.profitDA)}</div>
              <ProgressBar
                pct={goalProgressPct(base.profitDA, props.goals.netProfitTargetDA)}
                noTarget={t("noTarget")}
                reached={t("reached")}
              />
            </div>
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 space-y-2">
              <div className="text-[11px] text-slate-400">{t("goalIncome")}</div>
              <div className="font-mono font-bold text-white">{fmt(base.incomeDA)}</div>
              <ProgressBar
                pct={goalProgressPct(base.incomeDA, props.goals.revenueTargetDA)}
                noTarget={t("noTarget")}
                reached={t("reached")}
              />
            </div>
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 space-y-2">
              <div className="text-[11px] text-slate-400">{t("goalRatio")}</div>
              <div className="font-mono font-bold text-white">{expenseRatio === null ? "-" : `${expenseRatio}%`}</div>
              <p className="text-[11px] text-slate-400">
                {props.goals.maxExpenseRatioPct <= 0
                  ? t("noTarget")
                  : expenseRatio === null
                  ? t("noData")
                  : expenseRatio <= props.goals.maxExpenseRatioPct
                  ? t("reached")
                  : `> ${props.goals.maxExpenseRatioPct}%`}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-white/10 bg-slate-900/60 space-y-1">
            <div className="text-xs font-bold text-white">{t("breakEven")}</div>
            <div className="font-mono text-lg font-black text-sky-300">{fmt(base.expensesDA)}</div>
            <p className="text-[11px] text-slate-400">{t("breakEvenHelp")}</p>
            <p className={`text-xs font-semibold ${gap > 0 ? "text-amber-300" : "text-emerald-400"}`}>
              {base.monthsCount === 0 ? t("noData") : gap > 0 ? `${t("breakEvenGap")}: ${fmt(gap)}` : t("breakEvenOk")}
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">{t("simTitle")}</h3>
          {base.monthsCount === 0 ? (
            <p className="text-xs text-slate-400">{t("noData")}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
                {scenarioField("incomeChangePct", t("simIncome"))}
                {scenarioField("poolChangePct", t("simPool"))}
                {scenarioField("coachChangePct", t("simCoach"))}
                {scenarioField("billsChangePct", t("simBills"))}
                {scenarioField("extraIncomeDA", t("simExtra"))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5">
                  <div className="text-slate-400">{t("simCurrent")}</div>
                  <div className="font-mono font-bold text-white">{fmt(base.profitDA)}</div>
                  <div className="text-slate-500 font-mono">
                    {fmt(base.incomeDA)} / {fmt(base.expensesDA)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5">
                  <div className="text-slate-400">{t("simProjected")}</div>
                  <div className={`font-mono font-bold ${projected.profitDA >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {fmt(projected.profitDA)}
                  </div>
                  <div className="text-slate-500 font-mono">
                    {fmt(projected.incomeDA)} / {fmt(projected.expensesDA)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5">
                  <div className="text-slate-400">{t("simDelta")}</div>
                  <div
                    className={`font-mono font-bold ${
                      projected.deltaProfitDA >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {signed(projected.deltaProfitDA)}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
