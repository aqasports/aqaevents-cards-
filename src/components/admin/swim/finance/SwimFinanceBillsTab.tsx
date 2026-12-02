"use client";

import React, { useState } from "react";
import { Card, Button, Input } from "@/components/admin/ui";
import type { FinanceCoachInput, ExpenseCategory, SwimCustomExpense } from "@/lib/swim-finance";
import { DEPARTMENTS, type Department } from "@/lib/aqa-departments";
import { SwimFinanceCoachGrid } from "./SwimFinanceCoachGrid";
import { categoryLabel, makeFinanceT } from "./swim-finance-labels";

const BILL_CATEGORIES: ExpenseCategory[] = ["pool_extra", "marketing", "equipment", "admin", "tax_bank", "other"];

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

function sum(list: SwimCustomExpense[]): number {
  return list.reduce((s, e) => s + (Number(e.amountDA) || 0), 0);
}

export function SwimFinanceBillsTab(props: {
  locale: string;
  coaches: FinanceCoachInput[];
  expenses: SwimCustomExpense[];
  saving: boolean;
  onSave: (next: SwimCustomExpense[]) => void;
}) {
  const t = makeFinanceT(props.locale);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>("admin");
  const [department, setDepartment] = useState<Department>("sports");
  const [status, setStatus] = useState<"paid" | "pending">("paid");

  // Coach pay with a department is entered in the monthly grid. Everything else, including old
  // coach entries that have no department yet, is listed here so it can be fixed or removed.
  const bills = props.expenses.filter((e) => e.category !== "coach" || !e.department);
  const paid = bills.filter((e) => e.status === "paid");
  const pending = bills.filter((e) => e.status !== "paid");
  const deptLabel = (d: Department) => t(d === "sports" ? "deptSports" : d === "events" ? "deptEvents" : "deptStore");
  const deptName = (e: SwimCustomExpense) =>
    e.department ? deptLabel(e.department) : t("deptUnassigned");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Math.round(Number(amount));
    if (!label.trim() || !Number.isFinite(value) || value <= 0 || !date) return;
    props.onSave([
      {
        id: `exp_${Date.now()}`,
        label: label.trim(),
        category,
        department,
        amountDA: value,
        date,
        monthKey: date.slice(0, 7),
        recurring: false,
        status,
      },
      ...props.expenses,
    ]);
    setLabel("");
    setAmount("");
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
                <span className={e.department ? "text-sky-400" : "text-amber-300"}> / {deptName(e)}</span>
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

  const byDept = DEPARTMENTS.map((d) => ({
    d,
    total: sum(paid.filter((e) => e.department === d)),
  }));
  const unassignedTotal = sum(paid.filter((e) => !e.department));

  return (
    <div className="space-y-5">
      <SwimFinanceCoachGrid
        locale={props.locale}
        coaches={props.coaches}
        expenses={props.expenses}
        saving={props.saving}
        onSave={props.onSave}
      />

      <Card>
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-white">{t("addBill")}</h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("deptNote")}</p>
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
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("dept")}</label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value as Department)}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {deptLabel(d)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("category")}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
              >
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(props.locale, c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                {t("statusPaid")} / {t("statusPending")}
              </label>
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
            <ul className="divide-y divide-white/5 text-xs">
              {byDept.map((x) => (
                <li key={x.d} className="flex items-center justify-between py-1.5">
                  <span className="text-slate-300">{deptLabel(x.d)}</span>
                  <span className="font-mono text-slate-100">{fmt(x.total)}</span>
                </li>
              ))}
              {unassignedTotal > 0 && (
                <li className="flex items-center justify-between py-1.5">
                  <span className="text-amber-300">{t("deptUnassigned")}</span>
                  <span className="font-mono text-amber-300">{fmt(unassignedTotal)}</span>
                </li>
              )}
              <li className="flex items-center justify-between py-1.5 font-bold">
                <span className="text-white">{t("total")}</span>
                <span className="font-mono text-white">{fmt(sum(paid))}</span>
              </li>
            </ul>
          </div>
        </Card>
        <Card>
          <div className="p-5 space-y-3">
            <h4 className="text-sm font-bold text-amber-300">
              {t("pendingList")} <span className="font-mono">({fmt(sum(pending))})</span>
            </h4>
            {list(pending, t("markPaid"), "paid")}
          </div>
        </Card>
      </div>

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
