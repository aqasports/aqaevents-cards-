"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button } from "@/components/admin/ui";
import type { SmartSwimPaymentMember } from "@/components/admin/swim/payments/SmartSwimPaymentModal";
import { formatDate } from "./format-date";

const SmartSwimPaymentModal = dynamic(
  () => import("@/components/admin/swim/payments/SmartSwimPaymentModal").then((mod) => mod.SmartSwimPaymentModal),
  { ssr: false }
);

interface DeskRequest {
  id: string;
  kind: "payment" | "upgrade";
  method: string | null;
  amountDA: number;
  targetDuration: string | null;
  status: string;
  note: string | null;
  decisionNote: string | null;
  createdAt: string;
  requestedByPhone: string | null;
  /** What the ERP says is left to pay now; null when it has no price. */
  leftDA: number | null;
  /** The payment or the plan is already in the ERP. */
  applied: boolean;
  member: SmartSwimPaymentMember & { groups: Array<{ id: string; name: string }> };
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-950/60 text-amber-300 border-amber-500/40",
  approved: "bg-emerald-950/60 text-emerald-300 border-emerald-500/40",
  rejected: "bg-rose-950/60 text-rose-300 border-rose-500/40",
  cancelled: "bg-slate-800 text-slate-300 border-white/10",
};
const PLAN: Record<string, string> = { "3m": "Silver (3 months)", "6m": "Gold (6 months)", "9m": "Diamond (9 months)" };
const METHOD: Record<string, string> = { baridi_mob: "BaridiMob", cash: "cash at the pool" };
const da = (value: number) => `${value.toLocaleString("en-US").replace(/,/g, " ")} DA`;

/**
 * Payments that members say they made, and longer plans they ask for. "Record" opens the ERP's own
 * payment window filled in; the request closes once that payment is saved. No polling.
 */
export function MemberRequestsDesk() {
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [requests, setRequests] = useState<DeskRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState<DeskRequest | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/swim/member-requests?status=${filter}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRequests(data.requests as DeskRequest[]);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load app requests");
      return false;
    }
  }, [filter]);

  useEffect(() => {
    setRequests(null);
    setError(null);
    void load();
  }, [load]);

  const decide = async (id: string, decision: "approved" | "rejected", note?: string) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/member-requests/${encodeURIComponent(id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: note?.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRejectingId(null);
      setRejectNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to answer the request");
    } finally {
      setBusyId(null);
      await load();
    }
  };

  // The same object while the window is open, so typing in it is never reset.
  const preset = useMemo(
    () =>
      recording
        ? { amountDA: recording.amountDA, method: recording.method ?? "cash", upgradeTo: recording.targetDuration }
        : null,
    [recording]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Members app payments and plans</h2>
          <p className="text-xs text-slate-400 mt-1">
            The member says it paid, or asks for a longer plan. Nothing is counted until you record it: check that the
            money arrived, then press Record.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={filter === "pending" ? "primary" : "secondary"} size="sm" onClick={() => setFilter("pending")}>
            Pending
          </Button>
          <Button variant={filter === "all" ? "primary" : "secondary"} size="sm" onClick={() => setFilter("all")}>
            All
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {!requests ? (
        error ? null : <p className="text-xs text-slate-400">Loading...</p>
      ) : requests.length === 0 ? (
        <p className="text-xs text-slate-400">{filter === "pending" ? "No pending request." : "No request yet."}</p>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id} className="p-4 rounded-2xl bg-slate-900/80 border border-white/10 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link
                    href={`/admin/swim/members/${encodeURIComponent(r.member.swimId)}`}
                    className="text-sm font-semibold text-white hover:underline"
                  >
                    {r.member.fullName}
                  </Link>
                  <span className="ml-2 text-xs font-mono text-slate-400">{r.member.swimId}</span>
                  <p className="text-xs text-slate-300 mt-1">
                    {r.kind === "payment" ? (
                      <>
                        Says it paid <strong className="text-cyan-300">{da(r.amountDA)}</strong> by{" "}
                        {METHOD[r.method ?? ""] ?? r.method}
                      </>
                    ) : (
                      <>
                        Wants <strong className="text-cyan-300">{PLAN[r.targetDuration ?? ""] ?? r.targetDuration}</strong>,{" "}
                        {da(r.amountDA)} to pay by {METHOD[r.method ?? ""] ?? r.method}
                      </>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Now: {r.member.formula || "no plan"}, {r.leftDA === null ? "no price in the ERP" : `${da(r.leftDA)} left`} -{" "}
                    {r.member.groups.map((g) => g.name).join(", ") || "no group"} - asked {formatDate(r.createdAt)}
                    {r.requestedByPhone ? ` from +${r.requestedByPhone}` : ""}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_STYLE[r.status] ?? STATUS_STYLE.cancelled}`}
                >
                  {r.status}
                </span>
              </div>

              {r.note && <p className="text-xs text-slate-200 bg-slate-800/60 rounded-lg p-2">Swimmer note: {r.note}</p>}
              {r.decisionNote && <p className="text-xs text-slate-300">Answer sent: {r.decisionNote}</p>}

              {r.status === "pending" &&
                (rejectingId === r.id ? (
                  <div className="space-y-2">
                    <label className="block text-xs text-slate-300">
                      Message for the swimmer (optional)
                      <textarea
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value.slice(0, 500))}
                        rows={2}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2 text-sm text-white"
                      />
                    </label>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setRejectingId(null)}>
                        Back
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={busyId === r.id}
                        onClick={() => void decide(r.id, "rejected", rejectNote)}
                      >
                        Reject request
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {r.applied ? (
                      <Button size="sm" loading={busyId === r.id} onClick={() => void decide(r.id, "approved")}>
                        Already recorded, confirm
                      </Button>
                    ) : (
                      <Button size="sm" loading={busyId === r.id} onClick={() => setRecording(r)}>
                        {r.kind === "payment" ? "Record payment" : "Record new plan"}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setRejectingId(r.id);
                        setRejectNote("");
                      }}
                    >
                      Reject
                    </Button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}

      <SmartSwimPaymentModal
        isOpen={recording !== null}
        member={recording?.member ?? null}
        preset={preset}
        onClose={() => setRecording(null)}
        // Saved in the ERP: the request can close, and the member is told.
        onSuccess={async () => {
          if (recording) await decide(recording.id, "approved");
        }}
      />
    </div>
  );
}
