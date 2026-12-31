"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Alert, Badge, Button, Card, ModalShell, PageHeader, Select } from "@/components/admin/ui";
import { swimmerSearch } from "@/components/admin/menu/admin-shared";
import { HommeRosterImportModal } from "@/components/admin/swim/HommeRosterImportModal";
import { useLocale } from "@/lib/i18n";
import { combinedGroup, getMemberPaymentSituation, getSwimLevelLabel, isMemberPoolPaid } from "@/lib/swim-groups";
import { AddSwimmerDialog, type SwimmerGroupOption } from "./AddSwimmerDialog";
import { matchesSwimmer } from "./swimmer-search";
import { fillLabel, SWIMMERS_LABELS, type SwimmersLabel } from "./swimmers-labels";

type SwimmerGroup = { id: string; name: string; coachName: string | null; schedule: string; active?: boolean };

export interface SwimmerRow {
  id: string;
  swimId: string;
  fullName: string;
  phone: string;
  email: string | null;
  photoUrl: string | null;
  dateOfStart: string;
  category: string;
  level: string;
  formula: string;
  duration: string | null;
  priceDA: number;
  paymentStatus: "unpaid" | "paid" | "partial";
  groupStatus: "proposed" | "accepted" | "rejected";
  rejectionReason: string | null;
  notes: string | null;
  groupId: string | null;
  group: SwimmerGroup | null;
  effectivelyUnassigned?: boolean;
  groupNames?: string | null;
  card: { cardCode: string; publicToken: string } | null;
  payments: Array<{ id: string; amount: number; notes: string | null; paidAt: string }>;
}

const CATEGORIES = ["homme", "femme", "enfants", "apnea"] as const;
const PAYMENTS = ["paid", "partial", "unpaid", "debt_only", "unassigned"] as const;
const STATUS_TONE = { accepted: "success", proposed: "warning", rejected: "danger" } as const;
const PAY_TONE = { paid: "success", partial: "warning", unpaid: "danger" } as const;
const ROW = "lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-4";

const money = (amount: number) => amount.toLocaleString("fr-DZ");

/** The message goes to the swimmer: it stays in French, whatever language the ERP is in. */
function whatsAppUrl(member: SwimmerRow, group: SwimmerGroup | null) {
  if (!member.phone) return null;
  const digits = member.phone.replace(/[^0-9]/g, "");
  const phone = digits.startsWith("0") ? `213${digits.slice(1)}` : digits;
  const text = encodeURIComponent(
    `Salam ${member.fullName},\n\n` +
      `Votre inscription AQA Swim est confirmee.\n` +
      `Identifiant Nageur: ${member.swimId}\n` +
      `Groupe: ${group ? `${group.name} (${group.schedule})` : "En attente d'affectation"}\n` +
      `${group?.coachName ? `Coach: ${group.coachName}\n` : ""}` +
      `Consultez votre profil et badge en ligne ici:\nhttps://aqasports.com/swim/profile/${member.swimId}\n\n` +
      `A tres bientot au bassin!\nEquipe AQA Sports`
  );
  return `https://wa.me/${phone}?text=${text}`;
}

function exportCsv(members: SwimmerRow[], groups: SwimmerGroup[]) {
  const headers = [
    "Swimmer ID", "Full Name", "Phone", "Email", "Category", "Level", "Formula", "Duration", "Price DA", "Group",
    "Coach", "Payment Status", "Group Status", "Date of Start",
  ];
  const rows = members.map((m) => {
    const group = combinedGroup(m, groups);
    return [
      m.swimId,
      `"${m.fullName.replace(/"/g, '""')}"`,
      `"${m.phone || ""}"`,
      `"${m.email || ""}"`,
      m.category,
      getSwimLevelLabel(m.level),
      m.formula,
      m.duration || "3m",
      m.priceDA,
      `"${group?.name || "Unassigned"}"`,
      `"${group?.coachName || ""}"`,
      m.paymentStatus,
      m.groupStatus,
      new Date(m.dateOfStart).toLocaleDateString("fr-DZ"),
    ];
  });
  const url = URL.createObjectURL(
    new Blob([[headers, ...rows].map((row) => row.join(",")).join("\n")], { type: "text/csv;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `aqa_swim_members_${new Date().toISOString().split("T")[0]}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function SwimmersDesk<T extends SwimmerRow>({
  members,
  groups,
  loading,
  onPay,
  onReload,
}: {
  members: T[];
  groups: SwimmerGroupOption[];
  loading: boolean;
  onPay: (member: T) => void;
  onReload: () => Promise<void>;
}) {
  const { locale, dir } = useLocale();
  const labels = SWIMMERS_LABELS[locale];
  const term = swimmerSearch.use();

  const [category, setCategory] = useState("all");
  const [level, setLevel] = useState("all");
  const [payment, setPayment] = useState("all");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [moreFor, setMoreFor] = useState<T | null>(null);
  const [deleting, setDeleting] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtering = category !== "all" || level !== "all" || payment !== "all";

  const shown = useMemo(
    () =>
      members.filter((m) => {
        if (!matchesSwimmer(m, term)) return false;
        if (category !== "all" && m.category !== category) return false;
        const old = m.level === "old_aqa" || m.level === "intermediate" || m.level === "advanced";
        if (level === "old_aqa" && !old) return false;
        if (level === "new_aqa" && m.level !== "new_aqa" && m.level !== "beginner") return false;
        if (payment === "all") return true;
        const sit = getMemberPaymentSituation(m);
        const status = sit.isAssigned ? sit.effectivePaymentStatus : m.paymentStatus;
        if (payment === "debt_only") return sit.isDebtOnly;
        if (payment === "unassigned") return !sit.isAssigned && !sit.isDebtOnly;
        if (!sit.isLinkedToPayment) return false;
        if (payment === "unpaid") return status === "unpaid" || sit.debt > 0;
        if (payment === "paid") return status === "paid" && sit.debt === 0;
        return status === "partial";
      }),
    [members, term, category, level, payment]
  );

  async function deleteSwimmer() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/members/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || labels.failed);
      }
      setDeleting(null);
      await onReload();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : labels.failed);
    } finally {
      setBusy(false);
    }
  }

  const filterSelect = (value: string, set: (next: string) => void, all: string, options: [string, string][]) => (
    <Select value={value} onChange={(event) => set(event.target.value)} aria-label={all}>
      <option value="all">{all}</option>
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </Select>
  );

  const moreGroup = moreFor ? combinedGroup<SwimmerGroup>(moreFor, groups) : null;
  const moreWhatsApp = moreFor ? whatsAppUrl(moreFor, moreGroup) : null;
  const sheetLink =
    "flex min-h-[48px] w-full items-center rounded-xl border border-[var(--border)] px-4 text-start text-sm font-semibold transition-colors hover:bg-[var(--surface-2)]";

  return (
    <div className="space-y-4" dir={dir}>
      <PageHeader
        title={labels.title}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAdding(true)}>{labels.add}</Button>
            <Button variant="secondary" onClick={() => exportCsv(shown, groups)}>
              {labels.exportCsv}
            </Button>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              {labels.importRoster}
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 items-center gap-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        {filterSelect(category, setCategory, labels.allCategories, CATEGORIES.map((key) => [key, labels[`cat_${key}`]]))}
        {filterSelect(level, setLevel, labels.allLevels, [
          ["new_aqa", labels.level_new_aqa],
          ["old_aqa", labels.level_old_aqa],
        ])}
        {filterSelect(payment, setPayment, labels.allPayments, PAYMENTS.map((key) => [key, labels[`pay_${key}`]]))}
        <p className="text-end text-sm text-[var(--muted)]" aria-live="polite">
          {fillLabel(labels.shown, { n: shown.length, total: members.length })}
        </p>
      </div>

      <Card>
        <div className={`hidden border-b border-[var(--border)] pb-2 text-xs font-semibold text-[var(--muted)] ${ROW}`}>
          <span>{labels.colSwimmer}</span>
          <span>{labels.colGroup}</span>
          <span>{labels.colPayment}</span>
          {/* Same width as the two buttons of a row. */}
          <span className="w-44" />
        </div>
        {loading ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">{labels.loading}</p>
        ) : shown.length === 0 ? (
          <div className="space-y-3 py-8 text-center text-sm text-[var(--muted)]">
            <p>
              {labels.none} {filtering && labels.noneFiltered}
            </p>
            {filtering && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCategory("all");
                  setLevel("all");
                  setPayment("all");
                }}
              >
                {labels.clearFilters}
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {shown.map((m) => {
              const group = combinedGroup<SwimmerGroup>(m, groups);
              const sit = getMemberPaymentSituation(m);
              const levelKey = `level_${m.level === "beginner" ? "new_aqa" : m.level === "new_aqa" ? "new_aqa" : "old_aqa"}` as SwimmersLabel;
              const categoryKey = `cat_${m.category}` as SwimmersLabel;
              return (
                <li key={m.id} className={`space-y-2.5 py-3 lg:space-y-0 ${ROW}`}>
                  <div className="flex min-w-0 items-center gap-3">
                    {m.photoUrl ? (
                      <img src={m.photoUrl} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-xs font-bold text-[var(--muted)]">
                        {m.fullName.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <Link
                        prefetch={false}
                        href={`/admin/swim/members/${m.swimId}`}
                        className="block truncate text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)]"
                      >
                        {m.fullName}
                      </Link>
                      <p className="truncate text-xs text-[var(--muted)]">
                        <bdi>{m.phone || labels.noPhone}</bdi> · <bdi>{m.swimId}</bdi> · {labels[categoryKey] ?? m.category}
                      </p>
                    </div>
                  </div>

                  <div className="min-w-0 text-xs text-[var(--muted)]">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className={group ? "font-medium text-[var(--foreground)]" : "text-[var(--warning-text)]"}>
                        {group ? <bdi>{group.name}</bdi> : labels.noGroup}
                      </span>
                      <span title={m.groupStatus === "rejected" ? m.rejectionReason || labels.noReason : undefined}>
                        <Badge size="sm" tone={STATUS_TONE[m.groupStatus]}>
                          {labels[`status_${m.groupStatus}`]}
                        </Badge>
                      </span>
                    </p>
                    <p className="mt-0.5">
                      {[
                        group && (group.coachName ? fillLabel(labels.coach, { name: group.coachName }) : group.schedule),
                        !group && (m.effectivelyUnassigned || (m.group && m.group.active === false)) && labels.archived,
                        labels[levelKey],
                        group && m.formula,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>

                  <div className="min-w-0 text-xs text-[var(--muted)]">
                    <p className="flex flex-wrap items-center gap-2">
                      {!sit.isLinkedToPayment ? (
                        <Badge size="sm">{labels.payNone}</Badge>
                      ) : sit.isDebtOnly ? (
                        <Badge size="sm" tone="danger">
                          {fillLabel(labels.payDebt, { n: money(sit.debt) })}
                        </Badge>
                      ) : (
                        <Badge size="sm" tone={PAY_TONE[sit.effectivePaymentStatus]}>
                          {labels[`pay_${sit.effectivePaymentStatus}`]}
                        </Badge>
                      )}
                      <bdi className="text-sm font-medium tabular-nums text-[var(--foreground)]">{money(sit.effectivePriceDA)} DA</bdi>
                      {isMemberPoolPaid(m.notes) && (
                        <Badge size="sm" tone="info">
                          {labels.poolpaid}
                        </Badge>
                      )}
                    </p>
                    <p className="mt-1">{m.card ? <bdi>{m.card.cardCode}</bdi> : labels.noCard}</p>
                  </div>

                  <div className="flex gap-2 lg:w-44 lg:justify-end">
                    <Button size="sm" className="flex-1 whitespace-nowrap lg:flex-none" onClick={() => onPay(m)}>
                      {labels.pay}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1 lg:flex-none"
                      aria-label={fillLabel(labels.moreFor, { name: m.fullName })}
                      onClick={() => setMoreFor(m)}
                    >
                      {labels.more}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {moreFor && (
        <ModalShell title={moreFor.fullName} closeLabel={labels.close} onClose={() => setMoreFor(null)} maxWidth="max-w-sm">
          <div className="space-y-2">
            <Link href={`/admin/swim/members/${moreFor.swimId}`} className={sheetLink}>
              {labels.openProfile}
            </Link>
            {moreWhatsApp && (
              <a href={moreWhatsApp} target="_blank" rel="noopener noreferrer" className={sheetLink}>
                {labels.whatsapp}
              </a>
            )}
            {moreFor.card && (
              <Link href={`/swim/card/${moreFor.card.publicToken}`} target="_blank" className={sheetLink}>
                {fillLabel(labels.openCard, { code: moreFor.card.cardCode })}
              </Link>
            )}
            <button
              type="button"
              className={`${sheetLink} text-[var(--danger-text)]`}
              onClick={() => {
                setError(null);
                setDeleting(moreFor);
                setMoreFor(null);
              }}
            >
              {labels.delete}
            </button>
          </div>
        </ModalShell>
      )}

      {deleting && (
        <ModalShell
          title={labels.deleteTitle}
          closeLabel={labels.close}
          onClose={() => setDeleting(null)}
          busy={busy}
          maxWidth="max-w-md"
          footer={
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setDeleting(null)}>
                {labels.cancel}
              </Button>
              <Button variant="danger" className="flex-1" loading={busy} onClick={deleteSwimmer}>
                {labels.deleteYes}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>{fillLabel(labels.deleteBody, { name: deleting.fullName, id: deleting.swimId })}</p>
            {error && <Alert tone="danger">{error}</Alert>}
          </div>
        </ModalShell>
      )}

      {adding && <AddSwimmerDialog groups={groups} onClose={() => setAdding(false)} onSaved={() => void onReload()} />}
      <HommeRosterImportModal
        isOpen={importing}
        onClose={() => setImporting(false)}
        onSuccess={() => {
          setImporting(false);
          void onReload();
        }}
      />
    </div>
  );
}
