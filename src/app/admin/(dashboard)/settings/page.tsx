"use client";

import { FormEvent, useState, useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import { Alert, Button, Card, Input, PageHeader } from "@/components/admin/ui";

// ─── Main Settings Page ───────────────────────────────────────────────────────

export default function SettingsPage() {
  const { data: session } = useSession();
  const isSuperAdmin = session?.user?.role === "super_admin";

  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"account" | "audit" | "flags">("account");

  const [creditRateInput, setCreditRateInput] = useState("1900");
  const [savingRate, setSavingRate] = useState(false);
  const [rateMessage, setRateMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);

  type FlagEntry = { key: string; description: string; value: boolean; default: boolean };
  const [flags, setFlags] = useState<FlagEntry[]>([]);
  const [loadingFlags, setLoadingFlags] = useState(false);
  const [flagsError, setFlagsError] = useState("");
  const [togglingFlag, setTogglingFlag] = useState<string | null>(null);
  const [flagMessage, setFlagMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);

  useEffect(() => {
    if (isSuperAdmin) {
      fetch("/api/admin/settings/credit-rate")
        .then((res) => res.json())
        .then((data) => {
          if (data.creditRate) {
            setCreditRateInput(data.creditRate.toString());
          }
        })
        .catch(() => {});
    }
  }, [isSuperAdmin]);

  const [logs, setLogs] = useState<any[]>([]);
  const [filteredLogs, setFilteredLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState("");
  const [filterAction, setFilterAction] = useState("");

  const fetchLogs = async () => {
    setLoadingLogs(true);
    setLogsError("");
    try {
      const res = await fetch("/api/admin/audit-logs");
      if (res.ok) {
        const data = await res.json();
        setLogs(data);
        setFilteredLogs(data);
        setFilterAction(""); // Reset filter on refresh
      } else {
        const data = await res.json();
        setLogsError(data.error ?? "Failed to load audit logs.");
      }
    } catch {
      setLogsError("Network error. Failed to load audit logs.");
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (activeTab === "audit" && isSuperAdmin) {
      fetchLogs();
    }
  }, [activeTab, isSuperAdmin]);

  const fetchFlags = async () => {
    setLoadingFlags(true);
    setFlagsError("");
    try {
      const res = await fetch("/api/admin/settings/flags");
      if (res.ok) {
        const data = await res.json();
        setFlags(data.flags ?? []);
      } else {
        const data = await res.json();
        setFlagsError(data.error ?? "Failed to load feature flags.");
      }
    } catch {
      setFlagsError("Network error. Failed to load feature flags.");
    } finally {
      setLoadingFlags(false);
    }
  };

  useEffect(() => {
    if (activeTab === "flags" && isSuperAdmin) {
      fetchFlags();
    }
  }, [activeTab, isSuperAdmin]);

  const toggleFlag = async (key: string, newValue: boolean) => {
    setTogglingFlag(key);
    setFlagMessage(null);
    try {
      const res = await fetch("/api/admin/settings/flags", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value: newValue }),
      });
      const data = await res.json();
      if (res.ok) {
        setFlags((prev) => prev.map((f) => (f.key === key ? { ...f, value: newValue } : f)));
        setFlagMessage({ text: `Flag "${key}" set to ${newValue}.`, tone: "success" });
      } else {
        setFlagMessage({ text: data.error ?? "Failed to update flag.", tone: "danger" });
      }
    } catch {
      setFlagMessage({ text: "Network error.", tone: "danger" });
    } finally {
      setTogglingFlag(null);
    }
  };

  const handleFilterChange = (action: string) => {
    setFilterAction(action);
    if (!action) {
      setFilteredLogs(logs);
    } else {
      setFilteredLogs(logs.filter((log) => log.action === action));
    }
  };

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);

    const formData = new FormData(event.currentTarget);
    const newPassword = formData.get("newPassword") as string;
    const confirm = formData.get("confirm") as string;

    if (newPassword !== confirm) {
      setMessage({ text: "New passwords do not match.", tone: "danger" });
      setSaving(false);
      return;
    }

    if (newPassword.length < 12) {
      setMessage({ text: "New password must be at least 12 characters.", tone: "danger" });
      setSaving(false);
      return;
    }

    const res = await fetch("/api/admin/users/me/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentPassword: formData.get("currentPassword"),
        newPassword,
      }),
    });

    setSaving(false);
    const data = await res.json();

    if (res.ok) {
      setMessage({ text: "Password updated. Please sign in again.", tone: "success" });
      (event.target as HTMLFormElement).reset();
      signOut({ callbackUrl: "/admin/login" });
    } else {
      setMessage({ text: data.error ?? "Failed to update password.", tone: "danger" });
    }
  }

  const getActionColor = (action: string) => {
    if (action.startsWith("CREATE_")) return "bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success)]/30";
    if (action.startsWith("DELETE_") || action === "RESET_DATA") return "bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger)]/30";
    if (action.startsWith("UPDATE_") || action.startsWith("EDIT_")) return "bg-[var(--info-bg)] text-[var(--info-text)] border-[var(--primary)]/30";
    if (action.startsWith("ARCHIVE_")) return "bg-[var(--warning-bg)] text-[var(--warning-text)] border-[var(--warning)]/30";
    return "bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)]";
  };

  return (
    <div className="animate-fade-in space-y-8">
      <PageHeader
        title="Settings"
        description="Manage your account, preferences, and data management tools."
      />

      {/* Tabs */}
      <div className="border-b border-[var(--border)]">
        <nav className="-mb-px flex gap-8" aria-label="Tabs">
          <button
            onClick={() => setActiveTab("account")}
            className={`whitespace-nowrap py-4 px-1 border-b-2 font-bold text-sm transition-colors ${
              activeTab === "account"
                ? "border-[var(--primary)] text-[var(--primary)]"
                : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:border-[var(--border-strong)]"
            }`}
          >
            Account Settings
          </button>
          {isSuperAdmin && (
            <>
              <button
                onClick={() => setActiveTab("audit")}
                className={`whitespace-nowrap py-4 px-1 border-b-2 font-bold text-sm transition-colors ${
                  activeTab === "audit"
                    ? "border-[var(--primary)] text-[var(--primary)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:border-[var(--border-strong)]"
                }`}
              >
                System Audit Logs
              </button>
              <button
                onClick={() => setActiveTab("flags")}
                className={`whitespace-nowrap py-4 px-1 border-b-2 font-bold text-sm transition-colors ${
                  activeTab === "flags"
                    ? "border-[var(--primary)] text-[var(--primary)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:border-[var(--border-strong)]"
                }`}
              >
                Feature Flags
              </button>
            </>
          )}
        </nav>
      </div>

      {message && (
        <Alert tone={message.tone}>{message.text}</Alert>
      )}

      {/* Account Tab */}
      {activeTab === "account" && (
        <div>
          <h2 className="text-sm font-black uppercase tracking-widest text-slate-400 mb-4">Account</h2>
          <div className="grid gap-6 lg:grid-cols-2 max-w-3xl">
            {/* Profile info */}
            <Card>
              <h3 className="mb-4 text-base font-semibold">Your account</h3>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Name</dt>
                  <dd className="mt-0.5 font-medium">{session?.user?.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Email</dt>
                  <dd className="mt-0.5">{session?.user?.email ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Role</dt>
                  <dd className="mt-0.5">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      isSuperAdmin ? "bg-purple-500/15 text-purple-300 border border-purple-500/30" : "bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)]"
                    }`}>
                      {isSuperAdmin ? (
                        <span className="flex items-center gap-1">
                          <svg className="h-3 w-3 text-purple-300 fill-current shrink-0" viewBox="0 0 24 24">
                            <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
                          </svg>
                          <span>Super Admin</span>
                        </span>
                      ) : (
                        "Staff"
                      )}
                    </span>
                  </dd>
                </div>
              </dl>
              <div className="mt-6 border-t border-[var(--border)] pt-4">
                <Button
                  variant="ghost"
                  className="text-[var(--danger)] hover:bg-[var(--danger-bg)] w-full justify-center"
                  onClick={() => signOut({ callbackUrl: "/admin/login" })}
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                  </svg>
                  Sign out
                </Button>
              </div>
            </Card>

            {/* Change password */}
            <Card>
              <h3 className="mb-4 text-base font-semibold">Change password</h3>
              <form onSubmit={changePassword} className="space-y-4">
                <Input label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
                <Input label="New password" name="newPassword" type="password" autoComplete="new-password" hint="Minimum 12 characters." required />
                <Input label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
                <Button type="submit" loading={saving}>Update password</Button>
              </form>
            </Card>

            {/* Platform Credit Rate (Super Admin Only) */}
            {isSuperAdmin && (
              <Card>
                <h3 className="mb-2 text-base font-semibold text-[var(--foreground)]">Platform Credit Rate</h3>
                <p className="text-xs text-[var(--muted)] mb-4 leading-relaxed">
                  Configure the base pricing conversion rate (DA per 1 credit). This affects default package pricing, credit conversions, and customer segments.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingRate(true);
                    setRateMessage(null);
                    const formData = new FormData(e.currentTarget);
                    const newRate = parseFloat(formData.get("creditRate") as string);
                    try {
                      const res = await fetch("/api/admin/settings/credit-rate", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ creditRate: newRate }),
                      });
                      const data = await res.json();
                      if (res.ok) {
                        setCreditRateInput(data.creditRate.toString());
                        setRateMessage({ text: `Credit rate updated to ${data.creditRate} DA.`, tone: "success" });
                      } else {
                        setRateMessage({ text: data.error ?? "Failed to update credit rate.", tone: "danger" });
                      }
                    } catch {
                      setRateMessage({ text: "Network error.", tone: "danger" });
                    } finally {
                      setSavingRate(false);
                    }
                  }}
                  className="space-y-4"
                >
                  {rateMessage && <Alert tone={rateMessage.tone}>{rateMessage.text}</Alert>}
                  <Input
                    label="Credit Rate (DA per credit)"
                    name="creditRate"
                    type="number"
                    step="1"
                    min="1"
                    value={creditRateInput}
                    onChange={(e) => setCreditRateInput(e.target.value)}
                    required
                  />
                  <Button type="submit" loading={savingRate}>Update Credit Rate</Button>
                </form>
              </Card>
            )}

            {/* Database Backup */}
            {isSuperAdmin && (
              <Card>
                <h3 className="mb-4 text-base font-semibold text-[var(--foreground)]">Database Backup</h3>
                <p className="text-xs text-[var(--muted)] mb-6 leading-relaxed">
                  Export all client accounts, cards, ledger entries, redemptions, and invoices into a secure JSON backup file.
                </p>
                <Button
                  onClick={() => {
                    window.location.href = "/api/admin/backup";
                  }}
                  className="w-full justify-center font-bold"
                >
                  <svg className="h-4 w-4 me-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 043 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Download Full Backup (.json)
                </Button>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* System Audit Logs Tab */}
      {activeTab === "audit" && isSuperAdmin && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black uppercase tracking-widest text-[var(--primary)] mb-1">System Audit Logs</h2>
              <p className="text-sm text-[var(--muted)]">Track and review administrative actions performed on the platform.</p>
            </div>
            <button
              onClick={fetchLogs}
              disabled={loadingLogs}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-2)] transition disabled:opacity-50"
            >
              <svg className={`h-4 w-4 text-[var(--muted)] ${loadingLogs ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              <span>Refresh</span>
            </button>
          </div>

          {loadingLogs ? (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--muted)]">
              <svg className="h-8 w-8 animate-spin mb-3 text-[var(--primary)]" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <p className="text-sm font-medium">Fetching audit logs...</p>
            </div>
          ) : logsError ? (
            <Alert tone="danger">{logsError}</Alert>
          ) : logs.length === 0 ? (
            <Card>
              <div className="flex flex-col items-center justify-center py-12 text-center text-[var(--muted)]">
                <svg className="h-12 w-12 text-[var(--muted)] opacity-50 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="font-semibold text-[var(--foreground)]">No logs found</p>
                <p className="text-sm text-[var(--muted)] mt-0.5">No administrative operations have been logged yet.</p>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {/* Filter controls */}
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Filter By Action:</span>
                <select
                  value={filterAction}
                  onChange={(e) => handleFilterChange(e.target.value)}
                  className="text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[var(--foreground)] focus:outline-none focus:border-[var(--primary)]"
                >
                  <option value="">All Actions</option>
                  {Array.from(new Set(logs.map(l => l.action))).map(act => (
                    <option key={act} value={act}>{act}</option>
                  ))}
                </select>
              </div>

              {/* Timeline */}
              <div className="flow-root bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-6 shadow-[var(--shadow-sm)]">
                <ul className="-mb-8">
                  {filteredLogs.map((log, logIdx) => (
                    <li key={log.id}>
                      <div className="relative pb-8">
                        {logIdx !== filteredLogs.length - 1 ? (
                          <span className="absolute top-4 start-4 -ms-px h-full w-0.5 bg-[var(--border)]" aria-hidden="true" />
                        ) : null}
                        <div className="relative flex gap-3">
                          <div>
                            <span className={`h-8 w-8 rounded-full flex items-center justify-center ring-8 ring-[var(--surface)] ${
                              log.action === "RESET_DATA" ? 'bg-[var(--danger-bg)] text-[var(--danger-text)]' :
                              log.action.startsWith("CREATE_") ? 'bg-[var(--success-bg)] text-[var(--success-text)]' :
                              log.action.startsWith("DELETE_") ? 'bg-[var(--danger-bg)] text-[var(--danger-text)]' :
                              'bg-[var(--surface-2)] text-[var(--muted)]'
                            }`}>
                              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                {log.action === "RESET_DATA" ? (
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                ) : log.action.startsWith("CREATE_") ? (
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                ) : (
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                                )}
                              </svg>
                            </span>
                          </div>
                          <div className="flex-1 min-w-0 pt-1.5 flex justify-between gap-4">
                            <div>
                              <p className="text-sm font-semibold text-[var(--foreground)]">
                                <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-bold border me-2 ${getActionColor(log.action)}`}>
                                  {log.action}
                                </span>
                                {log.target}
                              </p>
                              <p className="text-xs text-[var(--muted)] mt-1">
                                By <span className="font-bold text-[var(--foreground)]">{log.user?.name ?? "System"}</span> ({log.user?.email ?? "system@aqasports.com"})
                                {log.ipAddress && <span className="ms-2 font-mono bg-[var(--surface-2)] text-[var(--muted)] rounded px-1 text-[10px]">IP: {log.ipAddress}</span>}
                              </p>
                              {log.details && (
                                <div className="mt-2 text-xs text-[var(--muted)] bg-[var(--surface-2)] rounded-xl p-3 border border-[var(--border)] font-mono whitespace-pre-wrap">
                                  {log.details}
                                </div>
                              )}
                            </div>
                            <div className="text-end text-xs whitespace-nowrap text-[var(--muted)] font-medium">
                              <time dateTime={log.createdAt}>{new Date(log.createdAt).toLocaleString()}</time>
                            </div>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Feature Flags Tab */}
      {activeTab === "flags" && isSuperAdmin && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black uppercase tracking-widest text-[var(--primary)] mb-1">Feature Flags</h2>
              <p className="text-sm text-[var(--muted)]">Toggle platform features on or off. Adding a flag to FLAG_REGISTRY in src/lib/feature-flags.ts makes it appear here automatically.</p>
            </div>
            <button
              onClick={fetchFlags}
              disabled={loadingFlags}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-2)] transition disabled:opacity-50"
            >
              <svg className={`h-4 w-4 text-[var(--muted)] ${loadingFlags ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              <span>Refresh</span>
            </button>
          </div>

          {flagMessage && <Alert tone={flagMessage.tone}>{flagMessage.text}</Alert>}

          {loadingFlags ? (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--muted)]">
              <svg className="h-8 w-8 animate-spin mb-3 text-[var(--primary)]" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <p className="text-sm font-medium">Loading flags...</p>
            </div>
          ) : flagsError ? (
            <Alert tone="danger">{flagsError}</Alert>
          ) : flags.length === 0 ? (
            <Card>
              <div className="flex flex-col items-center justify-center py-12 text-center text-[var(--muted)]">
                <svg className="h-12 w-12 text-[var(--muted)] opacity-50 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <p className="font-semibold text-[var(--foreground)]">No flags defined</p>
                <p className="text-sm text-[var(--muted)] mt-0.5">Add entries to FLAG_REGISTRY in src/lib/feature-flags.ts to manage them here.</p>
              </div>
            </Card>
          ) : (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)] divide-y divide-[var(--border)]">
              {flags.map((flag) => (
                <div key={flag.key} className="flex items-center justify-between px-6 py-4 gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[var(--foreground)] font-mono">{flag.key}</p>
                    <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{flag.description}</p>
                    {flag.value === flag.default && (
                      <span className="inline-flex mt-1 items-center rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">Default</span>
                    )}
                  </div>
                  <button
                    id={`flag-toggle-${flag.key}`}
                    onClick={() => toggleFlag(flag.key, !flag.value)}
                    disabled={togglingFlag === flag.key}
                    aria-pressed={flag.value}
                    aria-label={`Toggle ${flag.key}`}
                    className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:ring-offset-2 disabled:opacity-50 ${
                      flag.value ? "bg-[var(--primary)]" : "bg-[var(--surface-2)]"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        flag.value ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
