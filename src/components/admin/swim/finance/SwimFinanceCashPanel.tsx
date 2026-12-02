"use client";

import React, { useMemo, useState } from "react";
import { Card, Button, Input } from "@/components/admin/ui";
import {
  CashEquipmentSaleInput,
  CashPaymentInput,
  CashWarningCode,
  computeCashReport,
} from "@/lib/swim-finance-cash";
import { SwimFinanceCashCharts } from "./SwimFinanceCashCharts";
import type { ExpenseCategory, SwimCustomExpense } from "@/lib/swim-finance";
import type { PoolBordereau } from "@/lib/swim-pool-dispatch";

type Lang = "fr" | "en" | "ar";

const L: Record<Lang, Record<string, string>> = {
  fr: {
    title: "Resultat reel (argent encaisse et decaisse)",
    intro:
      "Benefice = abonnements encaisses + ventes, moins la piscine payee, les coaches payes et les charges payees. Aucune estimation.",
    period: "Periode",
    season: "Toute la saison",
    income: "Entrees",
    subscriptions: "Abonnements encaisses",
    equipment: "Ventes equipement",
    expenses: "Sorties",
    pool: "Piscine (bordereaux payes)",
    coaches: "Coaches (saisis en sorties, categorie Coach)",
    bills: "Charges (payees)",
    equipmentCost: "Cout du materiel vendu",
    profit: "Benefice net",
    margin: "Marge",
    receivables: "Reste a encaisser (indicatif, hors benefice)",
    pending: "Charges a payer (hors benefice)",
    chartFlow: "Du chiffre d'affaires au benefice",
    chartMonths: "Entrees, sorties et benefice par mois",
    byMonth: "Mois par mois",
    month: "Mois",
    inCol: "Entrees",
    outCol: "Sorties",
    netCol: "Net",
    warnings: "Points a verifier",
    noWarnings: "Rien a signaler.",
    addBill: "Enregistrer une sortie",
    label: "Libelle",
    amount: "Montant (DA)",
    date: "Date",
    category: "Categorie",
    recurring: "Chaque mois",
    save: "Enregistrer",
    myBills: "Sorties saisies",
    remove: "Supprimer",
    empty: "Aucune donnee pour cette periode.",
    "cat.coach": "Coach (paiement reel)",
    "cat.pool_extra": "Piscine (autre)",
    "cat.marketing": "Marketing",
    "cat.equipment": "Equipement",
    "cat.admin": "Administratif",
    "cat.tax_bank": "Impots et banque",
    "cat.other": "Autre",
    "w.POOL_PAID_WITHOUT_SNAPSHOT":
      "bordereau(x) paye(s) dont le montant par adherent n'a jamais ete enregistre: la piscine est sous-estimee. Saisir le montant reel paye plus bas, categorie Piscine (autre).",
    "w.POOL_UNPAID_BORDEREAUX": "bordereau(x) piscine non paye(s): non comptes dans le benefice.",
    "w.NO_COACH_COST_RECORDED":
      "aucun paiement coach enregistre sur cette periode: le benefice est surestime. Saisir les paiements coaches ci-dessous.",
    "w.BILLS_PENDING": "charge(s) en attente: non comptee(s) dans le benefice.",
    "w.INVALID_DATE_SKIPPED": "enregistrement(s) sans date valide ignore(s).",
  },
  en: {
    title: "Real result (money in and money out)",
    intro:
      "Profit = subscriptions collected + sales, minus pool paid, coaches paid and bills paid. No estimates.",
    period: "Period",
    season: "Whole season",
    income: "Money in",
    subscriptions: "Subscriptions collected",
    equipment: "Equipment sales",
    expenses: "Money out",
    pool: "Pool (paid bordereaux)",
    coaches: "Coaches (paid)",
    bills: "Bills (paid)",
    equipmentCost: "Cost of equipment sold",
    profit: "Net profit",
    margin: "Margin",
    receivables: "Still to collect (indicative, not in profit)",
    pending: "Bills to pay (not in profit)",
    chartFlow: "From income to profit",
    chartMonths: "Money in, money out and profit by month",
    byMonth: "Month by month",
    month: "Month",
    inCol: "In",
    outCol: "Out",
    netCol: "Net",
    warnings: "To check",
    noWarnings: "Nothing to report.",
    addBill: "Record a payment out",
    label: "Label",
    amount: "Amount (DA)",
    date: "Date",
    category: "Category",
    recurring: "Every month",
    save: "Save",
    myBills: "Recorded payments out",
    remove: "Delete",
    empty: "No data for this period.",
    "cat.coach": "Coach (real payment)",
    "cat.pool_extra": "Pool (other)",
    "cat.marketing": "Marketing",
    "cat.equipment": "Equipment",
    "cat.admin": "Administrative",
    "cat.tax_bank": "Tax and bank",
    "cat.other": "Other",
    "w.POOL_PAID_WITHOUT_SNAPSHOT":
      "paid bordereau(x) whose per-member amount was never recorded: pool cost is understated. Enter the real amount paid below, category Pool (other).",
    "w.POOL_UNPAID_BORDEREAUX": "unpaid pool bordereau(x): not counted in profit.",
    "w.NO_COACH_COST_RECORDED":
      "no coach payment recorded for this period: profit is overstated. Record coach payments below.",
    "w.BILLS_PENDING": "pending bill(s): not counted in profit.",
    "w.INVALID_DATE_SKIPPED": "record(s) without a valid date were ignored.",
  },
  ar: {
    title: "النتيجة الفعلية (المقبوض والمدفوع)",
    intro:
      "الربح = الاشتراكات المقبوضة + المبيعات، ناقص المسبح المدفوع والمدربين المدفوعين والمصاريف المدفوعة. بدون تقديرات.",
    period: "الفترة",
    season: "الموسم كاملا",
    income: "المداخيل",
    subscriptions: "اشتراكات مقبوضة",
    equipment: "مبيعات المعدات",
    expenses: "المصاريف",
    pool: "المسبح (كشوف مدفوعة)",
    coaches: "المدربون (مدفوع)",
    bills: "فواتير (مدفوعة)",
    equipmentCost: "تكلفة المعدات المباعة",
    profit: "الربح الصافي",
    margin: "الهامش",
    receivables: "المتبقي للتحصيل (تقريبي، خارج الربح)",
    pending: "فواتير للدفع (خارج الربح)",
    chartFlow: "من المداخيل إلى الربح",
    chartMonths: "المداخيل والمصاريف والربح حسب الشهر",
    byMonth: "شهرا بشهر",
    month: "الشهر",
    inCol: "دخل",
    outCol: "خرج",
    netCol: "الصافي",
    warnings: "نقاط للمراجعة",
    noWarnings: "لا شيء للإبلاغ.",
    addBill: "تسجيل مصروف",
    label: "البيان",
    amount: "المبلغ (DA)",
    date: "التاريخ",
    category: "الفئة",
    recurring: "كل شهر",
    save: "حفظ",
    myBills: "المصاريف المسجلة",
    remove: "حذف",
    empty: "لا توجد بيانات لهذه الفترة.",
    "cat.coach": "مدرب (دفع فعلي)",
    "cat.pool_extra": "مسبح (آخر)",
    "cat.marketing": "تسويق",
    "cat.equipment": "معدات",
    "cat.admin": "إداري",
    "cat.tax_bank": "ضرائب وبنك",
    "cat.other": "آخر",
    "w.POOL_PAID_WITHOUT_SNAPSHOT":
      "كشوف مدفوعة لم يسجل مبلغ كل منخرط فيها: تكلفة المسبح ناقصة. سجل المبلغ الفعلي المدفوع أدناه، فئة مسبح (آخر).",
    "w.POOL_UNPAID_BORDEREAUX": "كشوف مسبح غير مدفوعة: غير محتسبة في الربح.",
    "w.NO_COACH_COST_RECORDED":
      "لا يوجد دفع مدربين مسجل في هذه الفترة: الربح مبالغ فيه. سجل دفعات المدربين أدناه.",
    "w.BILLS_PENDING": "فواتير معلقة: غير محتسبة في الربح.",
    "w.INVALID_DATE_SKIPPED": "سجلات بدون تاريخ صالح تم تجاهلها.",
  },
};

const CATEGORIES: ExpenseCategory[] = [
  "coach",
  "pool_extra",
  "marketing",
  "equipment",
  "admin",
  "tax_bank",
  "other",
];

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export interface SwimFinanceCashPanelProps {
  locale: string;
  payments: CashPaymentInput[];
  equipmentSales: CashEquipmentSaleInput[];
  bordereaux: PoolBordereau[];
  expenses: SwimCustomExpense[];
  receivablesDA: number;
  saving: boolean;
  onSaveExpenses: (next: SwimCustomExpense[]) => void;
}

export function SwimFinanceCashPanel(props: SwimFinanceCashPanelProps) {
  const lang: Lang = props.locale === "ar" ? "ar" : props.locale === "en" ? "en" : "fr";
  const t = (k: string) => L[lang][k] ?? k;

  const [periodKey, setPeriodKey] = useState<string>("all");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>("coach");
  const [recurring, setRecurring] = useState(false);

  const inputs = {
    payments: props.payments,
    equipmentSales: props.equipmentSales,
    bordereaux: props.bordereaux,
    expenses: props.expenses,
  };

  const season = useMemo(
    () => computeCashReport({ ...inputs, period: { kind: "all" } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.payments, props.equipmentSales, props.bordereaux, props.expenses]
  );
  const report = useMemo(
    () =>
      periodKey === "all"
        ? season
        : computeCashReport({ ...inputs, period: { kind: "month", monthKey: periodKey } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [season, periodKey, props.payments, props.equipmentSales, props.bordereaux, props.expenses]
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Math.round(Number(amount));
    if (!label.trim() || !Number.isFinite(value) || value <= 0 || !date) return;
    const next: SwimCustomExpense = {
      id: `exp_${Date.now()}`,
      label: label.trim(),
      category,
      amountDA: value,
      date,
      monthKey: date.slice(0, 7),
      recurring,
      status: "paid",
    };
    props.onSaveExpenses([...props.expenses, next]);
    setLabel("");
    setAmount("");
    setRecurring(false);
  };

  const profitColor = report.profitDA >= 0 ? "text-emerald-400" : "text-rose-400";

  const row = (name: string, value: number, strong = false) => (
    <div className={`flex items-center justify-between py-1.5 text-xs ${strong ? "font-bold text-white" : "text-slate-300"}`}>
      <span>{name}</span>
      <span className="font-mono">{fmt(value)}</span>
    </div>
  );

  return (
    <div className="space-y-5" dir={lang === "ar" ? "rtl" : "ltr"}>
      <Card>
        <div className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">{t("title")}</h3>
              <p className="text-xs text-slate-400 max-w-2xl">{t("intro")}</p>
            </div>
            <label className="text-xs text-slate-400">
              <span className="block mb-1">{t("period")}</span>
              <select
                value={periodKey}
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
              <div className={`text-lg font-black font-mono ${profitColor}`}>{fmt(report.profitDA)}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
              <div className="text-[11px] text-slate-400">{t("margin")}</div>
              <div className={`text-lg font-black font-mono ${profitColor}`}>{report.marginPct}%</div>
            </div>
          </div>

          <SwimFinanceCashCharts
            report={report}
            months={season.months}
            labels={{
              flowTitle: t("chartFlow"),
              monthsTitle: t("chartMonths"),
              income: t("income"),
              pool: t("pool").replace(/ \(.*\)$/, ""),
              coaches: t("coaches").replace(/ \(.*\)$/, ""),
              bills: t("bills").replace(/ \(.*\)$/, ""),
              equipmentCost: t("equipmentCost"),
              profit: t("profit"),
              inLabel: t("inCol"),
              outLabel: t("outCol"),
              empty: t("empty"),
            }}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 divide-y divide-white/5">
              {row(t("subscriptions"), report.subscriptionsDA)}
              {row(t("equipment"), report.equipmentSalesDA)}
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
            <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
              <div className="text-slate-400">{t("receivables")}</div>
              <div className="font-mono font-bold text-amber-300">{fmt(props.receivablesDA)}</div>
            </div>
            <div className="p-3 rounded-xl border border-white/10 bg-slate-900/60">
              <div className="text-slate-400">{t("pending")}</div>
              <div className="font-mono font-bold text-amber-300">{fmt(report.pendingBillsDA)}</div>
            </div>
          </div>
        </div>
      </Card>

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

      <Card>
        <div className="p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">{t("addBill")}</h3>
          <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("label")}</label>
              <Input required value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-1">{t("amount")}</label>
              <Input
                required
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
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
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`cat.${c}`)}
                  </option>
                ))}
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

          <h4 className="text-xs font-bold text-slate-300">{t("myBills")}</h4>
          {props.expenses.length === 0 ? (
            <p className="text-xs text-slate-400">{t("empty")}</p>
          ) : (
            <ul className="divide-y divide-white/5 text-xs">
              {[...props.expenses]
                .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                .map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-slate-300">
                      <span className="font-mono text-slate-400 mr-2">{e.date}</span>
                      {e.label}
                      <span className="text-slate-500"> / {t(`cat.${e.category}`)}</span>
                      {e.recurring && <span className="text-sky-400"> / {t("recurring")}</span>}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="font-mono text-white">{fmt(e.amountDA)}</span>
                      <button
                        type="button"
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        disabled={props.saving}
                        onClick={() => props.onSaveExpenses(props.expenses.filter((x) => x.id !== e.id))}
                      >
                        {t("remove")}
                      </button>
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
