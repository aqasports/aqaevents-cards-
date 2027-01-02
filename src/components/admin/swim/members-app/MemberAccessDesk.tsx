"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, SkeletonCard } from "@/components/admin/ui";
import type { AppAccessState } from "@/lib/app-access";
import { fill } from "./app-access-labels";
import { StateBadge, callErp, useAppAccessLabels } from "./app-access-ui";
import { formatDate } from "./format-date";
import { MemberAppAccessDialog } from "./MemberAppAccessDialog";

interface SwimmerRow {
  id: string;
  swimId: string;
  fullName: string;
  phone: string;
  state: AppAccessState;
  lastActiveAt: string | null;
}

const FILTERS: AppAccessState[] = ["none", "invited", "expired", "connected", "signed_out", "never", "blocked"];
const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Access of every swimmer to the AQA Members app. Loads when opened and after a change; no polling. */
export function MemberAccessDesk() {
  const { L, locale, dir } = useAppAccessLabels();
  const [swimmers, setSwimmers] = useState<SwimmerRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<AppAccessState | null>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<SwimmerRow | null>(null);

  const load = useCallback(async () => {
    try {
      setSwimmers((await callErp<{ swimmers: SwimmerRow[] }>("/api/admin/swim/member-app")).swimmers);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const map = new Map<AppAccessState, number>();
    for (const s of swimmers ?? []) map.set(s.state, (map.get(s.state) ?? 0) + 1);
    return map;
  }, [swimmers]);

  const shown = useMemo(() => {
    const text = plain(search.trim());
    const digits = text.replace(/\D/g, "").replace(/^0/, "");
    return (swimmers ?? []).filter(
      (s) =>
        (!filter || s.state === filter) &&
        (!text ||
          plain(`${s.fullName} ${s.swimId}`).includes(text) ||
          (digits.length > 2 && s.phone.replace(/\D/g, "").includes(digits)))
    );
  }, [swimmers, filter, search]);

  return (
    <div dir={dir} className="space-y-4">
      <PageHeader
        title={L.membersTitle}
        description={swimmers ? fill(L.membersSummary, { n: counts.get("connected") ?? 0, total: swimmers.length }) : undefined}
      />
      {failed && (
        <Alert tone="danger">
          <span className="me-3">{L.loadFailed}</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {L.retry}
          </Button>
        </Alert>
      )}
      {!swimmers ? (
        !failed && <SkeletonCard rows={8} />
      ) : (
        <>
          <div className="space-y-3">
            <div className="max-w-md">
              <Input type="search" aria-label={L.search} placeholder={L.search} autoComplete="off" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              {[null, ...FILTERS.filter((state) => counts.has(state) || state === filter)].map((state) => (
                <button
                  key={state ?? "all"}
                  type="button"
                  aria-pressed={filter === state}
                  onClick={() => setFilter(state)}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                    filter === state
                      ? "border-[var(--primary)] bg-[var(--primary-light)] font-semibold text-[var(--foreground)]"
                      : "border-[var(--border)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {state ? L[`state_${state}`] : L.all}
                  <span className="tabular-nums">{state ? counts.get(state) ?? 0 : swimmers.length}</span>
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <EmptyState title={L.none} />
          ) : (
            <Card padding={false}>
              <ul className="divide-y divide-[var(--border)]">
                {shown.map((swimmer) => (
                  <li
                    key={swimmer.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)_7rem]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--foreground)]">{swimmer.fullName}</p>
                      <p className="truncate text-xs text-[var(--muted)]">
                        <bdi>{swimmer.swimId}</bdi>
                        {swimmer.phone ? " · " : ""}
                        <bdi>{swimmer.phone}</bdi>
                      </p>
                    </div>
                    <div className="order-last col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 md:order-none md:col-span-1">
                      <StateBadge state={swimmer.state} L={L} />
                      {swimmer.lastActiveAt && (
                        <span className="text-xs text-[var(--muted)]">{fill(L.lastActive, { date: formatDate(swimmer.lastActiveAt, locale) })}</span>
                      )}
                    </div>
                    <Button size="sm" variant="secondary" className="justify-self-end" aria-label={`${L.manage}: ${swimmer.fullName}`} onClick={() => setOpen(swimmer)}>
                      {L.manage}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      {open && <MemberAppAccessDialog memberId={open.id} memberName={open.fullName} onChanged={load} onClose={() => setOpen(null)} />}
    </div>
  );
}
