"use client";

import { useEffect, useState, useMemo } from "react";
import { Alert, PageHeader, Badge, Button, Input, Card, ModalShell, Select, Textarea } from "@/components/admin/ui";
import { useLocale } from "@/lib/i18n";
import { getSwimLevelLabel } from "@/lib/swim-groups";
import { fillLabel } from "@/components/admin/swim/members/swimmers-labels";
import { LEADS_LABELS, type LeadsLabel } from "@/components/admin/swim/leads/leads-labels";
import {
  EQUIPMENT_ARTICLES,
  EquipmentArticleId,
  SwimLeadDetails,
  getArticleLabel,
  getArticleShortLabel,
  cleanLeadNotesDisplay,
} from "@/lib/swim-lead-details";
import { calculateSwimPrice, SwimCategory, SwimDuration, SwimFrequency } from "@/lib/swim-pricing";

function formatDA(amount: number): string {
  return `${amount.toLocaleString("fr-DZ")} DA`;
}

function unfinishedMessage(fullName: string): string {
  return `Salam ${fullName}, vous avez commence votre inscription AQA Swim sur notre site. Pouvons-nous vous aider a la terminer ?`;
}

interface SwimLead {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  birthDate?: string | null;
  category: string;
  level: string;
  frequency: string;
  formula: string;
  duration: string;
  preferredDays: string | null;
  notes: string | null;
  status: "pending" | "called" | "confirmed" | "rejected" | "incomplete";
  createdAt: string;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  details?: SwimLeadDetails;
}

interface SwimGroup {
  id: string;
  name: string;
  category: string;
  level: string;
  coachName: string | null;
  schedule: string;
  active: boolean;
  isSolid?: boolean;
}

const STATUSES = ["pending", "incomplete", "called", "confirmed", "rejected", "all"] as const;
const STATUS_TONE = { pending: "warning", incomplete: "warning", called: "info", confirmed: "success", rejected: "danger" } as const;

const LEVELS = new Set(["beginner", "intermediate", "advanced", "new_aqa", "old_aqa"]);

// "I stopped here": the lead id stays in this browser only.
const BOOKMARK_KEY = "aqa-swim-waitlist-bookmark";

function whatsAppUrl(phone: string, text: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits.startsWith("0") ? `213${digits.slice(1)}` : digits}?text=${encodeURIComponent(text)}`;
}

export default function SwimLeadsPage() {
  const { locale, dir } = useLocale();
  const labels = LEADS_LABELS[locale];
  /** The label of a stored value, or the value itself when it is not a known one. */
  const word = (prefix: string, value: string) => labels[`${prefix}_${value}` as LeadsLabel] ?? value;
  const [leads, setLeads] = useState<SwimLead[]>([]);
  const [groups, setGroups] = useState<SwimGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>("pending");
  const [equipmentFilter, setEquipmentFilter] = useState<"all" | "equipment_only" | "no_equipment">("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Deep View Inspector Drawer
  const [selectedLeadForInspection, setSelectedLeadForInspection] = useState<SwimLead | null>(null);
  const [editingNotes, setEditingNotes] = useState("");
  const [editingEquipmentArticles, setEditingEquipmentArticles] = useState<EquipmentArticleId[]>([]);
  const [editingEquipmentSize, setEditingEquipmentSize] = useState("");
  const [editingEquipmentNotes, setEditingEquipmentNotes] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Promote Modal
  const [promotingLead, setPromotingLead] = useState<SwimLead | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [coachMessage, setCoachMessage] = useState("");
  const [issueCard, setIssueCard] = useState(true);
  const [customCardCode, setCustomCardCode] = useState("");
  const [submittingPromote, setSubmittingPromote] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [solidOnly, setSolidOnly] = useState(false);
  // The swimmer this request belongs to: undefined while unknown, null when there is none.
  const [existing, setExisting] = useState<{ fullName: string; swimId: string } | null | undefined>(undefined);
  const [promoteSuccess, setPromoteSuccess] = useState<string | null>(null);
  const [acceptingLeadId, setAcceptingLeadId] = useState<string | null>(null);

  // Add Manual Lead Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newCategory, setNewCategory] = useState("homme");
  const [newLevel, setNewLevel] = useState("beginner");
  const [newFrequency, setNewFrequency] = useState("1x");
  const [newFormula, setNewFormula] = useState("G10");
  const [newDuration, setNewDuration] = useState("3m");
  const [newPreferredDays, setNewPreferredDays] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newAge, setNewAge] = useState("");
  const [newWhatsapp, setNewWhatsapp] = useState("");
  const [newArticles, setNewArticles] = useState<EquipmentArticleId[]>([]);
  const [newEquipmentNotes, setNewEquipmentNotes] = useState("");
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // The server keeps unfinished requests out of "all": they are the only ones loaded apart.
  const source = activeTab === "incomplete" ? "incomplete" : "all";

  async function loadData(options?: { silent?: boolean }) {
    if (!options?.silent) setLoading(true);
    try {
      const [leadsRes, groupsRes] = await Promise.all([
        fetch(`/api/admin/swim/leads?status=${source}&type=swim`),
        fetch("/api/admin/swim/groups"),
      ]);
      if (!leadsRes.ok) setPageError(labels.loadFailed);
      if (leadsRes.ok) {
        const data: SwimLead[] = await leadsRes.json();
        setLeads(data);

        // Keep inspected lead in sync if drawer is open
        if (selectedLeadForInspection) {
          const fresh = data.find((l) => l.id === selectedLeadForInspection.id);
          if (fresh) {
            setSelectedLeadForInspection(fresh);
            setEditingNotes(fresh.details?.userNotes ?? cleanLeadNotesDisplay(fresh.notes));
            setEditingEquipmentArticles(fresh.details?.equipment.articles || []);
            setEditingEquipmentSize(fresh.details?.equipment.size || "");
            setEditingEquipmentNotes(fresh.details?.equipment.notes || "");
          }
        }
      }
      if (groupsRes.ok) {
        const grp = await groupsRes.json();
        setGroups(grp);
      }
    } catch (err) {
      console.error(err);
      setPageError(labels.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [source]);

  const [bookmarkId, setBookmarkIdState] = useState<string | null>(null);
  useEffect(() => {
    try {
      setBookmarkIdState(window.localStorage.getItem(BOOKMARK_KEY));
    } catch {
      /* storage blocked: the bookmark stays in memory */
    }
  }, []);
  function setBookmarkId(id: string | null) {
    setBookmarkIdState(id);
    try {
      if (id) window.localStorage.setItem(BOOKMARK_KEY, id);
      else window.localStorage.removeItem(BOOKMARK_KEY);
    } catch {
      /* storage blocked */
    }
  }

  function openPromote(lead: SwimLead) {
    setPromotingLead(lead);
    // Empty keeps every group the person asked for.
    setSelectedGroupId("");
    setCoachMessage("");
    setCustomCardCode("");
    setPromoteError(null);
  }

  // Same order as the server: the member id first, then the swimmer ID they typed.
  const asked = promotingLead?.details?.demographics;
  const askedMemberId = asked?.memberId;
  const askedSwimId = asked?.personalId?.trim().toUpperCase();
  useEffect(() => {
    setExisting(undefined);
    const ids = [askedMemberId, askedSwimId].filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    let current = true;
    (async () => {
      for (const id of ids) {
        const res = await fetch(`/api/admin/swim/members/${encodeURIComponent(id)}`);
        if (res.ok) return res.json();
        if (res.status !== 404) return undefined;
      }
      return null;
    })()
      .then((found) => current && setExisting(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [askedMemberId, askedSwimId]);

  function openInspector(lead: SwimLead) {
    setSelectedLeadForInspection(lead);
    setEditingNotes(lead.details?.userNotes ?? cleanLeadNotesDisplay(lead.notes));
    setEditingEquipmentArticles(lead.details?.equipment.articles || []);
    setEditingEquipmentSize(lead.details?.equipment.size || "");
    setEditingEquipmentNotes(lead.details?.equipment.notes || "");
    setSaveSuccessMsg(null);
  }

  function closeInspector() {
    setSelectedLeadForInspection(null);
    setSaveSuccessMsg(null);
  }

  async function handleUpdateStatus(id: string, status: string) {
    setPageError(null);
    try {
      const res = await fetch(`/api/admin/swim/leads/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      // Calling someone moves the bookmark to the next request in the list.
      if (status === "called" && filteredLeads.some((l) => l.id === id)) {
        setBookmarkId(filteredLeads[filteredLeads.findIndex((l) => l.id === id) + 1]?.id ?? null);
      }
      loadData({ silent: true });
    } catch (err) {
      console.error(err);
      setPageError(labels.failed);
    }
  }

  async function handleQuickAcceptLead(lead: SwimLead) {
    if (acceptingLeadId) return;
    setAcceptingLeadId(lead.id);
    setPageError(null);
    try {
      const groupIds = lead.details?.demographics.selectedGroupIds || [];
      const priceDA = lead.details?.demographics.priceDA ?? undefined;
      const res = await fetch("/api/admin/swim/leads/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: lead.id,
          groupIds,
          priceDA,
          issueCard: true,
        }),
      });
      if (res.ok) {
        if (selectedLeadForInspection?.id === lead.id) {
          setSelectedLeadForInspection(null);
        }
        await loadData({ silent: true });
      } else {
        const data = await res.json().catch(() => null);
        setPageError(data?.error || labels.failed);
      }
    } catch (err) {
      console.error(err);
      setPageError(labels.noAnswer);
    } finally {
      setAcceptingLeadId(null);
    }
  }

  async function handleSaveLeadDetails() {
    if (!selectedLeadForInspection) return;
    setSavingDetails(true);
    setSaveSuccessMsg(null);

    try {
      const currentDetails = selectedLeadForInspection.details;
      const updatedDetails: SwimLeadDetails = {
        equipment: {
          hasPack: editingEquipmentArticles.length > 0 || Boolean(currentDetails?.equipment.hasPack),
          articles: editingEquipmentArticles,
          articleLabels: editingEquipmentArticles.map(getArticleLabel),
          rawText: currentDetails?.equipment.rawText || null,
          size: editingEquipmentSize || null,
          notes: editingEquipmentNotes || null,
        },
        demographics: currentDetails?.demographics || {},
        userNotes: editingNotes.trim(),
      };

      const res = await fetch(`/api/admin/swim/leads/${selectedLeadForInspection.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          details: updatedDetails,
          notes: editingNotes.trim(),
        }),
      });

      if (res.ok) {
        const updatedLead: SwimLead = await res.json();
        setSelectedLeadForInspection(updatedLead);
        setSaveSuccessMsg(labels.savedMsg);
        setTimeout(() => setSaveSuccessMsg(null), 2500);
        loadData({ silent: true });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSavingDetails(false);
    }
  }

  function toggleArticle(articleId: EquipmentArticleId) {
    if (editingEquipmentArticles.includes(articleId)) {
      setEditingEquipmentArticles(editingEquipmentArticles.filter((a) => a !== articleId));
    } else {
      setEditingEquipmentArticles([...editingEquipmentArticles, articleId]);
    }
  }

  function toggleNewArticle(articleId: EquipmentArticleId) {
    if (newArticles.includes(articleId)) {
      setNewArticles(newArticles.filter((a) => a !== articleId));
    } else {
      setNewArticles([...newArticles, articleId]);
    }
  }

  async function handlePromoteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!promotingLead) return;
    setSubmittingPromote(true);
    setPromoteError(null);

    try {
      const selectedGroupIds = promotingLead.details?.demographics.selectedGroupIds || [];
      const res = await fetch("/api/admin/swim/leads/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: promotingLead.id,
          groupId: selectedGroupId || null,
          groupIds: !selectedGroupId && selectedGroupIds.length > 0 ? selectedGroupIds : undefined,
          coachMessage: coachMessage || null,
          issueCard,
          cardCode: customCardCode || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setPromoteSuccess(
          data.updatedExisting
            ? fillLabel(labels.assigned, { id: data.swimId })
            : fillLabel(labels.created, { id: data.swimId })
        );
        setTimeout(() => {
          setPromoteSuccess(null);
          setPromotingLead(null);
          if (selectedLeadForInspection?.id === promotingLead.id) {
            setSelectedLeadForInspection(null);
          }
          loadData({ silent: true });
        }, 1500);
      } else {
        const data = await res.json().catch(() => null);
        setPromoteError(data?.error || labels.failed);
        loadData({ silent: true });
      }
    } catch (err) {
      console.error(err);
      setPromoteError(labels.noAnswer);
    } finally {
      setSubmittingPromote(false);
    }
  }

  async function handleAddLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingAdd(true);
    setAddError(null);

    try {
      const res = await fetch("/api/admin/swim/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: newFullName,
          phone: newPhone,
          email: newEmail || null,
          category: newCategory,
          level: newLevel,
          frequency: newFrequency,
          formula: newFormula,
          duration: newDuration,
          preferredDays: newPreferredDays || null,
          notes: newNotes,
          city: newCity || null,
          age: newAge ? parseInt(newAge, 10) : null,
          whatsapp: newWhatsapp || null,
          articles: newArticles,
          hasEquipmentPack: newArticles.length > 0,
          equipmentNotes: newEquipmentNotes || null,
        }),
      });

      if (res.ok) {
        setShowAddModal(false);
        // Reset form
        setNewFullName("");
        setNewPhone("");
        setNewEmail("");
        setNewNotes("");
        setNewCity("");
        setNewAge("");
        setNewWhatsapp("");
        setNewArticles([]);
        setNewEquipmentNotes("");
        loadData({ silent: true });
      } else {
        const data = await res.json().catch(() => null);
        setAddError(data?.error || labels.failed);
      }
    } catch (err) {
      console.error(err);
      setAddError(labels.failed);
    } finally {
      setSubmittingAdd(false);
    }
  }

  // Analytics counts
  const stats = useMemo(() => {
    const total = leads.length;
    const withEquipment = leads.filter((l) => l.details?.equipment.hasPack).length;
    const confirmed = leads.filter((l) => l.status === "confirmed").length;

    let gogglesCount = 0;
    let capCount = 0;
    let swimsuitCount = 0;

    leads.forEach((l) => {
      const arts = l.details?.equipment.articles || [];
      if (arts.includes("goggles")) gogglesCount++;
      if (arts.includes("cap")) capCount++;
      if (arts.includes("swimsuit")) swimsuitCount++;
    });

    return { total, withEquipment, confirmed, gogglesCount, capCount, swimsuitCount };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (activeTab !== "all" && l.status !== activeTab) return false;
      // Equipment filter
      if (equipmentFilter === "equipment_only" && !l.details?.equipment.hasPack) return false;
      if (equipmentFilter === "no_equipment" && l.details?.equipment.hasPack) return false;

      // Search query
      if (!searchTerm) return true;
      const q = searchTerm.toLowerCase();
      const city = l.details?.demographics.city?.toLowerCase() || "";
      const wa = l.details?.demographics.whatsapp || "";
      return (
        l.fullName.toLowerCase().includes(q) ||
        (l.phone && l.phone.includes(q)) ||
        (l.email && l.email.toLowerCase().includes(q)) ||
        city.includes(q) ||
        wa.includes(q) ||
        l.formula.toLowerCase().includes(q)
      );
    });
  }, [leads, activeTab, equipmentFilter, searchTerm]);

  const promoteGroups = groups.filter(
    (g) => g.active && g.category === promotingLead?.category && (!solidOnly || g.isSolid)
  );

  return (
    <div className="space-y-4" dir={dir}>
      <PageHeader title={labels.title} action={<Button onClick={() => setShowAddModal(true)}>{labels.add}</Button>} />

      {pageError && <Alert tone="danger">{pageError}</Alert>}

      <div className="mobile-scroll-tabs md:flex-wrap" role="group" aria-label={labels.title}>
        {STATUSES.map((status) => {
          const active = activeTab === status;
          const known = !loading && (status === "incomplete") === (source === "incomplete");
          return (
            <button
              key={status}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveTab(status)}
              className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors ${
                active
                  ? "bg-[var(--surface-2)] text-[var(--foreground)]"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {labels[`tab_${status}`]}
              {known && (
                <span className="text-xs text-[var(--muted)]">
                  {status === "all" ? leads.length : leads.filter((l) => l.status === status).length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Input
          type="search"
          placeholder={labels.search}
          aria-label={labels.search}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        <Select
          aria-label={labels.equipment}
          value={equipmentFilter}
          onChange={(e) => setEquipmentFilter(e.target.value as typeof equipmentFilter)}
        >
          <option value="all">{labels.equipAll}</option>
          <option value="equipment_only">{labels.equipYes}</option>
          <option value="no_equipment">{labels.equipNo}</option>
        </Select>
      </div>

      {!loading && source === "all" && stats.total > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--muted)]">
          <span>
            {fillLabel(labels.confirmedShare, {
              n: stats.confirmed,
              total: stats.total,
              percent: Math.round((stats.confirmed / stats.total) * 100),
            })}
          </span>
          <span>
            {fillLabel(labels.equipSummary, {
              n: stats.withEquipment,
              goggles: stats.gogglesCount,
              cap: stats.capCount,
              swimsuit: stats.swimsuitCount,
            })}
          </span>
        </p>
      )}

      {bookmarkId && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!filteredLeads.some((l) => l.id === bookmarkId)}
            title={filteredLeads.some((l) => l.id === bookmarkId) ? undefined : labels.bookmarkHidden}
            onClick={() =>
              document.getElementById(`lead-row-${bookmarkId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
            }
          >
            {labels.goBookmark}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setBookmarkId(null)}>
            {labels.clearBookmark}
          </Button>
        </div>
      )}

      <Card>
        {loading ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">{labels.loading}</p>
        ) : filteredLeads.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">{labels.none}</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {filteredLeads.map((lead) => {
              const demo = lead.details?.demographics;
              const equipment = lead.details?.equipment;
              const articles = equipment?.articles ?? [];
              const wanted = demo?.selectedGroupNames?.length ? demo.selectedGroupNames.join(" + ") : lead.preferredDays;
              const note = lead.details?.userNotes;
              const bookmarked = lead.id === bookmarkId;
              return (
                <li
                  key={lead.id}
                  id={`lead-row-${lead.id}`}
                  className={`space-y-3 py-4 xl:flex xl:items-start xl:justify-between xl:gap-6 xl:space-y-0 ${
                    bookmarked ? "bg-[var(--warning-bg)] px-3" : ""
                  }`}
                >
                  <div className="min-w-0 space-y-1 text-xs text-[var(--muted)]">
                    <p className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openInspector(lead)}
                        className="text-start text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)]"
                      >
                        {lead.fullName}
                      </button>
                      <Badge size="sm" tone={STATUS_TONE[lead.status]}>
                        {labels[`st_${lead.status}`]}
                      </Badge>
                      {bookmarked && (
                        <Badge size="sm" tone="warning">
                          {labels.stoppedHere}
                        </Badge>
                      )}
                      {demo?.memberType === "old" && (
                        <Badge size="sm" tone="primary">
                          {labels.oldMember} <bdi>{demo.personalId}</bdi>
                        </Badge>
                      )}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {lead.phone ? (
                        <a href={`tel:${lead.phone}`} className="text-sm font-medium text-[var(--primary)] hover:underline">
                          <bdi>{lead.phone}</bdi>
                        </a>
                      ) : (
                        <span>{labels.noPhone}</span>
                      )}
                      {lead.email && <bdi>{lead.email}</bdi>}
                      {demo?.city && <span>{demo.city}</span>}
                      {demo?.age && <span>{fillLabel(labels.years, { n: demo.age })}</span>}
                      {demo?.channel && <span>{fillLabel(labels.via, { name: demo.channel })}</span>}
                      <bdi>{new Date(lead.createdAt).toLocaleDateString("fr-DZ")}</bdi>
                    </p>
                    <p>
                      {[
                        word("cat", lead.category),
                        LEVELS.has(lead.level) ? word("lv", lead.level) : getSwimLevelLabel(lead.level),
                        ...(lead.status === "incomplete"
                          ? [labels.step1]
                          : [lead.formula, lead.frequency, word("du", lead.duration)]),
                        demo?.priceDA ? formatDA(demo.priceDA) : null,
                        demo?.goal,
                      ]
                        .filter(Boolean)
                        .map((text, i) => (
                          <span key={i}>
                            {i > 0 && " · "}
                            <bdi>{text}</bdi>
                          </span>
                        ))}
                    </p>
                    {wanted && <p className="text-[var(--foreground)]"><bdi>{wanted}</bdi></p>}
                    {demo?.timePref && demo.timePref !== lead.preferredDays && <p><bdi>{demo.timePref}</bdi></p>}
                    {equipment?.hasPack && (
                      <p>
                        {labels.equipment}
                        {articles.length > 0 && `: ${articles.map((id) => labels[`art_${id}`]).join(", ")}`}
                      </p>
                    )}
                    {note && <p className="line-clamp-2 italic">{note}</p>}
                  </div>

                  <div className="flex flex-wrap gap-2 xl:shrink-0 xl:justify-end">
                    {(lead.status === "pending" || lead.status === "incomplete") && (
                      <Button size="sm" variant="secondary" onClick={() => handleUpdateStatus(lead.id, "called")}>
                        {labels.markCalled}
                      </Button>
                    )}
                    {lead.phone && (
                      <a
                        href={whatsAppUrl(
                          lead.phone,
                          lead.status === "incomplete"
                            ? unfinishedMessage(lead.fullName)
                            : `Salam ${lead.fullName}, nous vous contactons concernant votre demande d'inscription AQA Swim (${lead.formula}, ${lead.frequency}). ${
                                equipment?.hasPack
                                  ? `Nous avons bien note vos articles d'equipement (${articles.map(getArticleShortLabel).join(", ") || "Pack"}). `
                                  : ""
                              }Avez-vous des questions sur les disponibilites de creneaux ?`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--success)]/40 bg-[var(--success-bg)] px-3 text-xs font-medium text-[var(--success-text)]"
                      >
                        WhatsApp
                      </a>
                    )}
                    {lead.status !== "confirmed" && (demo?.selectedGroupIds?.length ?? 0) > 0 && (
                      <Button
                        size="sm"
                        loading={acceptingLeadId === lead.id}
                        disabled={Boolean(acceptingLeadId)}
                        onClick={() => handleQuickAcceptLead(lead)}
                      >
                        {labels.accept}
                      </Button>
                    )}
                    {lead.status !== "confirmed" && (
                      <Button
                        size="sm"
                        variant={(demo?.selectedGroupIds?.length ?? 0) > 0 ? "secondary" : "primary"}
                        onClick={() => openPromote(lead)}
                      >
                        {labels.confirm}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => openInspector(lead)}>
                      {labels.details}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setBookmarkId(bookmarked ? null : lead.id)}>
                      {bookmarked ? labels.unpin : labels.pin}
                    </Button>
                    {lead.status !== "rejected" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[var(--danger-text)]"
                        onClick={() => handleUpdateStatus(lead.id, "rejected")}
                      >
                        {labels.reject}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* ========================================================================= */}
      {/* AQA DEEP LEAD INSPECTOR DRAWER / SHEET ("Fiche Prospect AQA - Deep View") */}
      {/* ========================================================================= */}
      {selectedLeadForInspection && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end" role="dialog" aria-modal="true" aria-label={selectedLeadForInspection.fullName}>
          <div className="w-full max-w-2xl bg-slate-950 border-s border-white/10 h-full overflow-y-auto flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-5 border-b border-white/10 bg-slate-900/80 sticky top-0 z-10 backdrop-blur-md flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white">
                    {selectedLeadForInspection.fullName}
                  </h2>
                  <Badge
                    tone={
                      selectedLeadForInspection.status === "confirmed"
                        ? "success"
                        : selectedLeadForInspection.status === "called"
                        ? "info"
                        : selectedLeadForInspection.status === "rejected"
                        ? "danger"
                        : "warning"
                    }
                  >
                    {labels[`st_${selectedLeadForInspection.status}`]}
                  </Badge>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {fillLabel(labels.received, {
                    date: `${new Date(selectedLeadForInspection.createdAt).toLocaleDateString("fr-DZ")} ${new Date(
                      selectedLeadForInspection.createdAt
                    ).toLocaleTimeString("fr-DZ", { hour: "2-digit", minute: "2-digit" })}`,
                  })}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={closeInspector}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  aria-label={labels.close}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Notification alert */}
            {saveSuccessMsg && (
              <div className="m-4 p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs font-semibold text-center">
                {saveSuccessMsg}
              </div>
            )}

            {/* Quick Action Contact Bar */}
            <div className="p-4 bg-slate-900/40 border-b border-white/5 flex flex-wrap items-center gap-2">
              <a
                href={`tel:${selectedLeadForInspection.phone}`}
                className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-300 font-semibold text-xs transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>{labels.call}</span>
              </a>

              <a
                href={`https://wa.me/${
                  selectedLeadForInspection.phone.replace(/[^0-9]/g, "").startsWith("0")
                    ? "213" + selectedLeadForInspection.phone.replace(/[^0-9]/g, "").slice(1)
                    : selectedLeadForInspection.phone.replace(/[^0-9]/g, "")
                }?text=${encodeURIComponent(
                  selectedLeadForInspection.status === "incomplete"
                    ? unfinishedMessage(selectedLeadForInspection.fullName)
                    : `Salam ${selectedLeadForInspection.fullName}, nous vous contactons concernant votre demande d'inscription AQA Swim (${selectedLeadForInspection.formula}, ${selectedLeadForInspection.frequency}). Avez-vous des questions pour finaliser votre groupe ?`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-300 font-semibold text-xs transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
                <span>WhatsApp</span>
              </a>

              {(selectedLeadForInspection.status === "pending" ||
                selectedLeadForInspection.status === "incomplete") && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleUpdateStatus(selectedLeadForInspection.id, "called")}
                >
                  {labels.markCalled}
                </Button>
              )}

              {selectedLeadForInspection.status !== "confirmed" && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    openPromote(selectedLeadForInspection);
                  }}
                >
                  {labels.confirm}
                </Button>
              )}
            </div>

            {/* Drawer Body Contents */}
            <div className="p-5 space-y-6 flex-1">
              {/* ========================================== */}
              {/* SECTION 1: PACK EQUIPEMENT & ARTICLES (AQA LEVEL HIGHLIGHT) */}
              {/* ========================================== */}
              <div className="p-4 rounded-2xl bg-slate-900 border border-cyan-500/30 shadow-[0_0_20px_rgba(0,242,255,0.06)] space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-cyan-950 flex items-center justify-center text-cyan-400 border border-cyan-500/40">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="7" cy="12" r="5" />
                        <circle cx="17" cy="12" r="5" />
                        <line x1="12" y1="12" x2="12" y2="12" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white tracking-tight">
                        {labels.equipment}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        {fillLabel(labels.equipCount, { n: editingEquipmentArticles.length })}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Visual Article Cards Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {EQUIPMENT_ARTICLES.map((article) => {
                    const isSelected = editingEquipmentArticles.includes(article.id);
                    return (
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        key={article.id}
                        onClick={() => toggleArticle(article.id)}
                        className={`text-start p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? "bg-cyan-950/40 border-cyan-500/50 shadow-[0_0_12px_rgba(0,242,255,0.12)]"
                            : "bg-slate-800/40 border-white/5 hover:border-white/20 opacity-70 hover:opacity-100"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] font-bold ${
                                isSelected
                                  ? "bg-cyan-500 text-slate-950"
                                  : "border border-slate-600 text-transparent"
                              }`}
                            >
                              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            </span>
                            <span
                              className={`text-[10px] font-bold font-mono px-1.5 py-0.2 rounded ${
                                isSelected
                                  ? "bg-cyan-900/60 text-cyan-300"
                                  : "bg-slate-800 text-slate-500"
                              }`}
                            >
                              {isSelected ? labels.included : labels.notIncluded}
                            </span>
                          </div>
                          <div className="font-bold text-xs text-white mb-1">
                            {labels[`art_${article.id}`]}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Equipment Preparation & Size Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {labels.size}
                    </label>
                    <input
                      type="text"
                      value={editingEquipmentSize}
                      onChange={(e) => setEditingEquipmentSize(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      {labels.equipNotes}
                    </label>
                    <input
                      type="text"
                      value={editingEquipmentNotes}
                      onChange={(e) => setEditingEquipmentNotes(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>
              </div>

              {/* ========================================== */}
              {/* SECTION 2: DEMOGRAPHICS & CONTACT DOSSIER */}
              {/* ========================================== */}
              <div className="p-4 rounded-2xl bg-slate-900 border border-white/10 space-y-3">
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  {labels.contact}
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.phone}</span>
                    <a
                      href={`tel:${selectedLeadForInspection.phone}`}
                      className="font-mono font-bold text-cyan-400 hover:underline"
                    >
                      {selectedLeadForInspection.phone}
                    </a>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">WhatsApp</span>
                    <span className="font-mono font-semibold text-white">
                      {selectedLeadForInspection.details?.demographics.whatsapp ||
                        selectedLeadForInspection.phone}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.city}</span>
                    <span className="font-semibold text-white">
                      {selectedLeadForInspection.details?.demographics.city || labels.unknown}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.age}</span>
                    <span className="font-semibold text-white">
                      {selectedLeadForInspection.details?.demographics.age
                        ? fillLabel(labels.years, { n: selectedLeadForInspection.details.demographics.age })
                        : labels.unknown}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.channel}</span>
                    <span className="font-semibold text-white">
                      {selectedLeadForInspection.details?.demographics.channel || labels.unknown}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.memberType}</span>
                    <span className="font-semibold text-white">
                      {selectedLeadForInspection.details?.demographics.memberType === "old"
                        ? fillLabel(labels.renewal, {
                            id: selectedLeadForInspection.details.demographics.personalId || labels.oldMember,
                          })
                        : labels.newMember}
                    </span>
                  </div>
                </div>

                {selectedLeadForInspection.email && (
                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5 text-xs flex items-center justify-between">
                    <span className="text-slate-400">{labels.email}</span>
                    <a
                      href={`mailto:${selectedLeadForInspection.email}`}
                      className="font-mono text-cyan-400 hover:underline"
                    >
                      {selectedLeadForInspection.email}
                    </a>
                  </div>
                )}
              </div>

              {/* ========================================== */}
              {/* SECTION 3: TRAINING PROGRAM & TARIFF ESTIMATE */}
              {/* ========================================== */}
              <div className="p-4 rounded-2xl bg-slate-900 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    {labels.program}
                  </h3>
                  <span className="text-xs font-mono font-bold text-cyan-400">
                    {fillLabel(labels.estimate, {
                      price:
                        selectedLeadForInspection.status === "incomplete"
                          ? labels.notChosen
                          : formatDA(
                              selectedLeadForInspection.details?.demographics.priceDA ??
                                calculateSwimPrice(
                                  selectedLeadForInspection.category as SwimCategory,
                                  selectedLeadForInspection.formula,
                                  selectedLeadForInspection.duration as SwimDuration,
                                  selectedLeadForInspection.frequency as SwimFrequency
                                )
                            ),
                    })}
                  </span>
                </div>

                {(selectedLeadForInspection.details?.demographics.selectedGroupNames?.length ?? 0) > 0 && (
                  <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <div className="text-xs font-bold text-emerald-300">
                          {labels.chosenGroups}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {labels.chosenHint}
                        </div>
                      </div>
                      {selectedLeadForInspection.status !== "confirmed" && (
                        <button
                          type="button"
                          disabled={acceptingLeadId === selectedLeadForInspection.id}
                          onClick={() => handleQuickAcceptLead(selectedLeadForInspection)}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors shadow-[0_0_15px_rgba(16,185,129,0.3)] disabled:opacity-50"
                        >
                          {acceptingLeadId === selectedLeadForInspection.id
                            ? labels.working
                            : labels.accept}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedLeadForInspection.details?.demographics.selectedGroupNames?.map(
                        (gName, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-emerald-500/40 text-emerald-200 text-xs font-semibold"
                          >
                            {gName}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.category}</span>
                    <span className="font-bold text-white capitalize">
                      {word("cat", selectedLeadForInspection.category)}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.level}</span>
                    <span className="font-bold text-white capitalize">
                      {LEVELS.has(selectedLeadForInspection.level)
                        ? word("lv", selectedLeadForInspection.level)
                        : getSwimLevelLabel(selectedLeadForInspection.level)}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.formula}</span>
                    <span className="font-bold text-white">
                      {selectedLeadForInspection.formula} ({selectedLeadForInspection.frequency})
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5">
                    <span className="text-[10px] text-slate-400 block mb-0.5">{labels.duration}</span>
                    <span className="font-bold text-white">
                      {word("du", selectedLeadForInspection.duration)}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-800/40 border border-white/5 space-y-1 text-xs">
                  <div className="text-[11px] text-slate-400">{labels.goal}</div>
                  <div className="font-semibold text-slate-200">
                    {selectedLeadForInspection.details?.demographics.goal ||
                      selectedLeadForInspection.level ||
                      labels.unknown}
                  </div>
                  {selectedLeadForInspection.preferredDays && (
                    <div className="text-[11px] text-slate-400 pt-1 border-t border-white/5">
                      {labels.wantedTimes}:{" "}
                      <span className="text-white font-medium">
                        {selectedLeadForInspection.preferredDays}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* ========================================== */}
              {/* SECTION 4: STAFF FOLLOW-UP & INTERNAL REMARKS */}
              {/* ========================================== */}
              <div className="p-4 rounded-2xl bg-slate-900 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    {labels.staffNotes}
                  </h3>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={savingDetails}
                    onClick={handleSaveLeadDetails}
                  >
                    {savingDetails ? labels.working : labels.save}
                  </Button>
                </div>

                <textarea
                  value={editingNotes}
                  onChange={(e) => setEditingNotes(e.target.value)}
                  aria-label={labels.staffNotes}
                  placeholder={labels.notesHint}
                  rows={3}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-white/10 bg-slate-900/80 flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                onClick={closeInspector}
              >
                {labels.close}
              </Button>

              <div className="flex items-center gap-2">
                {selectedLeadForInspection.status !== "rejected" && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      handleUpdateStatus(selectedLeadForInspection.id, "rejected");
                      closeInspector();
                    }}
                  >
                    {labels.reject}
                  </Button>
                )}

                {selectedLeadForInspection.status !== "confirmed" && (
                  <Button
                    variant="primary"
                    onClick={() => {
                      openPromote(selectedLeadForInspection);
                    }}
                  >
                    {labels.confirm}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {promotingLead && (
        <ModalShell
          title={fillLabel(labels.promoteTitle, { name: promotingLead.fullName })}
          closeLabel={labels.close}
          onClose={() => setPromotingLead(null)}
          busy={submittingPromote || Boolean(promoteSuccess)}
          footer={
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={submittingPromote || Boolean(promoteSuccess)}
                onClick={() => setPromotingLead(null)}
              >
                {labels.cancel}
              </Button>
              <Button
                type="submit"
                form="promote-lead"
                className="flex-1"
                loading={submittingPromote}
                disabled={Boolean(promoteSuccess)}
              >
                {labels.promoteYes}
              </Button>
            </div>
          }
        >
          <form id="promote-lead" onSubmit={handlePromoteSubmit} className="space-y-4">
            {promoteSuccess && <Alert tone="success">{promoteSuccess}</Alert>}
            {promoteError && <Alert tone="danger">{promoteError}</Alert>}
            {(existing !== undefined || (asked?.selectedGroupNames?.length ?? 0) > 0) && (
              <Alert tone="warning">
                {existing && (
                  <p>{fillLabel(labels.updatesExisting, { name: existing.fullName, id: existing.swimId })}</p>
                )}
                {existing === null && (
                  <p>{fillLabel(labels.noMatch, { id: askedSwimId || askedMemberId || "" })}</p>
                )}
                {asked?.selectedGroupNames && asked.selectedGroupNames.length > 0 && (
                  <p>{fillLabel(labels.asked, { groups: asked.selectedGroupNames.join(" + ") })}</p>
                )}
              </Alert>
            )}

            <Select
              label={`${labels.group} (${word("cat", promotingLead.category)})`}
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              hint={promoteGroups.length === 0 ? labels.noGroupFound : undefined}
            >
              <option value="">{labels.groupLater}</option>
              {promoteGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {[g.name, g.level, g.coachName, g.schedule].filter(Boolean).join(" · ")}
                </option>
              ))}
            </Select>
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={solidOnly}
                onChange={(e) => {
                  setSolidOnly(e.target.checked);
                  setSelectedGroupId("");
                }}
                className="h-4 w-4 accent-cyan-500"
              />
              {labels.solidOnly}
            </label>

            <Textarea label={labels.coachNote} value={coachMessage} onChange={(e) => setCoachMessage(e.target.value)} />

            <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={issueCard}
                onChange={(e) => setIssueCard(e.target.checked)}
                className="h-4 w-4 accent-cyan-500"
              />
              {labels.issueCard}
            </label>
            {issueCard && (
              <Input label={labels.cardCode} value={customCardCode} onChange={(e) => setCustomCardCode(e.target.value)} />
            )}
          </form>
        </ModalShell>
      )}

      {showAddModal && (
        <ModalShell
          title={labels.addTitle}
          closeLabel={labels.close}
          onClose={() => setShowAddModal(false)}
          busy={submittingAdd}
          maxWidth="max-w-xl"
          footer={
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" disabled={submittingAdd} onClick={() => setShowAddModal(false)}>
                {labels.cancel}
              </Button>
              <Button type="submit" form="add-lead" className="flex-1" loading={submittingAdd}>
                {labels.save}
              </Button>
            </div>
          }
        >
          <form id="add-lead" onSubmit={handleAddLeadSubmit} className="space-y-4">
            {addError && <Alert tone="danger">{addError}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label={labels.fullName} required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} />
              <Input label={labels.phone} type="tel" required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
              <Input label={labels.whatsapp} type="tel" value={newWhatsapp} onChange={(e) => setNewWhatsapp(e.target.value)} />
              <Input label={labels.email} type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
              <Input label={labels.city} value={newCity} onChange={(e) => setNewCity(e.target.value)} />
              <Input label={labels.age} type="number" value={newAge} onChange={(e) => setNewAge(e.target.value)} />
              <Select label={labels.category} value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
                {(["homme", "femme", "enfants", "apnea"] as const).map((value) => (
                  <option key={value} value={value}>
                    {labels[`cat_${value}`]}
                  </option>
                ))}
              </Select>
              <Select label={labels.level} value={newLevel} onChange={(e) => setNewLevel(e.target.value)}>
                {(["beginner", "intermediate", "advanced"] as const).map((value) => (
                  <option key={value} value={value}>
                    {labels[`lv_${value}`]}
                  </option>
                ))}
              </Select>
              <Select label={labels.formula} value={newFormula} onChange={(e) => setNewFormula(e.target.value)}>
                <option value="G10">G10</option>
                <option value="MAX5">MAX5</option>
                <option value="INDIVID">INDIVID</option>
                <option value="Decouverte">Découverte</option>
                <option value="Recommande">Recommandé</option>
                <option value="Economique">Économique</option>
              </Select>
              <Select label={labels.frequency} value={newFrequency} onChange={(e) => setNewFrequency(e.target.value)}>
                {["1x", "2x", "3x"].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
              <Select label={labels.duration} value={newDuration} onChange={(e) => setNewDuration(e.target.value)}>
                {(["1m", "3m", "6m", "9m"] as const).map((value) => (
                  <option key={value} value={value}>
                    {labels[`du_${value}`]}
                  </option>
                ))}
              </Select>
              <Input label={labels.wantedTimes} value={newPreferredDays} onChange={(e) => setNewPreferredDays(e.target.value)} />
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium">{labels.equipment}</legend>
              <div className="flex flex-wrap gap-x-5">
                {EQUIPMENT_ARTICLES.map((article) => (
                  <label key={article.id} className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={newArticles.includes(article.id)}
                      onChange={() => toggleNewArticle(article.id)}
                      className="h-4 w-4 accent-cyan-500"
                    />
                    {labels[`art_${article.id}`]}
                  </label>
                ))}
              </div>
            </fieldset>

            <Textarea label={labels.notes} rows={2} value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
          </form>
        </ModalShell>
      )}
    </div>
  );
}
