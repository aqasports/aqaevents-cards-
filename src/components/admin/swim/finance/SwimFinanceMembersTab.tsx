"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/admin/ui";
import type { FinanceMemberInput } from "@/lib/swim-finance";
import { buildMemberLedger } from "@/lib/swim-finance-views";
import { getFormulaBadgeInfo } from "@/lib/swim-subscription";
import { makeFinanceT } from "./swim-finance-labels";

function fmt(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

export function SwimFinanceMembersTab(props: { locale: string; members: FinanceMemberInput[] }) {
  const t = makeFinanceT(props.locale);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "owing" | "settled">("all");
  const [formulaFilter, setFormulaFilter] = useState<"all" | "starter" | "multi" | "expiring">("all");

  const rows = useMemo(() => buildMemberLedger(props.members), [props.members]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (
        q &&
        !r.fullName.toLowerCase().includes(q) &&
        !r.swimId.toLowerCase().includes(q) &&
        !r.formula.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filter === "owing" && !(r.debtDA > 0)) return false;
      if (filter === "settled" && r.debtDA !== 0) return false;
      if (formulaFilter === "starter" && !r.isStarter) return false;
      if (formulaFilter === "multi" && (r.isStarter || !r.duration)) return false;
      if (formulaFilter === "expiring" && r.subStatus !== "expired" && r.subStatus !== "expiring_soon") {
        return false;
      }
      return true;
    });
  }, [rows, search, filter, formulaFilter]);

  const totalPaid = shown.reduce((s, r) => s + r.paidDA, 0);
  const totalDebt = shown.reduce((s, r) => s + r.debtDA, 0);

  return (
    <Card>
      <div className="p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">
              {t("tabMembers")} ({shown.length}/{rows.length})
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

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "fFormulaAll"],
              ["multi", "fFormulaMulti"],
              ["starter", "fFormulaStarter"],
              ["expiring", "fExpiring"],
            ] as const
          ).map(([key, labelKey]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFormulaFilter(key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border ${
                formulaFilter === key
                  ? "bg-cyan-950 text-cyan-300 border-cyan-500/40"
                  : "bg-slate-900/70 text-slate-400 border-white/10 hover:text-white"
              }`}
            >
              {t(labelKey)}
            </button>
          ))}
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
            <table className="w-full text-xs text-left min-w-[780px]">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <th className="py-2 px-2">{t("name")}</th>
                  <th className="py-2 px-2">{t("formulaCol")}</th>
                  <th className="py-2 px-2">{t("periodCol")}</th>
                  <th className="py-2 px-2 text-right">{t("tariffCol")}</th>
                  <th className="py-2 px-2 text-right">{t("paidCol")}</th>
                  <th className="py-2 px-2 text-right">{t("owedCol")}</th>
                  <th className="py-2 px-2 text-right">{t("lastPay")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {shown.map((r) => {
                  const badge = r.duration ? getFormulaBadgeInfo(r.duration, r.formula) : null;
                  return (
                    <tr key={r.id} className="hover:bg-slate-800/30">
                      <td className="py-2 px-2">
                        <Link
                          href={`/admin/swim/members/${encodeURIComponent(r.swimId)}`}
                          className="text-slate-100 hover:text-cyan-300 font-medium hover:underline"
                        >
                          {r.fullName}
                        </Link>
                        <div className="font-mono text-[10px] text-slate-400">{r.swimId}</div>
                      </td>
                      <td className="py-2 px-2">
                        {badge ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${badge.pillClass}`}>
                              {badge.label} ({badge.duration})
                            </span>
                            {r.termsCount > 1 && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-800 text-cyan-300 border border-cyan-500/20">
                                {t("termBadge")} #{r.termsCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px]">
                        {r.subscriptionStart && r.subscriptionEnd ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-300">
                              {r.subscriptionStart} -&gt; {r.subscriptionEnd}
                            </span>
                            {r.subStatus === "expired" ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-950 text-rose-300 border border-rose-500/30">
                                {t("expiredTag")}
                              </span>
                            ) : r.subStatus === "expiring_soon" && r.daysLeft !== null ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-950 text-amber-300 border border-amber-500/30">
                                {r.daysLeft}
                                {t("daysLeftTag")}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300">
                        {r.tariffDA > 0 ? fmt(r.tariffDA) : "-"}
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        <div className="text-emerald-400 font-semibold">{fmt(r.termPaidDA)}</div>
                        {r.paidDA !== r.termPaidDA && r.paidDA > 0 && (
                          <div className="text-[10px] text-slate-400">
                            {t("lifetimeTag")}: {fmt(r.paidDA)} ({r.paymentsCount})
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-mono ${r.debtDA > 0 ? "text-amber-300 font-semibold" : "text-slate-500"}`}
                      >
                        {fmt(r.debtDA)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-400">
                        {r.lastPaidAt ? r.lastPaidAt.slice(0, 10) : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
