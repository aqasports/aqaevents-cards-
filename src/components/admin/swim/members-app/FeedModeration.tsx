"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button } from "@/components/admin/ui";
import type { YellAudience } from "@/lib/feed-contract";
import { formatDate } from "./format-date";

interface CommentRow {
  id: string;
  body: string;
  author: string;
  hidden: boolean;
  createdAt: string;
  postTitle: string;
  reports: number;
}

interface YellRow {
  id: string;
  coachName: string;
  audience: YellAudience;
  body: string;
  hidden: boolean;
  withdrawn: boolean;
  createdAt: string;
}

const AUDIENCE: Record<YellAudience, string> = { all: "Everyone", coaches: "All coaches", families: "All families" };

/** Comments of the feed (reported ones, or all) and the YELLs of the last 3 days: hide or show again. */
export function FeedModeration({ view }: { view: "reported" | "all" | "yells" }) {
  const [data, setData] = useState<{ comments: CommentRow[]; yells: YellRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/news/moderation${view === "all" ? "?view=all" : ""}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load comments");
    }
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  const setHidden = async (kind: "comment" | "yell", id: string, hidden: boolean) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/news/moderation/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, hidden }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setBusyId(null);
    }
  };

  const rows =
    view === "yells"
      ? data?.yells.map((y) => ({
          kind: "yell" as const,
          id: y.id,
          who: `${y.coachName} to ${AUDIENCE[y.audience].toLowerCase()}`,
          about: "",
          body: y.body,
          createdAt: y.createdAt,
          hidden: y.hidden,
          mark: y.withdrawn ? "Removed by the coach" : y.hidden ? "Hidden" : null,
          canShow: !y.withdrawn,
          reports: 0,
        }))
      : data?.comments.map((c) => ({
          kind: "comment" as const,
          id: c.id,
          who: c.author,
          about: `on "${c.postTitle}"`,
          body: c.body,
          createdAt: c.createdAt,
          hidden: c.hidden,
          mark: c.hidden ? "Hidden" : null,
          canShow: true,
          reports: c.reports,
        }));

  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}
      {!rows ? (
        error ? (
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        ) : (
          <p className="text-sm text-slate-400">Loading...</p>
        )
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-400">
          {view === "yells" ? "No YELL in the last 3 days." : view === "reported" ? "No reported comment." : "No comment yet."}
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="p-3 rounded-xl bg-slate-900/70 border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="text-sm font-semibold text-white">{row.who}</span>
                <span>{row.about}</span>
                <span>{formatDate(row.createdAt)}</span>
                {row.reports > 0 && <Badge tone="danger">{row.reports === 1 ? "1 report" : `${row.reports} reports`}</Badge>}
                {row.mark && <Badge tone="warning">{row.mark}</Badge>}
              </div>
              <p dir="auto" className="text-sm text-slate-200 whitespace-pre-wrap break-words">
                {row.body}
              </p>
              <div className="flex flex-wrap gap-2">
                {!row.hidden ? (
                  <Button variant="danger" size="sm" loading={busyId === row.id} onClick={() => void setHidden(row.kind, row.id, true)}>
                    {row.kind === "yell" ? "Hide YELL" : "Hide comment"}
                  </Button>
                ) : row.canShow ? (
                  <Button variant="secondary" size="sm" loading={busyId === row.id} onClick={() => void setHidden(row.kind, row.id, false)}>
                    Show again
                  </Button>
                ) : null}
                {!row.hidden && row.reports > 0 && (
                  <Button variant="secondary" size="sm" disabled={busyId === row.id} onClick={() => void setHidden(row.kind, row.id, false)}>
                    Keep it, close the report
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
