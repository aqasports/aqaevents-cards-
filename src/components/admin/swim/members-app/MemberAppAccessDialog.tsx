"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Input, ModalShell } from "@/components/admin/ui";
import { fill } from "./app-access-labels";
import { AskButton, CopyButton, WhatsAppLink, callErp, useAppAccessLabels } from "./app-access-ui";
import { formatDate } from "./format-date";

interface AppAccessLink {
  id: string;
  relation: string;
  linkedAt: string;
  /** Null when the client signed in by scanning the card. */
  phone: string | null;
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

const showPhone = (digits: string) => (digits ? `+${digits}` : "");

/**
 * One swimmer's members-app access: the linked phones (test, sign out, block, remove) and
 * a new one-time code with a WhatsApp link.
 */
export function MemberAppAccessDialog({
  memberId,
  memberName,
  onChanged,
  onClose,
}: {
  memberId: string;
  memberName: string;
  onChanged?: () => Promise<void>;
  onClose: () => void;
}) {
  const { L, locale, dir } = useAppAccessLabels();
  const url = `/api/admin/swim/members/${encodeURIComponent(memberId)}/app-access`;
  const [status, setStatus] = useState<AppAccessStatus | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedInvite | null>(null);

  const load = useCallback(async () => {
    const data = await callErp<AppAccessStatus>(url);
    setStatus(data);
    setPhone((prev) => prev || showPhone(data.suggestedPhone ?? ""));
  }, [url]);

  useEffect(() => {
    load().catch(() => setError(L.loadFailed));
  }, [load, L]);

  const run = async (task: () => Promise<string | void>, changes = true) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const text = await task();
      if (text) setNotice(text);
      if (changes) await Promise.all([load(), onChanged?.()]);
    } catch (err) {
      setError(err instanceof Error && err.message.includes("valid phone") ? L.err_BAD_PHONE : L.err_FAILED);
    } finally {
      setBusy(false);
    }
  };
  const change = (linkId: string, action: string, done: string) =>
    void run(() => callErp(url, "PATCH", { linkId, action }).then(() => done));

  const latest = status?.latestInvite ?? null;
  const latestState = latest
    ? latest.usedAt
      ? fill(L.inviteUsed, { date: formatDate(latest.usedAt, locale) })
      : new Date(latest.expiresAt) <= new Date()
        ? L.inviteExpired
        : fill(L.inviteValid, { date: formatDate(latest.expiresAt, locale) })
    : null;

  return (
    <ModalShell title={fill(L.accessOf, { name: memberName })} closeLabel={L.close} onClose={onClose} busy={busy}>
      <div dir={dir} className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <section className="space-y-3">
          <h4 className="font-semibold text-[var(--foreground)]">{L.linkedPhones}</h4>
          {status?.links.length === 0 && <p className="text-sm text-[var(--muted)]">{L.noPhones}</p>}
          <ul className="divide-y divide-[var(--border)]">
            {status?.links.map((link) => (
              <li key={link.id} className="space-y-3 py-3 first:pt-0">
                <div>
                  <p className="font-semibold text-[var(--foreground)]">
                    {link.phone ? <bdi dir="ltr">{showPhone(link.phone)}</bdi> : L.byCard}
                    {!link.loginEnabled && <span className="ms-2 text-sm text-[var(--danger-text)]">{L.state_blocked}</span>}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {link.relation === "parent" ? L.relation_parent : L.relation_self} · {fill(L.linkedOn, { date: formatDate(link.linkedAt, locale) })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {link.loginEnabled ? (
                    <>
                      <AskButton label={L.signOut} text={L.memberSignOutText} busy={busy} onConfirm={() => change(link.id, "sign_out", L.signedOutDone)} L={L} />
                      <AskButton label={L.block} text={L.memberBlockText} danger busy={busy} onConfirm={() => change(link.id, "block", L.blockedDone)} L={L} />
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => change(link.id, "unblock", L.unblockedDone)}>
                      {L.unblock}
                    </Button>
                  )}
                  <AskButton
                    label={L.remove}
                    text={L.removeText}
                    danger
                    busy={busy}
                    onConfirm={() => void run(() => callErp(`${url}?linkId=${encodeURIComponent(link.id)}`, "DELETE").then(() => L.removedDone))}
                    L={L}
                  />
                </div>
              </li>
            ))}
          </ul>
          {Boolean(status?.links.length) && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => callErp<{ devices: number }>(`${url}/test-push`, "POST").then(({ devices }) => (devices > 0 ? fill(L.testSent, { n: devices }) : L.testNone)),
                  false
                )
              }
            >
              {L.testAlert}
            </Button>
          )}
        </section>

        <section className="space-y-3 border-t border-[var(--border)] pt-5">
          <h4 className="font-semibold text-[var(--foreground)]">{L.inviteTitle}</h4>
          {latest && latestState && (
            <p className="text-sm text-[var(--muted)]">{fill(L.inviteLatest, { state: latestState, phone: `\u2066${showPhone(latest.phone)}\u2069` })}</p>
          )}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => callErp<IssuedInvite>(url, "POST", { phone }).then(setIssued));
            }}
          >
            <Input label={L.invitePhone} hint={L.inviteHint} value={phone} onChange={(event) => setPhone(event.target.value)} type="tel" dir="ltr" autoComplete="off" />
            <Button type="submit" variant={issued ? "secondary" : "primary"} loading={busy} disabled={!phone.trim()}>
              {L.inviteMake}
            </Button>
          </form>
          {issued && (
            <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <p className="text-sm text-[var(--warning-text)]">
                {fill(L.inviteOnce, { date: formatDate(issued.expiresAt, locale), phone: `\u2066${showPhone(issued.phone)}\u2069` })}
              </p>
              <p dir="ltr" role="status" className="select-all font-mono text-2xl font-semibold text-[var(--foreground)] rtl:text-end">
                {issued.code}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <WhatsAppLink href={issued.whatsappUrl} L={L} />
                <CopyButton text={issued.code} label={L.copyCode} L={L} />
              </div>
            </div>
          )}
        </section>
      </div>
    </ModalShell>
  );
}
