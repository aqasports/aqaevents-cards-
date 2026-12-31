"use client";

import React, { useMemo, useState } from "react";
import { Button, Input } from "@/components/admin/ui";
import { SwimCallRecord } from "@/lib/swim-calls";
import {
  computeSubscriptionEnd,
  getEffectiveSubscriptionStart,
  getSuggestedRenewalStart,
} from "@/lib/swim-subscription";
import { formulaToLevels, normalizeDurationCode, swimPriceFor } from "@/lib/swim-billing";

interface SwimGroupOption {
  id: string;
  name: string;
  category: string;
  level: string;
  coachName: string | null;
}

interface ReinscribeModalProps {
  target: SwimCallRecord;
  groups: SwimGroupOption[];
  onClose: () => void;
  onSuccess: () => void;
}

export function ReinscribeModal({
  target,
  groups,
  onClose,
  onSuccess,
}: ReinscribeModalProps) {
  const isKids = (target.category || "").toLowerCase().trim() === "enfants";
  const initialFormula = target.proposedFormula || target.formula || (isKids ? "Decouverte" : "G10");
  const initialDuration = normalizeDurationCode(
    target.proposedDuration || target.duration,
    initialFormula
  );

  const [formula, setFormula] = useState(initialFormula);
  const [duration, setDuration] = useState<"1m" | "3m" | "6m" | "9m">(
    isKids && initialDuration === "1m" ? "3m" : initialDuration
  );
  const [startDate, setStartDate] = useState(() =>
    getSuggestedRenewalStart(target.expirationDate).toISOString().slice(0, 10)
  );
  const [groupId, setGroupId] = useState(
    target.proposedGroupId || target.groupId || ""
  );
  const [priceDA, setPriceDA] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const availableGroups = groups.filter((g) => g.category === target.category);

  const formulaChoices = useMemo(() => {
    const base = isKids
      ? [
          { value: "Decouverte", label: "Decouverte (3m)" },
          { value: "Recommande", label: "Recommande (6m)" },
          { value: "Economique", label: "Economique (9m)" },
        ]
      : [
          { value: "G10", label: "G10 Standard" },
          { value: "MAX5", label: "MAX5 Cohort" },
          { value: "INDIVID", label: "Individual 1-on-1" },
        ];
    if (
      initialFormula &&
      !base.some((o) => o.value.toLowerCase() === initialFormula.toLowerCase())
    ) {
      return [{ value: initialFormula, label: `${initialFormula} (Current)` }, ...base];
    }
    return base;
  }, [isKids, initialFormula]);

  const previewEndDate = useMemo(() => {
    if (!startDate) return null;
    const effStart = getEffectiveSubscriptionStart(new Date(`${startDate}T00:00:00.000Z`));
    return computeSubscriptionEnd(effStart, duration, undefined, formula);
  }, [startDate, duration, formula]);

  const previewPriceDA = useMemo(() => {
    const pickedGroup = availableGroups.find((g) => g.id === groupId);
    const levelsFromFormula = formulaToLevels(formula);
    const levels =
      levelsFromFormula.length > 0
        ? levelsFromFormula
        : pickedGroup?.level
        ? [pickedGroup.level]
        : ["G10"];
    return swimPriceFor({
      category: target.category,
      levels,
      duration,
      formula,
    });
  }, [availableGroups, groupId, formula, target.category, duration]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/admin/swim/calls/reinscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: target.entityId,
          formula,
          duration,
          startDate,
          groupId: groupId || null,
          priceDA: priceDA.trim() !== "" ? parseInt(priceDA, 10) : undefined,
          notes: notes.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to confirm reinscription");
      }

      onSuccess();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error confirming reinscription");
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="max-w-xl w-full bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-white/10">
          <div>
            <h3 className="text-base font-bold text-white font-display">
              Confirm Reinscription & Renewal
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {target.fullName} ({target.swimId || target.phone}) · {target.category}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-lg font-bold p-1"
          >
            x
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Formula */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Formula Plan
              </label>
              <select
                value={formula}
                onChange={(e) => setFormula(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-xl bg-slate-800 border border-white/10 text-white focus:outline-none focus:border-[var(--primary)]"
              >
                {formulaChoices.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Duration */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Subscription Duration
              </label>
              <select
                value={duration}
                onChange={(e) => setDuration(e.target.value as "1m" | "3m" | "6m" | "9m")}
                className="w-full h-10 px-3 text-xs rounded-xl bg-slate-800 border border-white/10 text-white focus:outline-none focus:border-[var(--primary)]"
              >
                {!isKids && <option value="1m">1 Month (Starter)</option>}
                <option value="3m">3 Months (Silver)</option>
                <option value="6m">6 Months (Gold)</option>
                <option value="9m">9 Months (Diamond)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Start Date */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Cycle Start Date
              </label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>

            {/* Price Override */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Tariff Amount (DA) - Optional Override
              </label>
              <Input
                type="number"
                placeholder={`Official: ${previewPriceDA.toLocaleString("fr-DZ")} DA`}
                value={priceDA}
                onChange={(e) => setPriceDA(e.target.value)}
              />
            </div>
          </div>

          {/* Live Calculated Period & Official Tariff Preview */}
          <div className="p-3 rounded-xl bg-cyan-950/35 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div>
              <span className="text-slate-400 font-sans">Auto Period (with Ramadan/Eid exclusions): </span>
              <span className="text-cyan-300 font-bold">
                {startDate} -&gt; {previewEndDate ? previewEndDate.toISOString().slice(0, 10) : "-"}
              </span>
            </div>
            <div className="text-emerald-300 font-bold">
              {(priceDA.trim() !== "" ? parseInt(priceDA, 10) || previewPriceDA : previewPriceDA).toLocaleString("fr-DZ")} DA
            </div>
          </div>

          {/* Training Group Assignment */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Assigned Training Group
            </label>
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="w-full h-10 px-3 text-xs rounded-xl bg-slate-800 border border-white/10 text-white focus:outline-none focus:border-[var(--primary)]"
            >
              <option value="">Keep current / unassigned</option>
              {availableGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.coachName || "Coach Unassigned"}) - {g.level}
                </option>
              ))}
            </select>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Admin & Payment Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Paid first installment at desk, promised second installment next week..."
              className="w-full p-3 text-xs rounded-xl bg-slate-800 border border-white/10 text-white focus:outline-none focus:border-[var(--primary)] resize-none"
            />
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={submitting}
            >
              {submitting ? "Processing..." : "Confirm Reinscription"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
