"use client";

import React, { useMemo, useState } from "react";
import { Card } from "@/components/admin/ui";
import type { FinanceMemberInput } from "@/lib/swim-finance";
import { buildMemberLedger } from "@/lib/swim-finance-views";
import { makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export function SwimFinanceMembersTab(props: { locale: string; members: FinanceMemberInput[] }) {
  const t = makeFinanceT(props.locale);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "owing" | "settled">("all");

  const rows = useMemo(() => buildMemberLedger(props.members), [props.members]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.fullName.toLowerCase().includes(q) && !r.swimId.toLowerCase().includes(q)) return false;
      if (filter === "owing") return r.debtDA > 0;
      if (filter === "settled") return r.debtDA === 0;
      return true;
    });
  }, [rows, search, filter]);

  const totalPaid = shown.reduce((s, r) => s + r.paidDA, 0);
  const totalDebt = shown.reduce((s, r) => s + r.debtDA, 0);

  return (
    <Card>
      <div className="p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">
              {t("tabMembers")} ({rows.length})
            </h3>
            <p className="text-xs text-slate-400 max-w-2xl">{t("mbIntro")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("search")}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
            />
            {(["all", "owing", "settled"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                  filter === f
                    ? "bg-sky-500 text-white border-sky-400"
                    : "bg-slate-900 text-slate-400 border-white/10 hover:text-white"
                }`}
              >
                {t(f === "all" ? "fAll" : f === "owing" ? "fOwing" : "fSettled")}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5">
            <div className="text-slate-400">{t("paidCol")}</div>
            <div className="font-mono font-bold text-emerald-400">{fmt(totalPaid)}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5">
            <div className="text-slate-400">{t("owedCol")}</div>
            <div className="font-mono font-bold text-amber-300">{fmt(totalDebt)}</div>
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="text-xs text-slate-400">{t("noMembers")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <th className="py-2 px-2">{t("name")}</th>
                  <th className="py-2 px-2">{t("swimId")}</th>
                  <th className="py-2 px-2 text-right">{t("paymentsCol")}</th>
                  <th className="py-2 px-2 text-right">{t("paidCol")}</th>
                  <th className="py-2 px-2 text-right">{t("owedCol")}</th>
                  <th className="py-2 px-2 text-right">{t("lastPay")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 px-2 text-slate-100">{r.fullName}</td>
                    <td className="py-2 px-2 font-mono text-slate-400">{r.swimId}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-300">{r.paymentsCount}</td>
                    <td className="py-2 px-2 text-right font-mono text-emerald-400">{fmt(r.paidDA)}</td>
                    <td
                      className={`py-2 px-2 text-right font-mono ${r.debtDA > 0 ? "text-amber-300" : "text-slate-500"}`}
                    >
                      {fmt(r.debtDA)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-400">
                      {r.lastPaidAt ? r.lastPaidAt.slice(0, 10) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
