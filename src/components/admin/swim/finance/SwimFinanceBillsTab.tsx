"use client";

import React, { useState } from "react";
import { Card, Button, Input } from "@/components/admin/ui";
import type { ExpenseCategory, SwimCustomExpense } from "@/lib/swim-finance";
import { CATEGORY_KEYS, categoryLabel, makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

function sum(list: SwimCustomExpense[]): number {
  return list.reduce((s, e) => s + (Number(e.amountDA) || 0), 0);
}

export function SwimFinanceBillsTab(props: {
  locale: string;
  expenses: SwimCustomExpense[];
  saving: boolean;
  onSave: (next: SwimCustomExpense[]) => void;
}) {
  const t = makeFinanceT(props.locale);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>("coach");
  const [status, setStatus] = useState<"paid" | "pending">("paid");
  const [recurring, setRecurring] = useState(false);

  const paid = props.expenses.filter((e) => e.status === "paid");
  const pending = props.expenses.filter((e) => e.status !== "paid");

  const byCategory = CATEGORY_KEYS.map((c) => ({ c, total: sum(paid.filter((e) => e.category === c)) })).filter(
    (x) => x.total > 0
  );
  const coachTotals = Object.entries(
    paid
      .filter((e) => e.category === "coach")
      .reduce<Record<string, number>>((acc, e) => {
        const key = e.label.trim();
        acc[key] = (acc[key] || 0) + (Number(e.amountDA) || 0);
        return acc;
      }, {})
  ).sort((x, y) => y[1] - x[1]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Math.round(Number(amount));
    if (!label.trim() || !Number.isFinite(value) || value <= 0 || !date) return;
    props.onSave([
      {
        id: `exp_${Date.now()}`,
        label: label.trim(),
        category,
        amountDA: value,
        date,
        monthKey: date.slice(0, 7),
        recurring,
        status,
      },
      ...props.expenses,
    ]);
    setLabel("");
    setAmount("");
    setRecurring(false);
  };

  const setStatusOf = (id: string, next: "paid" | "pending") =>
    props.onSave(props.expenses.map((e) => (e.id === id ? { ...e, status: next } : e)));

  const list = (items: SwimCustomExpense[], actionLabel: string, next: "paid" | "pending") =>
    items.length === 0 ? (
      <p className="text-xs text-slate-500">{t("empty")}</p>
    ) : (
      <ul className="divide-y divide-white/5 text-xs">
        {[...items]
          .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
          .map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span className="text-slate-300">
                <span className="font-mono text-slate-500 mr-2">{e.date}</span>
                {e.label}
                <span className="text-slate-500"> / {categoryLabel(props.locale, e.category)}</span>
                {e.recurring && <span className="text-sky-400"> / {t("recurring")}</span>}
              </span>
              <span className="flex items-center gap-3">
                <span className="font-mono text-white">{fmt(e.amountDA)}</span>
                <button
                  type="button"
                  disabled={props.saving}
                  className="text-sky-300 hover:text-sky-200 cursor-pointer"
                  onClick={() => setStatusOf(e.id, next)}
                >
                  {actionLabel}
                </button>
                <button
                  type="button"
                  disabled={props.saving}
                  className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  onClick={() => props.onSave(props.expenses.filter((x) => x.id !== e.id))}
                >
                  {t("remove")}
                </button>
              </span>
            </li>
          ))}
      </ul>
    );

  return (
    <div className="space-y-5">
      <Card>
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-white">{t("tabBills")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("blIntro")}</p>
          </div>

          <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 items-end">
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("label")}</label>
              <Input required value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("amount")}</label>
              <Input required type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("date")}</label>
              <Input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("category")}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
              >
                {CATEGORY_KEYS.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(props.locale, c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("statusPaid")} / {t("statusPending")}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "paid" | "pending")}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
              >
                <option value="paid">{t("statusPaid")}</option>
                <option value="pending">{t("statusPending")}</option>
              </select>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
                {t("recurring")}
              </label>
              <Button type="submit" disabled={props.saving}>
                {t("save")}
              </Button>
            </div>
          </form>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <div className="p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">{t("byCategory")}</h4>
            {byCategory.length === 0 ? (
              <p className="text-xs text-slate-500">{t("empty")}</p>
            ) : (
              <ul className="divide-y divide-white/5 text-xs">
                {byCategory.map((x) => (
                  <li key={x.c} className="flex items-center justify-between py-1.5">
                    <span className="text-slate-300">{categoryLabel(props.locale, x.c)}</span>
                    <span className="font-mono text-slate-100">{fmt(x.total)}</span>
                  </li>
                ))}
                <li className="flex items-center justify-between py-1.5 font-bold">
                  <span className="text-white">{t("total")}</span>
                  <span className="font-mono text-white">{fmt(sum(paid))}</span>
                </li>
              </ul>
            )}
          </div>
        </Card>
        <Card>
          <div className="p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">{t("coachTotals")}</h4>
            {coachTotals.length === 0 ? (
              <p className="text-xs text-slate-500">{t("empty")}</p>
            ) : (
              <ul className="divide-y divide-white/5 text-xs">
                {coachTotals.map(([name, total]) => (
                  <li key={name} className="flex items-center justify-between py-1.5">
                    <span className="text-slate-300">{name}</span>
                    <span className="font-mono text-slate-100">{fmt(total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div className="p-5 space-y-3">
          <h4 className="text-sm font-bold text-amber-300">
            {t("pendingList")} <span className="font-mono">({fmt(sum(pending))})</span>
          </h4>
          {list(pending, t("markPaid"), "paid")}
        </div>
      </Card>

      <Card>
        <div className="p-5 space-y-3">
          <h4 className="text-sm font-bold text-white">
            {t("paidList")} <span className="font-mono text-slate-400">({fmt(sum(paid))})</span>
          </h4>
          {list(paid, t("statusPending"), "pending")}
        </div>
      </Card>
    </div>
  );
}
