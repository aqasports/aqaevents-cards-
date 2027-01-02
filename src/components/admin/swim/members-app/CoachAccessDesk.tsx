"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Input, ModalShell, PageHeader, Select, SkeletonCard } from "@/components/admin/ui";
import type { AppAccessState } from "@/lib/app-access";
import { fill } from "./app-access-labels";
import { AskButton, CopyButton, StateBadge, WhatsAppLink, callErp, errorLabel, useAppAccessLabels } from "./app-access-ui";
import { formatDate } from "./format-date";

const ROLES = ["coach", "head_coach", "assistant"] as const;
type Role = (typeof ROLES)[number];

interface CoachRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  groupCount: number;
  role: Role | null;
  state: AppAccessState;
  lastActiveAt: string | null;
  alertsOn: boolean;
}

interface NewLogin {
  email: string;
  password: string;
  message: string;
  whatsappUrl: string | null;
}

const URL = "/api/admin/swim/coach-app";

/** Coaches who have groups and cannot sign in come first. */
const byNeed = (a: CoachRow, b: CoachRow) =>
  Number(b.state === "none" && b.groupCount > 0) - Number(a.state === "none" && a.groupCount > 0) ||
  b.groupCount - a.groupCount ||
  a.name.localeCompare(b.name);

/** Logins of the AQA Coaches app. Loads when opened and after a change; no polling. */
export function CoachAccessDesk() {
  const { L, locale, dir } = useAppAccessLabels();
  const [coaches, setCoaches] = useState<CoachRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setCoaches((await callErp<{ coaches: CoachRow[] }>(URL)).coaches.sort(byNeed));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const missing = coaches?.filter((c) => c.state === "none" && c.groupCount > 0).length ?? 0;
  const open = coaches?.find((c) => c.id === openId);

  return (
    <div dir={dir} className="space-y-4">
      <PageHeader
        title={L.coachesTitle}
        description={
          coaches ? fill(L.coachesSummary, { n: coaches.filter((c) => c.state !== "none").length, total: coaches.length }) : undefined
        }
        action={
          <Button variant="secondary" onClick={() => setAdding(true)}>
            {L.addCoach}
          </Button>
        }
      />
      {failed && (
        <Alert tone="danger">
          <span className="me-3">{L.loadFailed}</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {L.retry}
          </Button>
        </Alert>
      )}
      {missing > 0 && <Alert tone="warning">{fill(L.coachesMissing, { n: missing })}</Alert>}
      {!coaches ? (
        !failed && <SkeletonCard rows={6} />
      ) : coaches.length === 0 ? (
        <EmptyState title={L.noCoach} />
      ) : (
        <Card padding={false}>
          <ul className="divide-y divide-[var(--border)]">
            {coaches.map((coach) => (
              <li
                key={coach.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_7rem_minmax(0,1.6fr)_9rem]"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--foreground)]">{coach.name}</p>
                  <p className="truncate text-xs text-[var(--muted)]">
                    {coach.role ? L[`role_${coach.role}`] : ""}
                    {coach.role && coach.email ? " · " : ""}
                    {coach.role && coach.email ? <bdi>{coach.email}</bdi> : null}
                  </p>
                </div>
                <p className="text-end text-sm tabular-nums text-[var(--muted)] md:text-start">{fill(L.groups, { n: coach.groupCount })}</p>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <StateBadge state={coach.state} L={L} />
                  {coach.lastActiveAt && (
                    <span className="text-xs text-[var(--muted)]">{fill(L.lastActive, { date: formatDate(coach.lastActiveAt, locale) })}</span>
                  )}
                  {coach.state === "connected" && (
                    <span className="text-xs text-[var(--muted)]">{coach.alertsOn ? L.alertsOn : L.alertsOff}</span>
                  )}
                </div>
                <Button
                  size="sm"
                  variant={coach.state === "none" && coach.groupCount > 0 ? "primary" : "secondary"}
                  className="justify-self-end"
                  aria-label={`${coach.state === "none" ? L.createAccess : L.manage}: ${coach.name}`}
                  onClick={() => setOpenId(coach.id)}
                >
                  {coach.state === "none" ? L.createAccess : L.manage}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {open && <CoachDialog key={open.id} coach={open} onChanged={load} onClose={() => setOpenId(null)} />}
      {adding && (
        <AddCoachDialog
          onClose={() => setAdding(false)}
          onAdded={async (id) => {
            await load();
            setAdding(false);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
}

function CoachDialog({ coach, onChanged, onClose }: { coach: CoachRow; onChanged: () => Promise<void>; onClose: () => void }) {
  const { L, dir } = useAppAccessLabels();
  // Kept from the opening: a reload after "create" must not turn this dialog into the other one.
  const [creating] = useState(coach.state === "none");
  const [email, setEmail] = useState(coach.email ?? "");
  const [phone, setPhone] = useState(coach.phone ?? "");
  const [role, setRole] = useState<Role>(coach.role ?? "coach");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [login, setLogin] = useState<NewLogin | null>(null);

  const run = async (action: string, extra: Record<string, unknown>, after: (data: never) => string | void) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const text = after(await callErp<never>(URL, "POST", { action, coachId: coach.id, ...extra }));
      if (text) setNotice(text);
      if (action !== "test_alert") await onChanged();
    } catch (err) {
      setError(errorLabel(err, L));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    creating
      ? run("create", { email, phone, role }, (data: NewLogin) => setLogin(data))
      : run("update", { email, phone, role }, () => L.saved);

  if (login) {
    return (
      <ModalShell title={fill(L.readyTitle, { name: coach.name })} closeLabel={L.close} onClose={onClose}>
        <div dir={dir} className="space-y-4">
          <p className="text-sm text-[var(--warning-text)]">{L.shownOnce}</p>
          <dl className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <div>
              <dt className="text-xs text-[var(--muted)]">{L.email}</dt>
              <dd dir="ltr" className="select-all break-all text-base text-[var(--foreground)] rtl:text-end">{login.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">{L.password}</dt>
              <dd dir="ltr" className="select-all font-mono text-xl font-semibold text-[var(--foreground)] rtl:text-end">{login.password}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={login.message} label={L.copyMessage} L={L} />
            {login.whatsappUrl && <WhatsAppLink href={login.whatsappUrl} L={L} />}
            <Button variant="ghost" onClick={onClose}>
              {L.done}
            </Button>
          </div>
          <p className="text-sm text-[var(--muted)]">{login.whatsappUrl ? L.pasteHint : L.noWhatsapp}</p>
        </div>
      </ModalShell>
    );
  }

  const changed = creating || email !== (coach.email ?? "") || phone !== (coach.phone ?? "") || role !== coach.role;
  return (
    <ModalShell title={fill(L.accessOf, { name: coach.name })} closeLabel={L.close} onClose={onClose} busy={busy}>
      <div dir={dir} className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Input
            label={L.email}
            type="email"
            dir="ltr"
            autoComplete="off"
            placeholder="coach@aqasports.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Input
            label={L.phone}
            hint={L.phoneHint}
            type="tel"
            dir="ltr"
            autoComplete="off"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Select label={L.role} hint={L[`roleHint_${role}`]} value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {ROLES.map((key) => (
              <option key={key} value={key}>
                {L[`role_${key}`]}
              </option>
            ))}
          </Select>
          {creating && <p className="text-sm text-[var(--muted)]">{L.passwordAuto}</p>}
          <Button type="submit" loading={busy} disabled={!changed || !email.trim()}>
            {creating ? L.createAccess : L.save}
          </Button>
        </form>
        {!creating && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-5">
            <AskButton
              label={L.newPassword}
              text={L.newPasswordText}
              busy={busy}
              onConfirm={() => void run("reset_password", {}, (data: NewLogin) => setLogin(data))}
              L={L}
            />
            {coach.state === "connected" && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run("test_alert", {}, ({ devices }: { devices: number }) =>
                      devices > 0 ? fill(L.testSent, { n: devices }) : L.testNone
                    )
                  }
                >
                  {L.testAlert}
                </Button>
                <AskButton
                  label={L.signOut}
                  text={L.signOutText}
                  busy={busy}
                  onConfirm={() => void run("sign_out", {}, () => L.signedOutDone)}
                  L={L}
                />
              </>
            )}
            {coach.state === "blocked" ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run("set_enabled", { enabled: true }, () => L.unblockedDone)}>
                {L.unblock}
              </Button>
            ) : (
              <AskButton
                label={L.block}
                text={L.blockText}
                danger
                busy={busy}
                onConfirm={() => void run("set_enabled", { enabled: false }, () => L.blockedDone)}
                L={L}
              />
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

function AddCoachDialog({ onAdded, onClose }: { onAdded: (id: string) => Promise<void>; onClose: () => void }) {
  const { L, dir } = useAppAccessLabels();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAdded((await callErp<{ id: string }>("/api/admin/coaches", "POST", { name })).id);
    } catch (err) {
      setError(errorLabel(err, L));
      setBusy(false);
    }
  };

  return (
    <ModalShell title={L.addCoach} closeLabel={L.close} onClose={onClose} busy={busy}>
      <form
        dir={dir}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label={L.name} hint={L.addHint} autoComplete="off" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" loading={busy} disabled={!name.trim()}>
          {L.addCoach}
        </Button>
      </form>
    </ModalShell>
  );
}
