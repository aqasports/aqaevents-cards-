"use client";

// Charts for the real cash result. Pure SVG, no chart dependency, fed only by computeCashReport output.

import React from "react";
import type { CashMonthRow, CashReport } from "@/lib/swim-finance-cash";

const C = {
  inflow: "#38bdf8",
  outflow: "#fb923c",
  gain: "#34d399",
  loss: "#fb7185",
  grid: "rgba(255,255,255,0.10)",
  text: "#94a3b8",
};

export interface SwimFinanceCashChartsLabels {
  flowTitle: string;
  monthsTitle: string;
  income: string;
  pool: string;
  coaches: string;
  bills: string;
  equipmentCost: string;
  profit: string;
  inLabel: string;
  outLabel: string;
  empty: string;
}

function short(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (a >= 1_000_000) return `${s}${(a / 1_000_000).toFixed(1)}M`;
  if (a >= 1000) return `${s}${Math.round(a / 1000)}k`;
  return `${s}${Math.round(a)}`;
}

function full(n: number): string {
  return `${Math.round(n).toLocaleString("fr-DZ")} DA`;
}

function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${m}/${(y || "").slice(2)}`;
}

interface Step {
  label: string;
  from: number;
  to: number;
  color: string;
  value: number;
}

/** Income, then each cost taken off in turn, ending on net profit. */
function FlowChart({ report, labels }: { report: CashReport; labels: SwimFinanceCashChartsLabels }) {
  const costs: Array<[string, number]> = [
    [labels.pool, report.poolDA],
    [labels.coaches, report.coachDA],
    [labels.bills, report.billsDA],
    [labels.equipmentCost, report.equipmentCostDA],
  ];
  const steps: Step[] = [
    { label: labels.income, from: 0, to: report.totalIncomeDA, color: C.inflow, value: report.totalIncomeDA },
  ];
  let running = report.totalIncomeDA;
  for (const [label, value] of costs) {
    steps.push({ label, from: running, to: running - value, color: C.outflow, value });
    running -= value;
  }
  steps.push({
    label: labels.profit,
    from: 0,
    to: report.profitDA,
    color: report.profitDA >= 0 ? C.gain : C.loss,
    value: report.profitDA,
  });

  const all = steps.flatMap((s) => [s.from, s.to]);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  if (max - min === 0) return <p className="text-xs text-slate-400">{labels.empty}</p>;

  const W = 640;
  const top = 26;
  const bottom = 168;
  const slot = W / steps.length;
  const barW = slot * 0.58;
  const y = (v: number) => top + ((max - v) / (max - min)) * (bottom - top);

  return (
    <svg
      viewBox={`0 0 ${W} 214`}
      className="w-full h-auto"
      role="img"
      aria-label={labels.flowTitle}
      style={{ direction: "ltr" }}
    >
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke={C.grid} />
      {steps.map((s, i) => {
        const x = i * slot + (slot - barW) / 2;
        const yTop = Math.min(y(s.from), y(s.to));
        const h = Math.max(2, Math.abs(y(s.from) - y(s.to)));
        const isCost = i > 0 && i < steps.length - 1;
        return (
          <g key={s.label}>
            <title>{`${s.label}: ${isCost ? "-" : ""}${full(Math.abs(s.value))}`}</title>
            <rect x={x} y={yTop} width={barW} height={h} rx={4} fill={s.color} opacity={0.92} />
            {i < steps.length - 1 && (
              <line
                x1={x + barW}
                x2={x + slot}
                y1={y(s.to)}
                y2={y(s.to)}
                stroke={C.grid}
                strokeDasharray="3 3"
              />
            )}
            <text x={x + barW / 2} y={yTop - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill={s.color}>
              {isCost && s.value > 0 ? `-${short(s.value)}` : short(s.value)}
            </text>
            <text x={x + barW / 2} y={192} textAnchor="middle" fontSize="11" fill={C.text}>
              {s.label.length > 16 ? `${s.label.slice(0, 15)}.` : s.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Money in and money out per month as bars, net profit as a line. Last 12 months. */
function MonthsChart({ months, labels }: { months: CashMonthRow[]; labels: SwimFinanceCashChartsLabels }) {
  const data = months.slice(-12);
  const values = data.flatMap((m) => [m.incomeDA, m.expensesDA, m.profitDA]);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  if (data.length === 0 || max - min === 0) {
    return <p className="text-xs text-slate-400">{labels.empty}</p>;
  }

  const W = 640;
  const left = 38;
  const top = 14;
  const bottom = 168;
  const slot = (W - left) / data.length;
  const barW = Math.min(22, slot * 0.34);
  const y = (v: number) => top + ((max - v) / (max - min)) * (bottom - top);
  const cx = (i: number) => left + i * slot + slot / 2;
  const path = data.map((m, i) => `${i === 0 ? "M" : "L"}${cx(i)},${y(m.profitDA)}`).join(" ");

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${W} 196`}
        className="w-full h-auto"
        role="img"
        aria-label={labels.monthsTitle}
        style={{ direction: "ltr" }}
      >
        {[max, 0, ...(min < 0 ? [min] : [])].map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke={C.grid} />
            <text x={left - 6} y={y(v) + 4} textAnchor="end" fontSize="10" fill={C.text}>
              {short(v)}
            </text>
          </g>
        ))}
        {data.map((m, i) => (
          <g key={m.monthKey}>
            <title>{`${m.monthKey} | ${labels.inLabel}: ${full(m.incomeDA)} | ${labels.outLabel}: ${full(m.expensesDA)} | ${labels.profit}: ${full(m.profitDA)}`}</title>
            <rect
              x={cx(i) - barW - 1}
              y={Math.min(y(m.incomeDA), y(0))}
              width={barW}
              height={Math.max(1, Math.abs(y(m.incomeDA) - y(0)))}
              rx={3}
              fill={C.inflow}
              opacity={0.9}
            />
            <rect
              x={cx(i) + 1}
              y={Math.min(y(m.expensesDA), y(0))}
              width={barW}
              height={Math.max(1, Math.abs(y(m.expensesDA) - y(0)))}
              rx={3}
              fill={C.outflow}
              opacity={0.9}
            />
            <text x={cx(i)} y={186} textAnchor="middle" fontSize="10" fill={C.text}>
              {monthLabel(m.monthKey)}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="#e2e8f0" strokeWidth={2} strokeLinejoin="round" />
        {data.map((m, i) => (
          <circle
            key={m.monthKey}
            cx={cx(i)}
            cy={y(m.profitDA)}
            r={3.5}
            fill={m.profitDA >= 0 ? C.gain : C.loss}
            stroke="#0f172a"
            strokeWidth={1.5}
          />
        ))}
      </svg>
      <div className="flex flex-wrap gap-4 text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: C.inflow }} />
          {labels.inLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: C.outflow }} />
          {labels.outLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5" style={{ background: "#e2e8f0" }} />
          {labels.profit}
        </span>
      </div>
    </div>
  );
}

export function SwimFinanceCashCharts(props: {
  report: CashReport;
  months: CashMonthRow[];
  labels: SwimFinanceCashChartsLabels;
}) {
  const { report, months, labels } = props;
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="p-4 rounded-xl bg-slate-950/60 border border-white/5 space-y-2">
        <h4 className="text-xs font-bold text-slate-200">{labels.flowTitle}</h4>
        <FlowChart report={report} labels={labels} />
      </div>
      <div className="p-4 rounded-xl bg-slate-950/60 border border-white/5 space-y-2">
        <h4 className="text-xs font-bold text-slate-200">{labels.monthsTitle}</h4>
        <MonthsChart months={months} labels={labels} />
      </div>
    </div>
  );
}

export const SPLIT_COLORS = ["#38bdf8", "#a78bfa", "#fb923c", "#f472b6", "#facc15", "#34d399", "#94a3b8"];

/** One stacked bar showing how the money out is split, with a legend that carries the amounts. */
export function CostSplitBar(props: {
  items: Array<{ label: string; value: number }>;
  empty: string;
}) {
  const items = props.items.filter((i) => i.value > 0);
  const total = items.reduce((s, i) => s + i.value, 0);
  if (total === 0) return <p className="text-xs text-slate-400">{props.empty}</p>;
  return (
    <div className="space-y-3">
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-slate-900" role="img" aria-label={items.map((i) => i.label).join(", ")}>
        {items.map((i, idx) => (
          <div
            key={i.label}
            title={`${i.label}: ${full(i.value)}`}
            style={{ width: `${(i.value / total) * 100}%`, background: SPLIT_COLORS[idx % SPLIT_COLORS.length] }}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
        {items.map((i, idx) => (
          <li key={i.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-slate-300">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: SPLIT_COLORS[idx % SPLIT_COLORS.length] }} />
              {i.label}
            </span>
            <span className="font-mono text-slate-200">
              {full(i.value)} <span className="text-slate-500">({Math.round((i.value / total) * 100)}%)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Two periods side by side, one pair of bars per line. */
export function CompareBars(props: {
  rows: Array<{ label: string; a: number; b: number }>;
  labelA: string;
  labelB: string;
  empty: string;
}) {
  const max = Math.max(0, ...props.rows.flatMap((r) => [Math.abs(r.a), Math.abs(r.b)]));
  if (max === 0) return <p className="text-xs text-slate-400">{props.empty}</p>;
  return (
    <div className="space-y-3">
      <div className="flex gap-4 text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: C.inflow }} />
          {props.labelA}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: "#a78bfa" }} />
          {props.labelB}
        </span>
      </div>
      {props.rows.map((r) => (
        <div key={r.label} className="space-y-1">
          <div className="text-[11px] text-slate-300">{r.label}</div>
          {[
            { v: r.a, c: C.inflow },
            { v: r.b, c: "#a78bfa" },
          ].map((bar, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <div className="h-2.5 flex-1 rounded-full bg-slate-900 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(Math.abs(bar.v) / max) * 100}%`, background: bar.v < 0 ? C.loss : bar.c }}
                />
              </div>
              <span className="w-24 text-right font-mono text-[11px] text-slate-300">{full(bar.v)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
