"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, ModalShell, Textarea } from "@/components/admin/ui";

interface ThreadRow {
  id: string;
  kind: "group" | "direct" | string;
  isLocked: boolean;
  lastMessageAt: string | null;
  title: string;
  reportedMessages: number;
}

interface StaffMessage {
  id: string;
  sender: { kind: "member" | "coach" | "staff"; name: string; isParent: boolean; isMe: boolean };
  body: string;
  hidden: boolean;
  hiddenReason: string | null;
  createdAt: string;
  reports: Array<{ id: string; reason: string | null; status: string; createdAt: string; by: "coach" | "family" }>;
}

interface ThreadDetail {
  thread: { id: string; kind: string; isLocked: boolean; title: string };
  messages: StaffMessage[];
}

interface ReportRow {
  id: string;
  reason: string | null;
  status: string;
  createdAt: string;
  by: "coach" | "family";
  message: { id: string; body: string; senderKind: string; hidden: boolean; createdAt: string };
  thread: { id: string; title: string };
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function senderLabel(sender: StaffMessage["sender"]): string {
  if (sender.kind === "staff") return "AQA";
  if (sender.kind === "coach") return `Coach ${sender.name}`;
  return sender.isParent ? `${sender.name} (parent)` : sender.name;
}

/**
 * Staff view of the members app chat: every conversation, hidden messages with their text, reports.
 * Reply as AQA, hide or show a message, lock a team thread. Loads on demand; no polling.
 */
export function ChatModerationDesk() {
  const [view, setView] = useState<"threads" | "reports">("threads");
  const [threads, setThreads] = useState<ThreadRow[] | null>(null);
  const [reports, setReports] = useState<ReportRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidingId, setHidingId] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState("");

  const call = useCallback(async (url: string, init?: RequestInit) => {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }, []);

  const loadThreads = useCallback(async () => {
    setError(null);
    try {
      setThreads((await call("/api/admin/swim/chat/threads")).threads as ThreadRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversations");
    }
  }, [call]);

  const loadReports = useCallback(async () => {
    setError(null);
    try {
      setReports((await call("/api/admin/swim/chat/reports?status=open")).reports as ReportRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports");
    }
  }, [call]);

  const loadDetail = useCallback(
    async (threadId: string) => {
      setError(null);
      try {
        setDetail((await call(`/api/admin/swim/chat/threads/${encodeURIComponent(threadId)}/messages`)) as ThreadDetail);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load messages");
      }
    },
    [call]
  );

  useEffect(() => {
    if (view === "threads") void loadThreads();
    else void loadReports();
  }, [view, loadThreads, loadReports]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const sendReply = () =>
    run(async () => {
      if (!selectedId || !reply.trim()) return;
      await call(`/api/admin/swim/chat/threads/${encodeURIComponent(selectedId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: reply }),
      });
      setReply("");
      await loadDetail(selectedId);
    });

  const askHide = (messageId: string) => {
    setHideReason("");
    setHidingId(messageId);
  };

  const setHidden = (messageId: string, hidden: boolean, reason = "") =>
    run(async () => {
      await call(`/api/admin/swim/chat/messages/${encodeURIComponent(messageId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden, ...(reason ? { reason } : {}) }),
      });
      if (selectedId) await loadDetail(selectedId);
      if (view === "reports") await loadReports();
    });

  const setLocked = (locked: boolean) =>
    run(async () => {
      if (!selectedId) return;
      await call(`/api/admin/swim/chat/threads/${encodeURIComponent(selectedId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locked }),
      });
      await loadDetail(selectedId);
      await loadThreads();
    });

  const resolve = (reportId: string) =>
    run(async () => {
      await call(`/api/admin/swim/chat/reports/${encodeURIComponent(reportId)}/resolve`, { method: "POST" });
      if (view === "reports") await loadReports();
      if (selectedId) await loadDetail(selectedId);
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Messages (members app)</h2>
          <p className="text-xs text-slate-400 mt-1">
            Group and swimmer conversations. Between coaches, only reported messages are shown. Hidden messages stay visible here only.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant={view === "threads" ? "primary" : "secondary"} size="sm" onClick={() => setView("threads")}>
            Conversations
          </Button>
          <Button variant={view === "reports" ? "primary" : "secondary"} size="sm" onClick={() => setView("reports")}>
            Open reports
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void (view === "threads" ? loadThreads() : loadReports())}>
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">{error}</div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-2">
          {view === "threads" ? (
            !threads ? (
              <p className="text-xs text-slate-400">Loading...</p>
            ) : threads.length === 0 ? (
              <p className="text-xs text-slate-400">No conversation yet.</p>
            ) : (
              threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                    selectedId === t.id ? "bg-cyan-950/40 border-cyan-400/40" : "bg-slate-900/70 border-white/10 hover:bg-slate-800"
                  }`}
                >
                  <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                  <p className="text-[11px] text-slate-400">
                    {t.kind === "group" ? "Team thread" : "Swimmer-coach"}
                    {t.isLocked ? " - locked" : ""} - {formatDate(t.lastMessageAt)}
                    {t.reportedMessages > 0 ? (
                      <span className="ml-1 text-rose-300">- {t.reportedMessages} reported</span>
                    ) : null}
                  </p>
                </button>
              ))
            )
          ) : !reports ? (
            <p className="text-xs text-slate-400">Loading...</p>
          ) : reports.length === 0 ? (
            <p className="text-xs text-slate-400">No open report.</p>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-slate-900/70 border border-rose-500/30 space-y-2">
                <p className="text-[11px] text-slate-400">
                  {r.thread.title} - reported by a {r.by === "coach" ? "coach" : "swimmer"} - {formatDate(r.createdAt)}
                </p>
                <p className="text-xs text-white whitespace-pre-wrap">{r.message.body}</p>
                {r.reason && <p className="text-xs text-rose-200">Reason: {r.reason}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setSelectedId(r.thread.id)}>
                    Open conversation
                  </Button>
                  {!r.message.hidden && (
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => askHide(r.message.id)}>
                      Hide message
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void resolve(r.id)}>
                    Mark handled
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-4 rounded-2xl bg-slate-900/80 border border-white/10 min-h-[200px]">
          {!detail ? (
            <p className="text-xs text-slate-400">Choose a conversation.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">{detail.thread.title}</h3>
                {detail.thread.kind === "group" && (
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void setLocked(!detail.thread.isLocked)}>
                    {detail.thread.isLocked ? "Unlock for swimmers" : "Lock (read-only for swimmers)"}
                  </Button>
                )}
              </div>

              <ul className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {detail.messages.length === 0 ? (
                  <li className="text-xs text-slate-400">No message yet.</li>
                ) : (
                  detail.messages.map((m) => (
                    <li
                      key={m.id}
                      className={`p-2.5 rounded-xl border text-xs ${
                        m.hidden ? "bg-slate-950 border-amber-500/30 opacity-80" : "bg-slate-800/60 border-white/10"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-200">{senderLabel(m.sender)}</span>
                        <span className="text-slate-400">{formatDate(m.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-white whitespace-pre-wrap">{m.body}</p>
                      {m.hidden && (
                        <p className="mt-1 text-amber-300">Hidden from the app{m.hiddenReason ? `: ${m.hiddenReason}` : ""}</p>
                      )}
                      {m.reports.length > 0 && (
                        <div className="mt-1 space-y-1">
                          {m.reports.map((r) => (
                            <p key={r.id} className={r.status === "open" ? "text-rose-300" : "text-slate-500"}>
                              Reported by a {r.by === "coach" ? "coach" : "swimmer"}
                              {r.reason ? `: ${r.reason}` : ""} ({r.status})
                              {r.status === "open" && (
                                <button
                                  type="button"
                                  className="ml-2 underline"
                                  disabled={busy}
                                  onClick={() => void resolve(r.id)}
                                >
                                  mark handled
                                </button>
                              )}
                            </p>
                          ))}
                        </div>
                      )}
                      <div className="mt-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          className="text-[11px] underline text-slate-300"
                          onClick={() => (m.hidden ? void setHidden(m.id, false) : askHide(m.id))}
                        >
                          {m.hidden ? "Show again" : "Hide"}
                        </button>
                      </div>
                    </li>
                  ))
                )}
              </ul>

              {/* Staff do not write in conversations between coaches: they only see what was reported. */}
              {(detail.thread.kind === "group" || detail.thread.kind === "direct") && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <Textarea
                  label="Reply as AQA"
                  value={reply}
                  maxLength={2000}
                  rows={3}
                  onChange={(e) => setReply(e.target.value)}
                />
                <Button size="sm" loading={busy} disabled={!reply.trim()} onClick={() => void sendReply()}>
                  Send as AQA
                </Button>
              </div>
              )}
            </div>
          )}
        </div>
      </div>

      {hidingId && (
        <ModalShell
          title="Hide this message?"
          closeLabel="Close"
          onClose={() => setHidingId(null)}
          footer={
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setHidingId(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  void setHidden(hidingId, true, hideReason.trim());
                  setHidingId(null);
                }}
              >
                Hide message
              </Button>
            </div>
          }
        >
          <Textarea
            label="Reason (optional)"
            hint="Kept for staff. Swimmers and coaches only see that the message was hidden."
            value={hideReason}
            maxLength={300}
            onChange={(e) => setHideReason(e.target.value)}
          />
        </ModalShell>
      )}
    </div>
  );
}
