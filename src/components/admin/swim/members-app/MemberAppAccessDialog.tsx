"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Button, Input } from "@/components/admin/ui";

interface AppAccessLink {
  id: string;
  relation: string;
  linkedAt: string;
  phone: string;
  lastLoginAt: string | null;
  loginEnabled: boolean;
}

interface AppAccessStatus {
  suggestedPhone: string | null;
  links: AppAccessLink[];
  latestInvite: { phone: string; expiresAt: string; usedAt: string | null; createdAt: string } | null;
}

interface IssuedInvite {
  code: string;
  phone: string;
  expiresAt: string;
  whatsappUrl: string;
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

function formatPhone(digits: string): string {
  return digits ? `+${digits}` : "";
}

/**
 * Staff view of one swimmer's members-app access: who is linked, the latest invite,
 * a new one-time code with a WhatsApp link, and removal of access.
 */
export function MemberAppAccessDialog({
  memberId,
  memberName,
  onClose,
}: {
  memberId: string;
  memberName: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const [status, setStatus] = useState<AppAccessStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const sendTestPush = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch(
        `/api/admin/swim/members/${encodeURIComponent(memberId)}/app-access/test-push`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const devices = Number(data.devices) || 0;
      setTestResult(
        devices > 0
          ? `Sent to ${devices} phone${devices > 1 ? "s" : ""}.`
          : "No linked phone has notifications turned on."
      );
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : "Failed to send the test notification");
    } finally {
      setTesting(false);
    }
  };

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/admin/swim/members/${encodeURIComponent(memberId)}/app-access`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setStatus(data as AppAccessStatus);
      setPhone((prev) => prev || (data.suggestedPhone ? formatPhone(data.suggestedPhone) : ""));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load app access");
    }
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const issueInvite = async () => {
    setIssuing(true);
    setIssueError(null);
    setCopied(false);
    try {
      const res = await fetch(`/api/admin/swim/members/${encodeURIComponent(memberId)}/app-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setIssued(data as IssuedInvite);
      await load();
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : "Failed to create the invite");
    } finally {
      setIssuing(false);
    }
  };

  const removeAccess = async (linkId: string) => {
    setRemovingId(linkId);
    try {
      const res = await fetch(
        `/api/admin/swim/members/${encodeURIComponent(memberId)}/app-access?linkId=${encodeURIComponent(linkId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setConfirmRemoveId(null);
      await load();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to remove app access");
    } finally {
      setRemovingId(null);
    }
  };

  const copyCode = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const latest = status?.latestInvite ?? null;
  const latestState = !latest
    ? null
    : latest.usedAt
    ? `Used ${formatDate(latest.usedAt)}`
    : new Date(latest.expiresAt) <= new Date()
    ? "Expired"
    : `Valid until ${formatDate(latest.expiresAt)}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-w-lg w-full max-h-[90vh] overflow-y-auto bg-slate-900 border border-cyan-500/30 rounded-2xl p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-base font-bold text-white font-display">
              AQA Swim app access
            </h3>
            <p className="text-xs text-slate-300 mt-1">{memberName}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            Close
          </Button>
        </div>

        {loadError && (
          <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
            {loadError}
          </div>
        )}

        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Linked phones</h4>
          {!status ? (
            <p className="text-xs text-slate-400">Loading...</p>
          ) : status.links.length === 0 ? (
            <p className="text-xs text-slate-400">No phone has access to this swimmer in the app yet.</p>
          ) : (
            <ul className="space-y-2">
              {status.links.map((link) => (
                <li
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-800/60 border border-white/10"
                >
                  <div className="text-xs">
                    <p className="font-mono text-white">{formatPhone(link.phone)}</p>
                    <p className="text-slate-400 mt-0.5">
                      {link.relation === "parent" ? "Parent" : "Swimmer"} - linked {formatDate(link.linkedAt)} - last sign-in{" "}
                      {formatDate(link.lastLoginAt)}
                      {link.loginEnabled ? "" : " - account disabled"}
                    </p>
                  </div>
                  {confirmRemoveId === link.id ? (
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setConfirmRemoveId(null)}>
                        Keep
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={removingId === link.id}
                        onClick={() => void removeAccess(link.id)}
                      >
                        Remove access
                      </Button>
                    </div>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => setConfirmRemoveId(link.id)}>
                      Remove access
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {status && status.links.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="secondary" size="sm" loading={testing} onClick={() => void sendTestPush()}>
                Send test notification
              </Button>
              {testResult && (
                <span className="text-xs text-slate-300" aria-live="polite">
                  {testResult}
                </span>
              )}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">New invite code</h4>
          {latestState && (
            <p className="text-xs text-slate-400">
              Latest code: {latestState} (sent to {formatPhone(latest?.phone ?? "")})
            </p>
          )}
          <Input
            label="Phone that will use the app"
            hint="The code only works with this number. A new code cancels earlier unused codes."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="off"
          />
          {issueError && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
              {issueError}
            </div>
          )}
          <Button onClick={() => void issueInvite()} loading={issuing} disabled={!phone.trim()}>
            Generate code
          </Button>

          {issued && (
            <div className="p-4 rounded-xl bg-cyan-950/40 border border-cyan-400/40 space-y-3">
              <p className="text-xs text-slate-300">
                Shown once. Valid until {formatDate(issued.expiresAt)} for {formatPhone(issued.phone)}.
              </p>
              <p className="text-3xl font-mono font-bold tracking-widest text-cyan-200 select-all" aria-live="polite">
                {issued.code}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => void copyCode()}>
                  {copied ? "Copied" : "Copy code"}
                </Button>
                <a
                  href={issued.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 font-semibold text-xs transition-colors"
                >
                  Open WhatsApp
                </a>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
