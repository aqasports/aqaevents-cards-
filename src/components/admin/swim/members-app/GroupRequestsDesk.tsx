"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/admin/ui";

interface DeskRequest {
  id: string;
  kind: "move" | "add" | string;
  status: string;
  note: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  requestedByPhone: string | null;
  member: { id: string; swimId: string; fullName: string; category: string };
  currentGroups: Array<{ id: string; name: string }>;
  fromGroup: { id: string; name: string } | null;
  toGroup: { id: string; name: string; active: boolean; placesLeft: number };
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-950/60 text-amber-300 border-amber-500/40",
  approved: "bg-emerald-950/60 text-emerald-300 border-emerald-500/40",
  rejected: "bg-rose-950/60 text-rose-300 border-rose-500/40",
  cancelled: "bg-slate-800 text-slate-300 border-white/10",
};

/**
 * Members app requests to move to or add a group. Review opens the swimmer page with the change
 * pre-filled (price check, then the usual save); Reject answers with an optional message.
 * Loads when the tab is opened; no polling.
 */
export function GroupRequestsDesk() {
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [requests, setRequests] = useState<DeskRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/group-requests?status=${filter}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRequests(data.requests as DeskRequest[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load group requests");
    }
  }, [filter]);

  useEffect(() => {
    setRequests(null);
    void load();
  }, [load]);

  const reject = async (requestId: string) => {
    setBusyId(requestId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/group-requests/${encodeURIComponent(requestId)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "rejected", note: rejectNote.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRejectingId(null);
      setRejectNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reject the request");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Members app group requests</h2>
          <p className="text-xs text-slate-400 mt-1">
            A request never changes groups by itself. Review opens the swimmer page with the change filled in:
            check price and schedule, save, and the request is marked approved.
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
        <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">{error}</div>
      )}

      {!requests ? (
        <p className="text-xs text-slate-400">Loading...</p>
      ) : requests.length === 0 ? (
        <p className="text-xs text-slate-400">
          {filter === "pending" ? "No pending request." : "No request yet."}
        </p>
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
                    {r.kind === "move" ? "Move" : "Add a group"}:{" "}
                    {r.kind === "move" && r.fromGroup ? `${r.fromGroup.name} -> ` : ""}
                    <strong className="text-cyan-300">{r.toGroup.name}</strong>
                    {" "}
                    <span className={r.toGroup.placesLeft > 0 ? "text-emerald-300" : "text-amber-300"}>
                      ({r.toGroup.placesLeft > 0 ? `${r.toGroup.placesLeft} place(s) left` : "full"}
                      {r.toGroup.active ? "" : ", archived"})
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Current: {r.currentGroups.length > 0 ? r.currentGroups.map((g) => g.name).join(", ") : "no group"} -
                    asked {formatDate(r.createdAt)}
                    {r.requestedByPhone ? ` from +${r.requestedByPhone}` : ""}
                  </p>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_STYLE[r.status] ?? STATUS_STYLE.cancelled}`}>
                  {r.status}
                </span>
              </div>

              {r.note && (
                <p className="text-xs text-slate-200 bg-slate-800/60 rounded-lg p-2">Swimmer note: {r.note}</p>
              )}
              {r.decisionNote && (
                <p className="text-xs text-slate-300">Answer sent: {r.decisionNote}</p>
              )}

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
                      <Button variant="danger" size="sm" loading={busyId === r.id} onClick={() => void reject(r.id)}>
                        Reject request
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/admin/swim/members/${encodeURIComponent(r.member.swimId)}?groupRequest=${encodeURIComponent(r.id)}`}
                      className="inline-flex items-center px-3 py-2 min-h-[36px] rounded-lg bg-[var(--primary)] text-white text-xs font-semibold"
                    >
                      Review and apply
                    </Link>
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
    </div>
  );
}
