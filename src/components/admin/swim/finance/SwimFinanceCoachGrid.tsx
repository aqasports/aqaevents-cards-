"use client";

import React, { useMemo, useState } from "react";
import { Card, Button, Input } from "@/components/admin/ui";
import type { FinanceCoachInput, SwimCustomExpense } from "@/lib/swim-finance";
import { cashMonthKey } from "@/lib/swim-finance-cash";
import { DEPARTMENTS, setCoachMonth, type Department } from "@/lib/aqa-departments";
import { makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

/** Every month from one YYYY-MM key to another, inclusive. */
function monthsBetween(fromKey: string, toKey: string): string[] {
  const [fy, fm] = fromKey.split("-").map(Number);
  const [ty, tm] = toKey.split("-").map(Number);
  const out: string[] = [];
  for (let y = fy, m = fm; y < ty || (y === ty && m <= tm); ) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** From the earliest recorded month up to the current month, at most 24 columns. */
function gridMonths(expenses: SwimCustomExpense[]): string[] {
  const now = cashMonthKey(new Date()) ?? "2026-01";
  const earliest = expenses.reduce<string | null>(
    (min, e) => (e.monthKey && (!min || e.monthKey < min) ? e.monthKey : min),
    null
  );
  const months = monthsBetween(earliest && earliest < now ? earliest : now, now);
  return months.length > 24 ? months.slice(-24) : months;
}

export function SwimFinanceCoachGrid(props: {
  locale: string;
  coaches: FinanceCoachInput[];
  expenses: SwimCustomExpense[];
  saving: boolean;
  onSave: (next: SwimCustomExpense[]) => void;
}) {
  const t = makeFinanceT(props.locale);
  const months = useMemo(() => gridMonths(props.expenses), [props.expenses]);
  const [department, setDepartment] = useState<Department>("sports");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newMonth, setNewMonth] = useState("");
  const monthForNew = newMonth || months[months.length - 1];

  const deptLabel = (d: Department) => t(d === "sports" ? "deptSports" : d === "events" ? "deptEvents" : "deptStore");

  // Rows: every active coach, plus any name already entered for this department.
  const names = useMemo(() => {
    const set = new Map<string, string>();
    for (const c of props.coaches) {
      if (c.active !== false && c.name?.trim()) set.set(c.name.trim().toLowerCase(), c.name.trim());
    }
    for (const e of props.expenses) {
      if (e.category === "coach" && e.department === department && e.label.trim()) {
        set.set(e.label.trim().toLowerCase(), e.label.trim());
      }
    }
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b));
  }, [props.coaches, props.expenses, department]);

  const amountOf = (name: string, monthKey: string) =>
    props.expenses
      .filter(
        (e) =>
          e.category === "coach" &&
          e.department === department &&
          e.monthKey === monthKey &&
          e.label.trim().toLowerCase() === name.toLowerCase()
      )
      .reduce((s, e) => s + (Number(e.amountDA) || 0), 0);

  const monthTotal = (monthKey: string) =>
    names.reduce((s, n) => s + amountOf(n, monthKey), 0);

  const seasonTotal = names.reduce((s, n) => s + months.reduce((x, m) => x + amountOf(n, m), 0), 0);

  const commit = (name: string, monthKey: string) => {
    const key = `${name}|${monthKey}`;
    if (draft[key] === undefined) return;
    const value = Math.round(Number(draft[key]) || 0);
    setDraft((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    if (value === amountOf(name, monthKey)) return;
    props.onSave(setCoachMonth(props.expenses, { coachName: name, department, monthKey, amountDA: value }));
  };

  const addCoach = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Math.round(Number(newAmount));
    if (!newName.trim() || !Number.isFinite(value) || value <= 0) return;
    props.onSave(
      setCoachMonth(props.expenses, { coachName: newName, department, monthKey: monthForNew, amountDA: value })
    );
    setNewName("");
    setNewAmount("");
  };

  return (
    <Card>
      <div className="p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">{t("coachGridTitle")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("coachGridIntro")}</p>
          </div>
          <label className="text-xs text-slate-400">
            <span className="block mb-1">{t("dept")}</span>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value as Department)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {deptLabel(d)}
                </option>
              ))}
            </select>
          </label>
        </div>

        {names.length === 0 ? (
          <p className="text-xs text-slate-400">{t("coachNone")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-xs text-left min-w-full">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <th className="py-2 px-2 sticky left-0 bg-slate-900">{t("coachCol")}</th>
                  {months.map((m) => (
                    <th key={m} className="py-2 px-2 text-right font-mono">
                      {m}
                    </th>
                  ))}
                  <th className="py-2 px-2 text-right">{t("coachTotalSeason")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {names.map((name) => (
                  <tr key={name}>
                    <td className="py-1.5 px-2 text-slate-100 whitespace-nowrap sticky left-0 bg-slate-900">{name}</td>
                    {months.map((m) => {
                      const key = `${name}|${m}`;
                      const shown = draft[key] !== undefined ? draft[key] : amountOf(name, m) || "";
                      return (
                        <td key={m} className="py-1.5 px-1">
                          <input
                            type="number"
                            min={0}
                            value={shown}
                            disabled={props.saving}
                            placeholder="0"
                            aria-label={`${name} ${m}`}
                            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                            onBlur={() => commit(name, m)}
                            className={`w-24 text-right font-mono px-2 py-1 rounded-md bg-slate-950 border text-xs text-white ${
                              amountOf(name, m) === 0 && draft[key] === undefined
                                ? "border-amber-500/40"
                                : "border-white/10"
                            }`}
                          />
                        </td>
                      );
                    })}
                    <td className="py-1.5 px-2 text-right font-mono text-slate-200">
                      {fmt(months.reduce((x, m) => x + amountOf(name, m), 0))}
                    </td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="py-2 px-2 text-white sticky left-0 bg-slate-900">{t("coachTotalMonth")}</td>
                  {months.map((m) => (
                    <td key={m} className="py-2 px-2 text-right font-mono text-white">
                      {fmt(monthTotal(m))}
                    </td>
                  ))}
                  <td className="py-2 px-2 text-right font-mono text-white">{fmt(seasonTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={addCoach} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end pt-2 border-t border-white/10">
          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("coachAdd")}</label>
            <Input
              value={newName}
              placeholder={t("coachNamePh")}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("monthCol")}</label>
            <select
              value={monthForNew}
              onChange={(e) => setNewMonth(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("amount")}</label>
            <Input type="number" min={1} value={newAmount} onChange={(e) => setNewAmount(e.target.value)} />
          </div>
          <Button type="submit" disabled={props.saving}>
            {t("save")}
          </Button>
        </form>
      </div>
    </Card>
  );
}
