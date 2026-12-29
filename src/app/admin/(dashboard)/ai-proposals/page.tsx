"use client";

import { useState, useEffect } from "react";
import { Alert, Button, Card, PageHeader, Badge, EmptyState } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";

type Proposal = {
  id: string;
  actionType: string;
  proposedPayload: string;
  reasoning: string;
  status: "pending" | "approved" | "rejected";
  reviewedBy: string | null;
  executedAt: string | null;
  createdAt: string;
};

/** What the change does in plain words. Only proposals from AI apps carry it. */
function proposalSummary(payload: string): string | null {
  try {
    const summary = JSON.parse(payload)?.summary;
    return typeof summary === "string" ? summary : null;
  } catch {
    return null;
  }
}

type Change = { summary: string; result?: { status: "done" | "refused" | "unconfirmed"; error?: string } };

/** The warning and the changes of a proposal that holds a list of them. */
function proposalChanges(payload: string): { warning?: string; items: Change[] } {
  try {
    const { warning, items } = JSON.parse(payload);
    return { warning, items: Array.isArray(items) ? items : [] };
  } catch {
    return { items: [] };
  }
}

const RESULT_TONE = { done: "success", refused: "danger", unconfirmed: "warning" } as const;

export default function AiProposalsPage() {
  const { t } = useTranslations("aiProposalsPage");
  const [loading, setLoading] = useState(true);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const loadProposals = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ai/queue");
      if (res.ok) {
        const data = await res.json();
        setProposals(data);
      } else {
        setMessage({ text: "Failed to load proposed AI actions.", tone: "danger" });
      }
    } catch {
      setMessage({ text: "Network error loading AI queue.", tone: "danger" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProposals();
  }, []);

  async function handleReview(proposalId: string, status: "approved" | "rejected") {
    setActionLoading(proposalId);
    setMessage(null);
    try {
      const actionSegment = status === "approved" ? "approve" : "reject";
      // A long list is carried out in several short requests. Each one must finish some of it, so this ends.
      for (let left = Infinity; ; ) {
        const res = await fetch(
          `/api/admin/ai/queue/${encodeURIComponent(proposalId)}/${actionSegment}`,
          { method: "POST" }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setMessage({ text: data.error || "Failed to review proposal.", tone: "danger" });
          break;
        }
        if (data.remaining && data.remaining < left) {
          left = data.remaining;
          setMessage({ text: `${data.total - left} / ${data.total}`, tone: "success" });
          continue;
        }
        const failed = data.remaining || data.errors?.length;
        setMessage({
          text: data.total ? `${t("doneCount")} ${data.done} / ${data.total}` : `Proposal ${status} successfully.`,
          tone: failed ? "danger" : "success",
        });
        break;
      }
      await loadProposals();
    } catch {
      setMessage({ text: "Network error reviewing proposal.", tone: "danger" });
    } finally {
      setActionLoading(null);
    }
  }

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="AI Human-in-the-Loop Proposal Queue"
        description="Super-admin approval queue for mutations proposed by the read-only AI analyst."
      />

      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {loading ? (
        <Card>
          <p className="py-8 text-center text-sm text-[var(--muted)]">Loading proposed action queue...</p>
        </Card>
      ) : proposals.length === 0 && message?.tone === "danger" ? null : proposals.length === 0 ? (
        <Card>
          <EmptyState
            title="No AI proposals pending review"
            description="When the AI assistant identifies recommended administrative actions, they will appear here for explicit human approval."
            icon={
              <svg className="h-8 w-8 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {proposals.map((item) => {
            const { warning, items: changes } = proposalChanges(item.proposedPayload);
            return (
            <Card key={item.id} className="space-y-3 border-l-4 border-l-[var(--primary)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-[var(--foreground)]">{item.actionType}</span>
                  <Badge tone={item.status === "pending" ? "warning" : item.status === "approved" ? "success" : "danger"}>
                    {item.status.toUpperCase()}
                  </Badge>
                </div>
                <span className="text-xs text-[var(--muted)]">{new Date(item.createdAt).toLocaleString()}</span>
              </div>

              {proposalSummary(item.proposedPayload) && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{t("effect")}</h4>
                  <p className="text-sm font-semibold text-[var(--foreground)] mt-1" dir="auto">{proposalSummary(item.proposedPayload)}</p>
                </div>
              )}

              {item.status === "pending" && warning && <Alert tone="warning">{warning}</Alert>}

              {(changes.length > 1 || changes.some((c) => c.result)) && (
                <ol className="list-decimal space-y-1 ps-5 text-xs text-[var(--foreground)]">
                  {changes.map((change, index) => (
                    <li key={index} dir="auto">
                      {change.summary}{" "}
                      {change.result && <Badge tone={RESULT_TONE[change.result.status]}>{t(change.result.status)}</Badge>}
                      {change.result?.error && <span className="text-[var(--muted)]"> {change.result.error}</span>}
                    </li>
                  ))}
                </ol>
              )}

              {item.status === "approved" && !item.executedAt && <Alert tone="danger">{t("notConfirmed")}</Alert>}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">AI Reasoning:</h4>
                <p className="text-xs text-[var(--foreground)] mt-1 font-sans">{item.reasoning}</p>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Proposed Payload JSON:</h4>
                <pre className="text-[11px] font-mono bg-[var(--surface-2)] p-2.5 rounded-xl border border-[var(--border)] whitespace-pre-wrap break-words mt-1">
                  {item.proposedPayload}
                </pre>
              </div>

              {item.status === "pending" && (
                <div className="flex gap-3 pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    loading={actionLoading === item.id}
                    onClick={() => handleReview(item.id, "rejected")}
                  >
                    Reject Proposal
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1"
                    loading={actionLoading === item.id}
                    onClick={() => handleReview(item.id, "approved")}
                  >
                    Approve & Execute
                  </Button>
                </div>
              )}
            </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
