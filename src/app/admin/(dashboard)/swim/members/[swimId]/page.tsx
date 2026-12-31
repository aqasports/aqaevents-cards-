"use client";

import { useEffect, useState, use, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Alert, PageHeader, Badge, Button, Input, Card } from "@/components/admin/ui";
import { calculateSwimPrice, resolveMultiGroupFormula } from "@/lib/swim-pricing";
import {
  isMemberPoolPaid,
  parseDebtFromNotes,
  getMemberPaymentSituation,
  visibleGroups,
} from "@/lib/swim-groups";
import { SwimFlipCard } from "@/components/swim/SwimFlipCard";
import { useLocale, useTranslations } from "@/lib/i18n";
import QRCode from "qrcode";
import { SwimPvcPrintDialog } from "@/components/swim/SwimPvcPrintDialog";
import { SmartSwimPaymentModal } from "@/components/admin/swim/payments/SmartSwimPaymentModal";
import { MemberAppAccessDialog } from "@/components/admin/swim/members-app/MemberAppAccessDialog";
import {
  getEffectiveSubscriptionStart,
  getEffectiveSubscriptionEnd,
  computeSubscriptionEnd,
  subscriptionDaysLeft,
  getSubscriptionStatus,
  durationToDays,
  isStarterFormula,
  getStarterNominalDays,
  getMemberNextMonthInfo,
  getStarterBillingCycles,
  parseSidePocketBalance,
  parseLinkedEventCard,
  type SwimmerNextMonthInfo,
} from "@/lib/swim-subscription";
import {
  parsePaymentTags,
  type PaymentCycleMode,
} from "@/lib/swim-payment-reconcile";
import { usedSidePocket } from "@/lib/swim-billing";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SwimPaymentItem {
  id: string;
  amount: number;
  method: string;
  notes: string | null;
  paidAt: string;
}

interface SwimGroupRef {
  id: string;
  name: string;
  category: string;
  level: string;
  coachName: string | null;
  schedule: string;
  capacity: number;
  active: boolean;
  isSolid?: boolean;
  _count?: { swimmers: number };
}

interface SwimMemberDetail {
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
  coachMessage: string | null;
  paymentStatus: "unpaid" | "paid" | "partial";
  groupStatus: "proposed" | "accepted" | "rejected";
  rejectionReason: string | null;
  notes: string | null;
  createdAt: string;
  group: SwimGroupRef | null;
  groupId: string | null;
  effectiveGroup: SwimGroupRef | null;
  effectivelyUnassigned: boolean;
  groups?: SwimGroupRef[];
  effectiveGroups?: SwimGroupRef[];
  groupIds?: string[];
  card: {
    id: string;
    cardCode: string;
    publicToken: string;
    status: string;
  } | null;
  payments: SwimPaymentItem[];
  subscriptionStart?: string | null;
  subscriptionEnd?: string | null;
  subscriptionDaysLeft?: number | null;
  subscriptionStatus?: "active" | "expiring_soon" | "expired" | null;
  isStarter?: boolean;
  nextMonthInfo?: SwimmerNextMonthInfo;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getLevelLabel(level: string): string {
  const map: Record<string, string> = {
    new_aqa: "New AQA Member",
    old_aqa: "Old AQA Member",
    beginner: "New AQA Member",
    intermediate: "Old AQA Member",
    advanced: "Old AQA Member",
  };
  return map[level] ?? level;
}

function getWhatsAppUrl(phone: string, name: string): string | null {
  if (!phone) return null;
  const clean = phone.replace(/[^0-9]/g, "");
  const formatted = clean.startsWith("0") ? `213${clean.slice(1)}` : clean;
  const text = encodeURIComponent(`Salam ${name},`);
  return `https://wa.me/${formatted}?text=${text}`;
}

function categoryLabel(cat: string): string {
  const map: Record<string, string> = {
    homme: "Homme",
    femme: "Femme",
    enfants: "Enfants",
    apnea: "Apnee",
  };
  return map[cat] ?? cat;
}

function paymentMethodLabel(method: string): string {
  const map: Record<string, string> = {
    cash: "Cash",
    baridi_mob: "Baridi Mob",
    virement: "Virement",
    cheque: "Cheque",
  };
  return map[method] ?? method;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminSwimmerProfilePage({
  params,
}: {
  params: Promise<{ swimId: string }>;
}) {
  const { swimId } = use(params);
  const router = useRouter();
  const { t, locale } = useLocale();
  const { t: tPortal } = useTranslations("swimPublic");

  const [member, setMember] = useState<SwimMemberDetail | null>(null);
  const [groups, setGroups] = useState<SwimGroupRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Subscription dates state
  const [editSubStart, setEditSubStart] = useState("");
  const [editSubEnd, setEditSubEnd] = useState("");
  const [isSubEndManual, setIsSubEndManual] = useState(false);
  const [showEditSubDates, setShowEditSubDates] = useState(false);
  const [savingSubDates, setSavingSubDates] = useState(false);

  // PVC Card Print Modal state
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [cardQrDataUrl, setCardQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!member) {
      setCardQrDataUrl(null);
      return;
    }
    const token = member.card?.publicToken;
    const publicUrl = token
      ? `${typeof window !== "undefined" ? window.location.origin : "https://aqasports.com"}/swim/card/${token}`
      : `${typeof window !== "undefined" ? window.location.origin : "https://aqasports.com"}/swim/profile/${member.swimId}`;

    QRCode.toDataURL(publicUrl, {
      width: 320,
      margin: 1,
      color: { dark: "#030712", light: "#ffffff" },
    })
      .then(setCardQrDataUrl)
      .catch(() => setCardQrDataUrl(null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.card?.publicToken, member?.swimId]);

  // Edit profile state
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhotoUrl, setEditPhotoUrl] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editLevel, setEditLevel] = useState("");
  const [editDateOfStart, setEditDateOfStart] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Coach message state
  const [editingCoachMsg, setEditingCoachMsg] = useState(false);
  const [coachMsgText, setCoachMsgText] = useState("");
  const [savingCoachMsg, setSavingCoachMsg] = useState(false);

  // Price state
  const [showSetPrice, setShowSetPrice] = useState(false);
  const [newPriceInput, setNewPriceInput] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);

  // Payment state
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [isPaymentForNextMonth, setIsPaymentForNextMonth] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [showSmartPaymentModal, setShowSmartPaymentModal] = useState(false);

  // Edit & Erase existing payment state
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editPayAmount, setEditPayAmount] = useState("");
  const [editPayMethod, setEditPayMethod] = useState("cash");
  const [editPayDate, setEditPayDate] = useState("");
  const [editPayNotes, setEditPayNotes] = useState("");
  const [editPayCycleMode, setEditPayCycleMode] = useState<PaymentCycleMode>("keep");
  const [editPayCycleMonth, setEditPayCycleMonth] = useState("");
  const [savingPaymentEdit, setSavingPaymentEdit] = useState(false);
  const [paymentEditError, setPaymentEditError] = useState<string | null>(null);

  const [paymentToErase, setPaymentToErase] = useState<SwimPaymentItem | null>(null);
  const [revertUpgradeOnErase, setRevertUpgradeOnErase] = useState(true);
  const [erasingPayment, setErasingPayment] = useState(false);
  const [erasePaymentError, setErasePaymentError] = useState<string | null>(null);
  const [paymentActionNotice, setPaymentActionNotice] = useState<string | null>(null);

  // Dedicated Next Month Payment state (Starter formula 1m)
  const [showAddNextMonthPayment, setShowAddNextMonthPayment] = useState(false);
  const [nextMonthAmount, setNextMonthAmount] = useState("");
  const [nextMonthMethod, setNextMonthMethod] = useState("cash");
  const [nextMonthNotes, setNextMonthNotes] = useState("");
  const [nextMonthExtendSub, setNextMonthExtendSub] = useState(true);
  const [submittingNextMonth, setSubmittingNextMonth] = useState(false);
  const [nextMonthSuccessMsg, setNextMonthSuccessMsg] = useState<string | null>(null);

  // Add Debt state (ancien unsettled payment)
  const [showAddDebt, setShowAddDebt] = useState(false);
  const [debtAmountInput, setDebtAmountInput] = useState("");
  const [debtReasonInput, setDebtReasonInput] = useState("");
  const [savingDebt, setSavingDebt] = useState(false);

  // Tariff Configuration State (direct ledger calculation without reassigning)
  const [showTariffConfig, setShowTariffConfig] = useState(false);
  const [tariffDuration, setTariffDuration] = useState("3m");
  const [tariffFrequency, setTariffFrequency] = useState<number>(1);

  // Group assignment state
  const [showChangeGroup, setShowChangeGroup] = useState(false);
  const [groupSolidFilter, setGroupSolidFilter] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [assignDuration, setAssignDuration] = useState("3m");
  const [assignFrequency, setAssignFrequency] = useState<number>(1);
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [confirmingGroup, setConfirmingGroup] = useState(false);

  // Delete profile state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // AQA Swim members app access dialog
  const [showAppAccess, setShowAppAccess] = useState(false);

  // Members app group request opened with ?groupRequest=<id>: pre-fills the Change group panel and
  // is marked approved after the normal save succeeds (the save itself is unchanged).
  const [appRequest, setAppRequest] = useState<{
    id: string;
    kind: string;
    toGroupName: string;
    note: string | null;
    proposedGroupIds: string[];
  } | null>(null);
  const [appRequestNotice, setAppRequestNotice] = useState<string | null>(null);
  const appRequestLoadedRef = useRef(false);

  async function handleDeleteProfile() {
    if (!member) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete swimmer profile");
      }
      router.push("/admin/swim");
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete swimmer profile");
      setDeleting(false);
    }
  }

  const loadMember = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/members/${encodeURIComponent(swimId)}`);
      if (!res.ok) {
        setError("Swimmer profile not found.");
        return;
      }
      const data = await res.json();
      let effectivePrice = data.priceDA;

      const initialGroupIds: string[] = (data.groupIds && data.groupIds.length > 0)
        ? data.groupIds
        : (data.groupId ? [data.groupId] : []);
      const allMemberGroups: SwimGroupRef[] = (data.groups && data.groups.length > 0)
        ? data.groups
        : (data.group ? [data.group] : []);

      // Rule: Non-assigned clients are NOT automatically linked to payment situation
      // unless we set add debt (ancien unsettled payment).
      const parsedDebt = parseDebtFromNotes(data.notes);
      if (allMemberGroups.length === 0 && !parsedDebt.hasDebt) {
        effectivePrice = 0;
        data.priceDA = 0;
      } else if (effectivePrice === 0 && allMemberGroups.length > 0) {
        const groupLevels = allMemberGroups.map((g) => g.level);
        const dur = data.duration || "3m";
        const computed = calculateSwimPrice({
          category: data.category,
          groupTypes: groupLevels,
          duration: dur,
        });
        if (computed > 0) {
          effectivePrice = computed;
          data.priceDA = computed;
          // Silently persist auto-computed tariff
          fetch(`/api/admin/swim/members/${data.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ priceDA: computed }),
          }).catch(() => {});
        }
      }

      setMember(data);
      setSelectedGroupIds(initialGroupIds);

      const freqMatch = (data.formula || "").match(/^([123])x/i);
      const detectedFreq = initialGroupIds.length > 0
        ? Math.min(3, Math.max(1, initialGroupIds.length))
        : (freqMatch ? parseInt(freqMatch[1], 10) : 1);

      setAssignFrequency(detectedFreq);
      setTariffFrequency(detectedFreq);
      setAssignDuration(data.duration || "3m");
      setTariffDuration(data.duration || "3m");

      // Pre-fill edit fields
      setEditFullName(data.fullName);
      setEditPhone(data.phone || "");
      setEditEmail(data.email || "");
      setEditPhotoUrl(data.photoUrl || "");
      setEditCategory(data.category);
      setEditLevel(data.level);
      setEditDateOfStart(data.dateOfStart.split("T")[0]);
      // Pre-fill subscription dates
      const startStr = data.subscriptionStart
        ? data.subscriptionStart.split("T")[0]
        : getEffectiveSubscriptionStart(data.dateOfStart).toISOString().split("T")[0];
      const endStr = getEffectiveSubscriptionEnd(data).toISOString().split("T")[0];
      setEditSubStart(startStr);
      setEditSubEnd(endStr);
      setIsSubEndManual(false);

      setEditNotes(data.notes || "");
      setCoachMsgText(data.coachMessage || "");
      setNewPriceInput(String(effectivePrice));
    } catch {
      setError("Failed to load profile.");
    } finally {
      setLoading(false);
    }
  }, [swimId]);

  useEffect(() => {
    loadMember();
  }, [loadMember]);

  // Once the swimmer is loaded, open a members app request passed in the URL (from App requests).
  const loadedMemberId = member?.id;
  useEffect(() => {
    if (!loadedMemberId || appRequestLoadedRef.current || typeof window === "undefined") return;
    const requestId = new URLSearchParams(window.location.search).get("groupRequest");
    if (!requestId) return;
    appRequestLoadedRef.current = true;
    (async () => {
      try {
        const res = await fetch(`/api/admin/swim/group-requests/${encodeURIComponent(requestId)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (data.memberId !== loadedMemberId || data.status !== "pending") {
          setAppRequestNotice("This members app request is no longer pending.");
          return;
        }
        setAppRequest({
          id: data.id,
          kind: data.kind,
          toGroupName: data.toGroupName,
          note: data.note,
          proposedGroupIds: data.proposedGroupIds,
        });
        setSelectedGroupIds(data.proposedGroupIds);
        setAssignFrequency(Math.min(3, Math.max(1, data.proposedGroupIds.length)));
        setShowChangeGroup(true);
      } catch (err) {
        setAppRequestNotice(err instanceof Error ? err.message : "Failed to load the members app request.");
      }
    })();
  }, [loadedMemberId]);

  useEffect(() => {
    async function loadGroups() {
      const res = await fetch("/api/admin/swim/groups?active=true");
      if (res.ok) setGroups(await res.json());
    }
    loadGroups();
  }, []);

  // ─── Mutations ─────────────────────────────────────────────────────────────

  function handleSubStartChange(newStart: string) {
    setEditSubStart(newStart);
    if (!isSubEndManual && newStart) {
      try {
        const effStart = getEffectiveSubscriptionStart(new Date(newStart));
        const autoEnd = computeSubscriptionEnd(
          effStart,
          member?.duration || "3m",
          undefined,
          member?.formula
        );
        setEditSubEnd(autoEnd.toISOString().split("T")[0]);
      } catch {
        // ignore invalid date
      }
    }
  }

  function handleSubEndChange(newEnd: string) {
    setEditSubEnd(newEnd);
    setIsSubEndManual(true);
  }

  function handleRecalculateAutoEnd() {
    if (!editSubStart) return;
    try {
      const effStart = getEffectiveSubscriptionStart(new Date(editSubStart));
      const autoEnd = computeSubscriptionEnd(
        effStart,
        member?.duration || "3m",
        undefined,
        member?.formula
      );
      setEditSubEnd(autoEnd.toISOString().split("T")[0]);
      setIsSubEndManual(false);
    } catch {
      // ignore
    }
  }

  async function handleSaveSubDates() {
    if (!member) return;
    setSavingSubDates(true);
    try {
      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptionStart: editSubStart,
          subscriptionEnd: editSubEnd,
        }),
      });
      if (res.ok) {
        setShowEditSubDates(false);
        await loadMember();
      }
    } finally {
      setSavingSubDates(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!member) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editFullName,
          phone: editPhone,
          email: editEmail,
          photoUrl: editPhotoUrl,
          category: editCategory,
          level: editLevel,
          dateOfStart: editDateOfStart,
          subscriptionStart: editSubStart,
          subscriptionEnd: editSubEnd,
          notes: editNotes,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setEditError(d.error || "Failed to save changes.");
        return;
      }
      setShowEditPanel(false);
      await loadMember();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSaveCoachMsg() {
    if (!member) return;
    setSavingCoachMsg(true);
    try {
      await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coachMessage: coachMsgText }),
      });
      setEditingCoachMsg(false);
      await loadMember();
    } finally {
      setSavingCoachMsg(false);
    }
  }

  async function handleSavePrice() {
    if (!member) return;
    setSavingPrice(true);
    try {
      await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceDA: parseInt(newPriceInput, 10) }),
      });
      setShowSetPrice(false);
      await loadMember();
    } finally {
      setSavingPrice(false);
    }
  }

  async function handleApplyTariff() {
    if (!member) return;
    setSavingPrice(true);
    try {
      const assignedGroups = (member.effectiveGroups && member.effectiveGroups.length > 0)
        ? member.effectiveGroups
        : (member.groups && member.groups.length > 0)
        ? member.groups
        : member.effectiveGroup
        ? [member.effectiveGroup]
        : member.group
        ? [member.group]
        : [];
      const assignedLevels = assignedGroups.map((g) => g.level);

      let formulaStr = "";
      let calculatedPrice = 0;

      if (tariffFrequency === assignedLevels.length && assignedLevels.length > 1) {
        const resolved = resolveMultiGroupFormula(assignedLevels);
        formulaStr = resolved.formula;
        calculatedPrice = calculateSwimPrice({
          category: member.category,
          groupTypes: assignedLevels,
          duration: tariffDuration,
        });
      } else {
        const primaryLevel = assignedLevels[0] || "G10";
        formulaStr = tariffFrequency > 1 ? `${tariffFrequency}x ${primaryLevel}` : primaryLevel;
        calculatedPrice = calculateSwimPrice({
          category: member.category,
          groupType: primaryLevel,
          duration: tariffDuration,
          frequency: tariffFrequency,
        });
      }

      await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formula: formulaStr,
          duration: tariffDuration,
          priceDA: calculatedPrice,
        }),
      });
      setShowTariffConfig(false);
      await loadMember();
    } finally {
      setSavingPrice(false);
    }
  }

  async function handleConfirmGroup(status: "accepted" | "proposed" = "accepted") {
    if (!member) return;
    setConfirmingGroup(true);
    try {
      await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupStatus: status }),
      });
      await loadMember();
    } finally {
      setConfirmingGroup(false);
    }
  }

  async function handleAddPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!member || !paymentAmount) return;
    setSubmittingPayment(true);
    try {
      const derivedNextMonth = getMemberNextMonthInfo(member, locale);
      const res = await fetch("/api/admin/swim/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: member.id,
          amount: parseInt(paymentAmount, 10),
          method: paymentMethod,
          notes: paymentNotes || null,
          isNextMonth: isPaymentForNextMonth,
          targetMonth: isPaymentForNextMonth ? derivedNextMonth.targetMonthKey : undefined,
          extendSubscription: isPaymentForNextMonth,
        }),
      });
      if (res.ok) {
        setShowAddPayment(false);
        setPaymentAmount("");
        setPaymentNotes("");
        if (isPaymentForNextMonth) {
          setIsPaymentForNextMonth(false);
          setNextMonthSuccessMsg(
            t("nextMonthSuccess")
              .replace("{month}", derivedNextMonth.targetMonthLabel)
              .replace("{end}", derivedNextMonth.targetMonthEndDisplay)
          );
          setTimeout(() => setNextMonthSuccessMsg(null), 5000);
        }
        await loadMember();
      }
    } finally {
      setSubmittingPayment(false);
    }
  }

  function startEditPayment(p: SwimPaymentItem) {
    const tags = parsePaymentTags(p.notes);
    setEditingPaymentId(p.id);
    // A side pocket line holds no cash: the field edits the pocket amount.
    setEditPayAmount(String(p.amount || usedSidePocket(p.notes)));
    setEditPayMethod(p.method || "cash");
    const parsedDate = new Date(p.paidAt);
    setEditPayDate(
      !isNaN(parsedDate.getTime())
        ? parsedDate.toISOString().split("T")[0]
        : new Date().toISOString().split("T")[0]
    );
    setEditPayNotes(tags.cleanNotes);
    if (tags.monthTag?.type === "NEXT_MONTH") {
      setEditPayCycleMode("next_month");
      setEditPayCycleMonth(tags.monthTag.monthKey);
    } else if (tags.monthTag?.type === "MONTH") {
      setEditPayCycleMode("month");
      setEditPayCycleMonth(tags.monthTag.monthKey);
    } else {
      setEditPayCycleMode("none");
      setEditPayCycleMonth("");
    }
    setPaymentEditError(null);
  }

  function cancelEditPayment() {
    setEditingPaymentId(null);
    setPaymentEditError(null);
  }

  async function handleSavePaymentEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!member || !editingPaymentId) return;
    const numericAmount = parseInt(editPayAmount, 10);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      setPaymentEditError(t("paymentActionError"));
      return;
    }

    setSavingPaymentEdit(true);
    setPaymentEditError(null);
    try {
      const effectiveCycleMode: PaymentCycleMode =
        editPayCycleMode !== "none" && !editPayCycleMonth ? "none" : editPayCycleMode;
      const res = await fetch(`/api/admin/swim/payments/${editingPaymentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: numericAmount,
          method: editPayMethod,
          paidAt: editPayDate || undefined,
          notes: editPayNotes.trim() || null,
          cycleMode: effectiveCycleMode,
          cycleMonth:
            effectiveCycleMode === "month" || effectiveCycleMode === "next_month"
              ? editPayCycleMonth
              : null,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setPaymentEditError(d.error || t("paymentActionError"));
        return;
      }
      setEditingPaymentId(null);
      setPaymentActionNotice(t("paymentUpdatedSuccess"));
      setTimeout(() => setPaymentActionNotice(null), 5000);
      await loadMember();
    } catch {
      setPaymentEditError(t("paymentActionError"));
    } finally {
      setSavingPaymentEdit(false);
    }
  }

  function promptErasePayment(p: SwimPaymentItem) {
    setPaymentToErase(p);
    setRevertUpgradeOnErase(true);
    setErasePaymentError(null);
  }

  async function handleConfirmErasePayment() {
    if (!member || !paymentToErase) return;
    setErasingPayment(true);
    setErasePaymentError(null);
    try {
      const res = await fetch(`/api/admin/swim/payments/${paymentToErase.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revertUpgrade: revertUpgradeOnErase }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErasePaymentError(d.error || t("paymentActionError"));
        return;
      }
      if (editingPaymentId === paymentToErase.id) {
        setEditingPaymentId(null);
      }
      setPaymentToErase(null);
      setPaymentActionNotice(t("paymentErasedSuccess"));
      setTimeout(() => setPaymentActionNotice(null), 5000);
      await loadMember();
    } catch {
      setErasePaymentError(t("paymentActionError"));
    } finally {
      setErasingPayment(false);
    }
  }

  async function handleAddNextMonthPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!member || !nextMonthAmount) return;
    setSubmittingNextMonth(true);
    setNextMonthSuccessMsg(null);
    try {
      const derivedNextMonth = getMemberNextMonthInfo(member, locale);
      const res = await fetch("/api/admin/swim/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: member.id,
          amount: parseInt(nextMonthAmount, 10),
          method: nextMonthMethod,
          notes: nextMonthNotes || null,
          targetMonth: derivedNextMonth.targetMonthKey,
          isNextMonth: true,
          extendSubscription: nextMonthExtendSub,
        }),
      });
      if (res.ok) {
        setShowAddNextMonthPayment(false);
        setNextMonthNotes("");
        setNextMonthSuccessMsg(
          t("nextMonthSuccess")
            .replace("{month}", derivedNextMonth.targetMonthLabel)
            .replace("{end}", derivedNextMonth.targetMonthEndDisplay)
        );
        setTimeout(() => setNextMonthSuccessMsg(null), 5000);
        await loadMember();
      }
    } finally {
      setSubmittingNextMonth(false);
    }
  }

  async function handleChangeGroup() {
    if (!member || selectedGroupIds.length === 0) return;
    setSavingGroup(true);
    setGroupError(null);
    setError(null);
    try {
      const selectedGroupObjs = selectedGroupIds
        .map((id) => groups.find((g) => g.id === id))
        .filter(Boolean) as SwimGroupRef[];

      const selectedLevels = selectedGroupObjs.map((g) => g.level);
      const resolved = resolveMultiGroupFormula(selectedLevels);
      const calculatedPrice = calculateSwimPrice({
        category: member.category,
        groupTypes: selectedLevels,
        duration: assignDuration,
        frequency: selectedGroupIds.length,
      });

      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupIds: selectedGroupIds,
          groupStatus: "proposed",
          formula: resolved.formula,
          duration: assignDuration,
          priceDA: calculatedPrice,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setGroupError(d.error || "Failed to change group.");
        return;
      }
      setShowChangeGroup(false);
      await loadMember();

      // Members app request applied by this save: mark it approved (the server re-checks the groups).
      if (appRequest) {
        const decideRes = await fetch(
          `/api/admin/swim/group-requests/${encodeURIComponent(appRequest.id)}/decide`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ decision: "approved" }),
          }
        );
        const decided = await decideRes.json().catch(() => ({}));
        setAppRequestNotice(
          decideRes.ok
            ? "Members app request approved. The swimmer is notified."
            : decided.error || "Groups saved, but the request could not be marked approved."
        );
        if (decideRes.ok) setAppRequest(null);
      }
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleAddDebt(e: React.FormEvent) {
    e.preventDefault();
    if (!member || !debtAmountInput) return;
    setSavingDebt(true);
    try {
      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          debtAmount: parseInt(debtAmountInput, 10),
          debtReason: debtReasonInput.trim(),
        }),
      });
      if (res.ok) {
        setShowAddDebt(false);
        setDebtAmountInput("");
        setDebtReasonInput("");
        await loadMember();
      }
    } finally {
      setSavingDebt(false);
    }
  }

  async function handleRemoveGroup() {
    if (!member) return;
    setSavingGroup(true);
    setGroupError(null);
    try {
      const parsedDebt = parseDebtFromNotes(member.notes);
      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupIds: [],
          formula: "Pending Group",
          // Reset subscription tariff to 0 unless explicit debt tag is present
          ...(parsedDebt.hasDebt ? {} : { priceDA: 0 }),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setGroupError(d.error || "Failed to remove group.");
      }
      await loadMember();
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleRemoveSlot(slotGroupId: string) {
    if (!member) return;
    const currentIds = member.groupIds || (member.groupId ? [member.groupId] : []);
    const remainingIds = currentIds.filter((id) => id !== slotGroupId);
    setSavingGroup(true);
    setGroupError(null);
    try {
      const remainingGroupObjs = remainingIds
        .map((id) => groups.find((g) => g.id === id))
        .filter(Boolean) as SwimGroupRef[];
      const remainingLevels = remainingGroupObjs.map((g) => g.level);
      const resolved = resolveMultiGroupFormula(remainingLevels);
      const newPrice = remainingLevels.length > 0
        ? calculateSwimPrice({
            category: member.category,
            groupTypes: remainingLevels,
            duration: member.duration || "3m",
          })
        : 0;

      const res = await fetch(`/api/admin/swim/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupIds: remainingIds,
          formula: remainingLevels.length > 0 ? resolved.formula : "Pending Group",
          priceDA: newPrice,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setGroupError(d.error || "Failed to remove group.");
      }
      await loadMember();
    } finally {
      setSavingGroup(false);
    }
  }

  function toggleGroupSelection(groupId: string) {
    setSelectedGroupIds((prev) => {
      if (prev.includes(groupId)) {
        return prev.filter((id) => id !== groupId);
      }
      if (prev.length >= assignFrequency) {
        if (assignFrequency === 1) {
          return [groupId];
        }
        return [...prev.slice(0, assignFrequency - 1), groupId];
      }
      return [...prev, groupId];
    });
  }

  // ─── Derived values ─────────────────────────────────────────────────────────

  const paymentSituation = getMemberPaymentSituation(member);
  const totalPaid = paymentSituation.totalPaid;
  const priceDA = paymentSituation.effectivePriceDA;
  const debt = paymentSituation.debt;
  const effectivePaymentStatus = paymentSituation.isAssigned
    ? paymentSituation.effectivePaymentStatus
    : (member?.paymentStatus || "unpaid");
  const isFullyPaid =
    priceDA > 0 && !paymentSituation.hasDebt && effectivePaymentStatus === "paid";
  const hasDebt = paymentSituation.hasDebt;
  const isAssigned = paymentSituation.isAssigned;
  const isDebtOnly = paymentSituation.isDebtOnly;
  const debtDetails = paymentSituation.debtDetails;
  const isStarter = isStarterFormula(member?.duration, member?.formula);
  const starterBillingSituation =
    member && isStarter ? getStarterBillingCycles(member, new Date(), locale) : null;
  const activeCycleTargetDA =
    debt > priceDA
      ? starterBillingSituation
        ? Math.max(
            priceDA,
            starterBillingSituation.totalExpectedDA + (debtDetails.hasDebt ? debtDetails.amount : 0),
            debt
          )
        : Math.max(priceDA, totalPaid + debt, debt)
      : priceDA;
  const activeCyclePaidDA =
    activeCycleTargetDA > 0
      ? Math.min(activeCycleTargetDA, Math.max(0, activeCycleTargetDA - debt))
      : 0;
  const paymentProgressPct =
    activeCycleTargetDA > 0
      ? Math.min(100, Math.max(0, Math.round((activeCyclePaidDA / activeCycleTargetDA) * 100)))
      : 0;

  const filteredGroups = groups.filter((g) => {
    if (member && g.category !== member.category) return false;
    if (groupSolidFilter && !g.isSolid) return false;
    return true;
  });

  const portalUrl = `https://aqasports.com/swim/profile/${swimId}`;

  // ─── Loading / Error ────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-sm text-[var(--muted)] animate-pulse">Loading swimmer profile...</div>
      </div>
    );
  }

  if (error || !member) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-4">
          <p className="text-[var(--muted)] text-sm">{error ?? "Swimmer not found."}</p>
          <Button variant="secondary" onClick={() => router.push("/admin/swim")}>
            Back to Swim Manager
          </Button>
        </div>
      </div>
    );
  }

  const waUrl = getWhatsAppUrl(member.phone, member.fullName);
  const assignedGroupsList: SwimGroupRef[] = (member.effectiveGroups && member.effectiveGroups.length > 0)
    ? member.effectiveGroups
    : (member.groups && member.groups.length > 0)
    ? member.groups
    : member.effectiveGroup
    ? [member.effectiveGroup]
    : member.group
    ? [member.group]
    : [];
  const hasAssignedGroups = assignedGroupsList.length > 0;
  const archivedGroupWarning = member.effectivelyUnassigned && Boolean(member.group || (member.groups && member.groups.length > 0));

  const subStartVal = member.subscriptionStart || getEffectiveSubscriptionStart(member.dateOfStart).toISOString();
  const subEndVal = getEffectiveSubscriptionEnd(member).toISOString();
  const daysLeft = member.subscriptionDaysLeft !== undefined && member.subscriptionDaysLeft !== null
    ? member.subscriptionDaysLeft
    : subscriptionDaysLeft(subEndVal);
  const subStatus = member.subscriptionStatus || getSubscriptionStatus(subEndVal);
  const nextMonthInfo = getMemberNextMonthInfo(member, locale);
  const nominalDays = isStarter && subStartVal && subEndVal
    ? getStarterNominalDays(subStartVal, subEndVal)
    : durationToDays(member.duration);

  const sidePocketCredit = parseSidePocketBalance(member.notes);
  const linkedEventCardInfo = parseLinkedEventCard(member.notes);

  const formattedSubStart = subStartVal
    ? new Date(subStartVal).toLocaleDateString(
        locale === "ar" ? "ar-DZ" : "fr-DZ",
        { year: "numeric", month: "short", day: "numeric" }
      )
    : "-";
  const formattedSubEnd = subEndVal
    ? new Date(subEndVal).toLocaleDateString(
        locale === "ar" ? "ar-DZ" : "fr-DZ",
        { year: "numeric", month: "short", day: "numeric" }
      )
    : "-";

  return (
    <div className="space-y-6 pb-12">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
        <Link href="/admin/swim" className="hover:text-white transition-colors">
          AQA Swim
        </Link>
        <span>/</span>
        <Link href="/admin/swim" className="hover:text-white transition-colors">
          Confirmed Swimmers
        </Link>
        <span>/</span>
        <span className="text-white font-semibold">{member.fullName}</span>
      </div>

      {/* Header */}
      <PageHeader
        title={member.fullName}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <Badge tone="info">{member.swimId}</Badge>
            <Badge tone="info">{categoryLabel(member.category)}</Badge>
            <Badge tone={effectivePaymentStatus === "paid" ? "success" : effectivePaymentStatus === "partial" ? "warning" : "danger"}>
              {effectivePaymentStatus === "paid" ? "Paid" : effectivePaymentStatus === "partial" ? "Partial" : "Unpaid"}
            </Badge>
            {isMemberPoolPaid(member.notes) && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-cyan-950/90 text-cyan-300 border border-cyan-400/50 shadow-[0_0_10px_rgba(0,242,255,0.2)]">
                poolpaid
              </span>
            )}
            <span className="text-xs text-[var(--muted)]">{getLevelLabel(member.level)}</span>
          </div>
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  router.back();
                } else {
                  router.push("/admin/swim");
                }
              }}
            >
              Back
            </Button>
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 font-semibold text-xs transition-colors"
              >
                WhatsApp
              </a>
            )}
            <Button variant="secondary" size="sm" onClick={() => setShowAppAccess(true)}>
              App access
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(portalUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "Copied!" : "Copy Portal URL"}
            </Button>
            <Link
              href={portalUrl}
              target="_blank"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-white/10 transition-colors"
            >
              Open Public Profile
            </Link>
            <button
              type="button"
              onClick={() => {
                setShowDeleteModal(true);
                setDeleteError(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900 text-rose-300 font-semibold text-xs border border-rose-500/40 transition-colors"
            >
              Delete Profile
            </button>
          </div>
        }
      />

      {/* Stats Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[10px] text-[var(--muted)] uppercase font-semibold mb-1">Category</div>
          <div className="text-sm font-bold text-white capitalize">{categoryLabel(member.category)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[10px] text-[var(--muted)] uppercase font-semibold mb-1">Level</div>
          <div className="text-sm font-bold text-white">{getLevelLabel(member.level)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[10px] text-[var(--muted)] uppercase font-semibold mb-1">Formula & Period</div>
          <div className="text-sm font-bold text-cyan-300 truncate">
            {!isAssigned ? (
              <span className="text-slate-400 italic font-normal">{t("unassignedNoFormula")}</span>
            ) : (
              `${member.formula || "—"} (${member.duration || "—"})`
            )}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[10px] text-[var(--muted)] uppercase font-semibold mb-1">Ledger Balance</div>
          <div className={`text-sm font-bold ${hasDebt ? "text-rose-400" : isFullyPaid ? "text-emerald-400" : "text-slate-300"}`}>
            {!isAssigned && !hasDebt
              ? "0 DA (Unassigned)"
              : hasDebt
              ? `Debt: ${debt.toLocaleString("fr-DZ")} DA`
              : isFullyPaid
              ? "Paid in Full"
              : `${priceDA.toLocaleString("fr-DZ")} DA`}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left column */}
        <div className="space-y-5">
          {/* Group Assignment Panel */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Assigned Groups ({assignedGroupsList.length})
                  </span>
                  {assignedGroupsList.length > 0 && (
                    <div className="text-[11px] text-cyan-300 font-medium mt-0.5">
                      {member.formula || `${assignedGroupsList.length}x / week`}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {hasAssignedGroups && member.groupStatus !== "accepted" && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleConfirmGroup("accepted")}
                      disabled={confirmingGroup}
                    >
                      {confirmingGroup ? "Confirming..." : "Confirm Groups"}
                    </Button>
                  )}
                  {hasAssignedGroups && (
                    <Button size="sm" variant="danger" onClick={handleRemoveGroup} disabled={savingGroup}>
                      Remove All
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setShowChangeGroup(!showChangeGroup)}>
                    {showChangeGroup ? "Cancel" : hasAssignedGroups ? "Change / Assign Groups" : "Assign Group"}
                  </Button>
                </div>
              </div>

              {archivedGroupWarning && (
                <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-300">
                  Warning: One or more assigned groups have been archived. This swimmer is currently considered unassigned.
                </div>
              )}

              {hasAssignedGroups ? (
                <div className="space-y-2.5">
                  {assignedGroupsList.map((grp, idx) => {
                    const isArchived = !grp.active;
                    return (
                      <div
                        key={grp.id}
                        className={`p-3 rounded-xl border space-y-1.5 text-xs ${
                          isArchived ? "bg-amber-950/30 border-amber-500/30" : "bg-slate-800/60 border-white/5"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
                              Slot {idx + 1} ({assignedGroupsList.length}x / week)
                            </span>
                            <Link
                              href={`/admin/swim/groups?groupId=${grp.id}`}
                              className="font-bold text-white hover:text-cyan-300 transition-colors hover:underline"
                              title="Voir le groupe dans le gestionnaire de groupes"
                            >
                              {grp.name}
                            </Link>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-cyan-300 font-semibold px-1.5 py-0.5 rounded bg-slate-900 border border-white/10">
                              {grp.level}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveSlot(grp.id)}
                              disabled={savingGroup}
                              className="text-[11px] text-rose-400 hover:text-rose-300 underline font-medium transition-colors"
                            >
                              Remove Slot
                            </button>
                          </div>
                        </div>
                        {grp.coachName && (
                          <div className="flex justify-between">
                            <span className="text-[var(--muted)]">Coach:</span>
                            <span className="font-semibold text-cyan-300">{grp.coachName}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-[var(--muted)]">Schedule:</span>
                          <span className="text-slate-200">{grp.schedule}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--muted)]">Capacity:</span>
                          <span className="text-slate-300">
                            {grp._count?.swimmers ?? "-"}/{grp.capacity} enrolled
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Group Status & Controls */}
                  <div className="pt-2 flex items-center justify-between border-t border-white/5">
                    <div className="flex items-center gap-2">
                      <Badge tone="info">{member.formula || "Standard"}</Badge>
                      {member.groupStatus === "accepted" && (
                        <Badge tone="success">Confirmed (No prompt)</Badge>
                      )}
                      {member.groupStatus === "proposed" && (
                        <Badge tone="warning">Pending client confirmation</Badge>
                      )}
                      {member.groupStatus === "rejected" && (
                        <Badge tone="danger">Rejected by client</Badge>
                      )}
                    </div>
                    {member.groupStatus !== "accepted" ? (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleConfirmGroup("accepted")}
                        disabled={confirmingGroup}
                      >
                        {confirmingGroup ? "Confirming..." : "Confirm All Groups"}
                      </Button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleConfirmGroup("proposed")}
                        disabled={confirmingGroup}
                        className="text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
                      >
                        Reset to Pending
                      </button>
                    )}
                  </div>
                </div>
              ) : !archivedGroupWarning ? (
                <p className="text-xs italic text-[var(--muted)]">No active training groups assigned yet.</p>
              ) : null}

              {groupError && !showChangeGroup && (
                <div className="mt-3">
                  <Alert tone="danger">{groupError}</Alert>
                </div>
              )}

              {appRequestNotice && (
                <div className="mt-3 p-2.5 rounded-xl bg-cyan-950/40 border border-cyan-400/40 text-cyan-200 text-xs" aria-live="polite">
                  {appRequestNotice}
                </div>
              )}

              {/* Change Group Panel */}
              {showChangeGroup && (
                <div className="space-y-3 pt-3 border-t border-white/10">
                  {appRequest && (
                    <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-400/40 text-xs text-cyan-100 space-y-1">
                      <p className="font-semibold">
                        Members app request: {appRequest.kind === "move" ? "move to" : "add"} {appRequest.toGroupName}
                      </p>
                      {appRequest.note && <p>Swimmer note: {appRequest.note}</p>}
                      <p className="text-cyan-200/80">
                        The groups below are filled in from the request. Check price and schedule, then save:
                        the request is marked approved after a successful save.
                      </p>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      Select Training Groups ({selectedGroupIds.length}/{assignFrequency} Selected)
                    </span>
                    <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={groupSolidFilter}
                        onChange={(e) => setGroupSolidFilter(e.target.checked)}
                        className="h-3.5 w-3.5 accent-cyan-500 rounded"
                      />
                      Solid Groups Only
                    </label>
                  </div>

                  {/* Frequency & Duration selection */}
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-900/80 border border-white/5">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Weekly Frequency</label>
                      <select
                        value={assignFrequency}
                        onChange={(e) => {
                          const freq = parseInt(e.target.value, 10);
                          setAssignFrequency(freq);
                          if (selectedGroupIds.length > freq) {
                            setSelectedGroupIds((prev) => prev.slice(0, freq));
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value={1}>1x / week (1 group slot)</option>
                        <option value={2}>2x / week (2 group slots)</option>
                        {member.category === "homme" && <option value={3}>3x / week (3 group slots)</option>}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Duration</label>
                      <select
                        value={assignDuration}
                        onChange={(e) => setAssignDuration(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="1m">1 Month (Starter)</option>
                        <option value="3m">3 Months (Trimestre)</option>
                        <option value="6m">6 Months (Semestre)</option>
                        <option value="9m">9 Months (Annual)</option>
                      </select>
                    </div>
                  </div>

                  {/* Visual slot indicator */}
                  <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/5 space-y-1.5">
                    <div className="text-[11px] text-[var(--muted)] font-semibold uppercase tracking-wider">
                      Assignment Slots ({selectedGroupIds.length}/{assignFrequency}):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {Array.from({ length: assignFrequency }).map((_, slotIdx) => {
                        const slotGroupId = selectedGroupIds[slotIdx];
                        const slotGroup = slotGroupId ? groups.find((g) => g.id === slotGroupId) : null;
                        return (
                          <div
                            key={slotIdx}
                            className={`p-2 rounded-lg text-xs flex items-center justify-between border ${
                              slotGroup
                                ? "bg-cyan-950/40 border-cyan-500/40 text-cyan-200"
                                : "bg-slate-900 border-white/5 text-slate-400 border-dashed"
                            }`}
                          >
                            <div className="truncate pr-2">
                              <span className="font-bold mr-1.5 text-white">Slot {slotIdx + 1}:</span>
                              {slotGroup ? (
                                <span>{slotGroup.name} ({slotGroup.level})</span>
                              ) : (
                                <span className="italic text-slate-500">Click a group below</span>
                              )}
                            </div>
                            {slotGroup && (
                              <button
                                type="button"
                                onClick={() => toggleGroupSelection(slotGroup.id)}
                                className="text-slate-400 hover:text-rose-300 font-bold px-1 text-xs"
                                title="Remove from selection"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {filteredGroups.length === 0 ? (
                      <p className="text-xs text-[var(--muted)] italic">
                        No groups available for category &quot;{member.category}&quot;.
                      </p>
                    ) : (
                      filteredGroups.map((g) => {
                        const isSelected = selectedGroupIds.includes(g.id);
                        const slotIndex = selectedGroupIds.indexOf(g.id);
                        const enrolled = g._count?.swimmers ?? 0;
                        const isCurrentlyAssigned = (member.groupIds || []).includes(g.id) || member.groupId === g.id;
                        const effectiveEnrolled = isCurrentlyAssigned ? Math.max(0, enrolled - 1) : enrolled;
                        const isFull = effectiveEnrolled >= g.capacity && !isSelected;

                        return (
                          <div
                            key={g.id}
                            onClick={() => toggleGroupSelection(g.id)}
                            className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all ${
                              isSelected
                                ? "border-cyan-400 bg-cyan-950/50 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                                : isFull
                                ? "border-rose-900/50 bg-slate-800/20 opacity-60 hover:opacity-80"
                                : "border-white/10 bg-slate-800/40 hover:border-white/20 hover:bg-slate-800/60"
                            }`}
                          >
                            <div className="flex items-center justify-center w-6 h-6 rounded-md border border-white/20 text-xs font-bold shrink-0">
                              {isSelected ? (
                                <span className="text-cyan-300 font-mono text-xs">#{slotIndex + 1}</span>
                              ) : (
                                <span className="text-slate-500 font-mono text-xs">+</span>
                              )}
                            </div>
                            <div className="flex-1 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-white">{g.name}</span>
                                <div className="flex items-center gap-1.5">
                                  {isSelected && (
                                    <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                                      Slot {slotIndex + 1} Selected
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-cyan-300 font-semibold">{g.level}</span>
                                </div>
                              </div>
                              <div className="text-[var(--muted)]">
                                {g.coachName ? `Coach: ${g.coachName} · ` : ""}{g.schedule}
                              </div>
                              <div className={isFull ? "text-rose-400 font-semibold" : "text-[var(--muted)]"}>
                                {effectiveEnrolled}/{g.capacity} enrolled {isFull ? "- FULL" : ""}
                              </div>
                            </div>
                            {g.isSolid && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-400 border border-emerald-800/50 font-bold">
                                Solid
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Real-time compound price calculation preview */}
                  {selectedGroupIds.length > 0 && (
                    <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[var(--muted)]">Calculated Tariff (AQA Official):</span>
                        <div className="font-bold text-cyan-300 text-sm mt-0.5">
                          {(() => {
                            const selectedObjs = selectedGroupIds
                              .map((id) => groups.find((g) => g.id === id))
                              .filter(Boolean) as SwimGroupRef[];
                            const levels = selectedObjs.map((g) => g.level);
                            return calculateSwimPrice({
                              category: member.category,
                              groupTypes: levels,
                              duration: assignDuration,
                              frequency: selectedGroupIds.length,
                            }).toLocaleString("fr-DZ");
                          })()} DA
                        </div>
                      </div>
                      <div className="text-right space-y-1">
                        <Badge tone="info">
                          {(() => {
                            const selectedObjs = selectedGroupIds
                              .map((id) => groups.find((g) => g.id === id))
                              .filter(Boolean) as SwimGroupRef[];
                            const levels = selectedObjs.map((g) => g.level);
                            return resolveMultiGroupFormula(levels).formula;
                          })()} · {assignDuration}
                        </Badge>
                        <div className="text-[10px] text-slate-400">
                          {selectedGroupIds.length} of {assignFrequency} slot(s) filled
                        </div>
                      </div>
                    </div>
                  )}

                  {groupError && <Alert tone="danger">{groupError}</Alert>}
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={selectedGroupIds.length === 0 || savingGroup}
                      onClick={handleChangeGroup}
                    >
                      {savingGroup
                        ? "Saving & Calculating..."
                        : `Confirm Assignment & Set Tariff (${(() => {
                            const selectedObjs = selectedGroupIds
                              .map((id) => groups.find((g) => g.id === id))
                              .filter(Boolean) as SwimGroupRef[];
                            const levels = selectedObjs.map((g) => g.level);
                            return calculateSwimPrice({
                              category: member.category,
                              groupTypes: levels,
                              duration: assignDuration,
                              frequency: selectedGroupIds.length,
                            }).toLocaleString("fr-DZ");
                          })()} DA)`}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setShowChangeGroup(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Coach Message */}
          <Card>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-400 uppercase tracking-wider">Word From Your Coach</span>
                {!editingCoachMsg && (
                  <button
                    onClick={() => { setEditingCoachMsg(true); setCoachMsgText(member.coachMessage || ""); }}
                    className="text-[11px] text-cyan-400 hover:underline"
                  >
                    Edit
                  </button>
                )}
              </div>
              {editingCoachMsg ? (
                <div className="space-y-2">
                  <textarea
                    value={coachMsgText}
                    onChange={(e) => setCoachMsgText(e.target.value)}
                    rows={3}
                    placeholder="Personal note for the swimmer's portal..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                  />
                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setEditingCoachMsg(false)}>Cancel</Button>
                    <Button type="button" variant="primary" size="sm" disabled={savingCoachMsg} onClick={handleSaveCoachMsg}>
                      {savingCoachMsg ? "Saving..." : "Save"}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-xs italic text-slate-200 leading-relaxed">
                  {member.coachMessage ? `"${member.coachMessage}"` : "No coach note added yet."}
                </p>
              )}
            </div>
          </Card>

          {/* PVC Pass Card with 3D Flip */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white uppercase tracking-wider">PVC Pass Card</span>
                {member.card && (
                  <Badge tone={member.card.status === "active" ? "success" : "danger"}>
                    {member.card.status}
                  </Badge>
                )}
              </div>

              {/* Real Card with 3D Flip Motion */}
              <SwimFlipCard member={{ ...member, groups: visibleGroups(member.groups ?? []), paymentStatus: effectivePaymentStatus }} qrDataUrl={cardQrDataUrl} />

              {/* Card Actions & Print */}
              <div className="space-y-1.5 pt-2 border-t border-white/5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Member ID:</span>
                  <span className="font-mono font-bold text-white select-all">{member.swimId}</span>
                </div>
                {member.card && (
                  <div className="flex justify-between">
                    <span className="text-[var(--muted)]">Card Code:</span>
                    <span className="font-mono font-bold text-cyan-300 select-all">{member.card.cardCode}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setShowPrintModal(true)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-cyan-950/70 hover:bg-cyan-900 text-cyan-300 text-xs font-semibold border border-cyan-500/40 transition-colors shadow-[0_0_12px_rgba(0,242,255,0.12)] active:scale-[0.98]"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                    </svg>
                    <span>{t("swimPvcPrint.btnLabel")}</span>
                  </button>

                  {member.card ? (
                    <Link
                      href={`/swim/card/${member.card.publicToken}`}
                      target="_blank"
                      className="inline-flex items-center justify-center py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-400 text-xs font-semibold border border-white/10 transition-colors text-center truncate"
                    >
                      Open Public Pass
                    </Link>
                  ) : (
                    <Link
                      href={portalUrl}
                      target="_blank"
                      className="inline-flex items-center justify-center py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-white/10 transition-colors text-center truncate"
                    >
                      Open Profile
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          {/* Subscription Period Card with Progress Bar (Same as Client Part) */}
          <Card>
            <div className="space-y-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white uppercase tracking-wider font-display">
                    {tPortal("subscriptionPeriodTitle")}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                      subStatus === "active"
                        ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/30"
                        : subStatus === "expiring_soon"
                        ? "bg-amber-950/80 text-amber-300 border border-amber-500/30"
                        : "bg-rose-950/80 text-rose-300 border border-rose-500/30"
                    }`}
                  >
                    {subStatus === "active"
                      ? tPortal("subscriptionActive")
                      : subStatus === "expiring_soon"
                      ? tPortal("subscriptionExpiringSoon")
                      : tPortal("subscriptionExpired")}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowEditSubDates(!showEditSubDates)}
                >
                  {showEditSubDates ? tPortal("cancel") : tPortal("editSubscriptionDates")}
                </Button>
              </div>

              {!showEditSubDates ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5 text-center">
                      <span className="text-[9px] text-slate-400 uppercase font-semibold block mb-0.5">
                        {tPortal("subscriptionStartLabel")}
                      </span>
                      <span className="font-mono font-bold text-white text-xs">
                        {formattedSubStart}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-800/60 border border-white/5 text-center">
                      <span className="text-[9px] text-slate-400 uppercase font-semibold block mb-0.5">
                        {tPortal("subscriptionEndLabel")}
                      </span>
                      <span
                        className={`font-mono font-bold text-xs ${
                          subStatus === "expired"
                            ? "text-rose-400"
                            : subStatus === "expiring_soon"
                            ? "text-amber-300"
                            : "text-cyan-300"
                        }`}
                      >
                        {formattedSubEnd}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar of subscription period - same as client part */}
                  {subStatus !== "expired" ? (
                    <div className="flex items-center justify-between text-[11px] px-1">
                      <span className="text-slate-400">
                        {tPortal("subscriptionDaysLeft", { n: Math.max(0, daysLeft) })}
                      </span>
                      <div className="h-1.5 w-40 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            subStatus === "expiring_soon"
                              ? "bg-gradient-to-r from-amber-500 to-orange-400"
                              : "bg-gradient-to-r from-cyan-500 to-sky-400"
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(2, (daysLeft / nominalDays) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-[11px] px-1 text-rose-400">
                      <span>{tPortal("subscriptionExpired")}</span>
                      <div className="h-1.5 w-40 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-rose-500/50 w-full" />
                      </div>
                    </div>
                  )}

                  {isStarter && nextMonthInfo.isPaid && (
                    <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-[11px] text-emerald-300 flex items-center justify-between gap-2 shadow-[0_0_12px_rgba(16,185,129,0.1)]">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        <span className="font-semibold">
                          {t("nextMonthPaidTitle").replace("{month}", nextMonthInfo.targetMonthLabel)}
                        </span>
                      </div>
                      <span className="font-mono text-emerald-300 font-bold shrink-0">
                        {nextMonthInfo.targetMonthStartDisplay} - {nextMonthInfo.targetMonthEndDisplay}
                      </span>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500 italic pt-1 border-t border-white/5">
                    {isStarter ? tPortal("subscriptionStarterNote") : tPortal("subscriptionExclusionNote")}
                  </p>
                </>
              ) : (
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-cyan-500/30 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 font-semibold mb-1">
                        {tPortal("subscriptionStartInput")}
                      </label>
                      <Input
                        type="date"
                        value={editSubStart}
                        onChange={(e) => handleSubStartChange(e.target.value)}
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block">
                        {tPortal("minDateHint")}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] text-slate-300 font-semibold">
                          {tPortal("subscriptionEndInput")}
                        </label>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                          isSubEndManual
                            ? "bg-amber-950/70 text-amber-300 border border-amber-500/30"
                            : "bg-cyan-950/70 text-cyan-300 border border-cyan-500/30"
                        }`}>
                          {isSubEndManual ? tPortal("manuallyEdited") : tPortal("autoCalculated")}
                        </span>
                      </div>
                      <Input
                        type="date"
                        value={editSubEnd}
                        onChange={(e) => handleSubEndChange(e.target.value)}
                      />
                      {isSubEndManual && (
                        <button
                          type="button"
                          onClick={handleRecalculateAutoEnd}
                          className="text-[10px] text-cyan-400 hover:underline mt-1 block"
                        >
                          {tPortal("recalculateAuto")}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowEditSubDates(false)}
                    >
                      {tPortal("cancel")}
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={savingSubDates}
                      onClick={handleSaveSubDates}
                    >
                      {savingSubDates ? tPortal("saving") : tPortal("saveSubscriptionDates")}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Financial Ledger */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-white uppercase tracking-wider">Financial Ledger</span>
                  <div className="text-[11px] text-[var(--muted)] mt-0.5">
                    Tariff: {priceDA.toLocaleString("fr-DZ")} DA · Paid: {totalPaid.toLocaleString("fr-DZ")} DA · {hasDebt ? `Debt: ${debt.toLocaleString("fr-DZ")} DA` : `Balance: 0 DA`}
                  </div>
                  {isMemberPoolPaid(member.notes) && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-cyan-950/70 border border-cyan-500/40 text-cyan-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                      <span>Pool Status: poolpaid</span>
                    </div>
                  )}
                  {sidePocketCredit > 0 && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-cyan-950/80 border border-cyan-500/40 text-cyan-300 ml-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                      <span>Avoir Club : {sidePocketCredit.toLocaleString("fr-DZ")} DA</span>
                    </div>
                  )}
                  {linkedEventCardInfo && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-indigo-950/80 border border-indigo-500/40 text-indigo-300 ml-1.5">
                      <span>Carte Event : {linkedEventCardInfo.cardCode}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setShowAddDebt(true)}>
                    + Dette
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setShowTariffConfig(!showTariffConfig)}>
                    {showTariffConfig ? "Cancel" : "Tariff Plan"}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setShowSetPrice(!showSetPrice)}>
                    Manual Price
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setShowSmartPaymentModal(true)}
                    className="font-bold bg-sky-600 hover:bg-sky-500 shadow-sm"
                  >
                    + Encaisser / Options
                  </Button>
                </div>
              </div>

              {/* Next Month Success Alert */}
              {nextMonthSuccessMsg && (
                <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>{nextMonthSuccessMsg}</span>
                </div>
              )}

              {/* Next Month Paid Banner (Starter formula) */}
              {isStarter && nextMonthInfo.isPaid && (
                <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 space-y-1.5 shadow-[0_0_15px_rgba(16,185,129,0.12)]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span className="text-xs font-black uppercase tracking-wide">
                        {t("nextMonthPaidTitle").replace("{month}", nextMonthInfo.targetMonthLabel)}
                      </span>
                    </div>
                    <span className="text-sm font-mono font-black text-emerald-400">
                      {nextMonthInfo.paidAmount > 0 ? `${nextMonthInfo.paidAmount.toLocaleString("fr-DZ")} DA` : `${priceDA.toLocaleString("fr-DZ")} DA`}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-300/80 leading-relaxed">
                    {t("nextMonthPaidDesc")
                      .replace("{month}", nextMonthInfo.targetMonthLabel)
                      .replace("{end}", nextMonthInfo.targetMonthEndDisplay)}
                  </p>
                </div>
              )}

              {/* Next Month Renewal Prompt (Starter formula, current month paid, next month not yet paid) */}
              {isStarter && !nextMonthInfo.isPaid && isAssigned && (
                <div className="p-3 rounded-xl bg-sky-950/30 border border-sky-500/30 text-xs text-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-white">
                      {t("nextMonthPromptTitle")}
                    </span>
                    <p className="text-[11px] text-sky-300/80 mt-0.5">
                      {t("nextMonthPromptDesc").replace("{month}", nextMonthInfo.targetMonthLabel)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setShowSmartPaymentModal(true)}
                    className="bg-sky-600 hover:bg-sky-500 shrink-0 text-white font-semibold"
                  >
                    {t("payNextMonthBtn")}
                  </Button>
                </div>
              )}

              {/* Starter Monthly Billing Cycles Timeline */}
              {isStarter && starterBillingSituation && (
                <div className="p-3.5 rounded-xl bg-slate-900/90 border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Cycles Mensuels Starter (Saison 2026/2027)
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Règle du 25 : activation automatique
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {starterBillingSituation.cycles.map((c) => (
                      <div
                        key={c.monthKey}
                        className={`p-2 rounded-xl border flex items-center justify-between text-xs transition-colors ${
                          c.isCurrentDue
                            ? "border-cyan-500/50 bg-cyan-950/30 shadow-[0_0_12px_rgba(0,242,255,0.1)]"
                            : c.status === "paid"
                            ? "border-emerald-500/20 bg-emerald-950/20"
                            : "border-white/5 bg-slate-800/40"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              c.status === "paid"
                                ? "bg-emerald-400"
                                : c.status === "partial"
                                ? "bg-amber-400"
                                : "bg-rose-500"
                            }`}
                          />
                          <div>
                            <span className="font-bold text-white">{c.monthLabel}</span>
                            {c.isCurrentDue && (
                              <span className="ml-2 text-[10px] font-mono text-cyan-300 font-bold uppercase">
                                [Cycle Actif]
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 font-mono">
                          <span className="text-slate-400 text-[11px]">
                            Tarif : {c.tariffDA.toLocaleString("fr-DZ")} DA
                          </span>
                          <span className={c.paidAmount > 0 ? "text-emerald-400 font-bold text-[11px]" : "text-slate-500 text-[11px]"}>
                            Payé : {c.paidAmount.toLocaleString("fr-DZ")} DA
                          </span>
                          {c.debtDA > 0 && (
                            <span className="text-rose-400 font-bold text-[11px]">
                              Reste : {c.debtDA.toLocaleString("fr-DZ")} DA
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              c.status === "paid"
                                ? "bg-emerald-950 text-emerald-300 border border-emerald-500/30"
                                : c.status === "partial"
                                ? "bg-amber-950 text-amber-300 border border-amber-500/30"
                                : "bg-rose-950 text-rose-300 border border-rose-500/30"
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Dedicated Next Month Payment Form (Starter formula) */}
              {showAddNextMonthPayment && (
                <form onSubmit={handleAddNextMonthPayment} className="p-3.5 rounded-xl bg-slate-900/90 border border-sky-500/40 space-y-3 shadow-[0_0_15px_rgba(14,165,233,0.15)]">
                  <div className="flex items-center justify-between pb-2 border-b border-white/10">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-sky-950 text-sky-300 border border-sky-500/30">
                        Starter 1m
                      </span>
                      <span className="text-xs font-bold text-white">
                        {t("nextMonthModalTitle").replace("{month}", nextMonthInfo.targetMonthLabel)}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-cyan-300 font-bold">
                      {nextMonthInfo.targetMonthStartDisplay} {t("toSeparator")} {nextMonthInfo.targetMonthEndDisplay}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {t("nextMonthModalDesc").replace(/\{month\}/g, nextMonthInfo.targetMonthLabel)}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1 font-semibold">{t("amountLabel")}</label>
                      <Input
                        type="number"
                        required
                        value={nextMonthAmount}
                        onChange={(e) => setNextMonthAmount(e.target.value)}
                        placeholder="e.g. 7800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1 font-semibold">{t("methodLabel")}</label>
                      <select
                        value={nextMonthMethod}
                        onChange={(e) => setNextMonthMethod(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="cash">{t("methodCash")}</option>
                        <option value="baridi_mob">{t("methodBaridiMob")}</option>
                        <option value="virement">{t("methodVirement")}</option>
                        <option value="cheque">{t("methodCheque")}</option>
                      </select>
                    </div>
                  </div>

                  <Input
                    value={nextMonthNotes}
                    onChange={(e) => setNextMonthNotes(e.target.value)}
                    placeholder={t("nextMonthNotePlaceholder").replace("{month}", nextMonthInfo.targetMonthLabel)}
                  />

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={nextMonthExtendSub}
                      onChange={(e) => setNextMonthExtendSub(e.target.checked)}
                      className="h-4 w-4 accent-cyan-500 rounded"
                    />
                    <span>
                      {t("nextMonthExtendCheckbox").replace("{end}", nextMonthInfo.targetMonthEndDisplay)}
                    </span>
                  </label>

                  <div className="flex gap-2 pt-1 border-t border-white/10">
                    <Button type="submit" variant="primary" size="sm" disabled={submittingNextMonth}>
                      {submittingNextMonth ? t("recording") : t("confirmPaymentFor", { month: nextMonthInfo.targetMonthLabel })}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddNextMonthPayment(false)}>
                      {t("cancel")}
                    </Button>
                  </div>
                </form>
              )}

              {/* Official Tariff Configurator inline */}
              {showTariffConfig && (
                <div className="p-3.5 rounded-xl bg-slate-900/90 border border-cyan-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-cyan-300">Set Tariff from Official AQA Pricing</span>
                    <span className="text-[10px] text-[var(--muted)]">Calculates automatically</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Frequency</label>
                      <select
                        value={tariffFrequency}
                        onChange={(e) => setTariffFrequency(parseInt(e.target.value, 10))}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value={1}>1x / week</option>
                        <option value={2}>2x / week</option>
                        {member.category === "homme" && <option value={3}>3x / week</option>}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Duration</label>
                      <select
                        value={tariffDuration}
                        onChange={(e) => setTariffDuration(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="1m">1 Month (Starter)</option>
                        <option value="3m">3 Months (Silver)</option>
                        <option value="6m">6 Months (Gold)</option>
                        <option value="9m">9 Months (Diamond)</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-white/10">
                    <div>
                      <span className="text-[11px] text-slate-400">Tariff: </span>
                      <span className="font-bold text-cyan-300 font-mono text-sm">
                        {(() => {
                          const assignedLevels = (member.effectiveGroups && member.effectiveGroups.length > 0)
                            ? member.effectiveGroups.map((g) => g.level)
                            : (member.groups && member.groups.length > 0)
                            ? member.groups.map((g) => g.level)
                            : [member.effectiveGroup?.level || member.group?.level || "G10"];
                          if (tariffFrequency === assignedLevels.length && assignedLevels.length > 1) {
                            return calculateSwimPrice({
                              category: member.category,
                              groupTypes: assignedLevels,
                              duration: tariffDuration,
                            }).toLocaleString("fr-DZ");
                          }
                          return calculateSwimPrice({
                            category: member.category,
                            groupType: assignedLevels[0] || "G10",
                            duration: tariffDuration,
                            frequency: tariffFrequency,
                          }).toLocaleString("fr-DZ");
                        })()} DA
                      </span>
                    </div>
                    <Button variant="primary" size="sm" disabled={savingPrice} onClick={handleApplyTariff}>
                      {savingPrice ? "Saving..." : "Apply Tariff"}
                    </Button>
                  </div>
                </div>
              )}

              {/* Debt / Payment Status Banner */}
              {!isAssigned && !hasDebt ? (
                <div className="p-3.5 rounded-xl bg-slate-800/40 border border-white/10 text-xs text-slate-300 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-slate-400" />
                      <span className="font-semibold text-slate-200">
                        {t("unassignedNoPaymentExpected")}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--muted)] mt-1">
                      Non assigné à un groupe : aucun paiement attendu automatiquement (sauf ajout d&apos;une dette / ancien impayé).
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setShowAddDebt(true)}>
                      + Dette (Ancien Impayé)
                    </Button>
                  </div>
                </div>
              ) : hasDebt ? (
                <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-300 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                      <span className="text-xs font-black uppercase tracking-wide">
                        {isDebtOnly ? "Ancien Impayé / Dette Antérieure" : "Debt Outstanding / Reste a payer"}
                      </span>
                    </div>
                    <span className="text-sm font-mono font-black text-rose-400">
                      {debt.toLocaleString("fr-DZ")} DA
                    </span>
                  </div>
                  {debtDetails.reason && (
                    <div className="text-[11px] text-rose-300/80 font-mono">
                      Motif: {debtDetails.reason}
                    </div>
                  )}
                  <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden border border-white/5">
                    <div
                      className="bg-gradient-to-r from-amber-500 to-rose-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${paymentProgressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>
                      Paid: {activeCyclePaidDA.toLocaleString("fr-DZ")} DA ({paymentProgressPct}%)
                      {totalPaid > activeCyclePaidDA ? ` · Cumul: ${totalPaid.toLocaleString("fr-DZ")} DA` : ""}
                    </span>
                    <span>Total Due: {activeCycleTargetDA.toLocaleString("fr-DZ")} DA</span>
                  </div>
                </div>
              ) : isFullyPaid ? (
                <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      <span className="text-xs font-black uppercase tracking-wide">
                        Payment Complete / A Jour
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-mono font-black text-emerald-400">
                        {activeCyclePaidDA.toLocaleString("fr-DZ")} DA
                      </span>
                      <div className="text-[10px] text-emerald-400/80 font-mono">0 DA Debt</div>
                    </div>
                  </div>
                  <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden border border-white/5">
                    <div
                      className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>
                      Paid: {activeCyclePaidDA.toLocaleString("fr-DZ")} DA (100%)
                      {totalPaid > activeCyclePaidDA ? ` · Cumul: ${totalPaid.toLocaleString("fr-DZ")} DA` : ""}
                    </span>
                    <span>Total Due: {activeCycleTargetDA.toLocaleString("fr-DZ")} DA</span>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-slate-800/40 border border-white/10 text-xs text-slate-400 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-slate-300">No subscription tariff assigned yet.</span>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5">Select a duration & frequency to calculate price automatically.</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="primary" onClick={() => setShowTariffConfig(true)}>
                      Set Tariff Plan
                    </Button>
                  </div>
                </div>
              )}

              {/* Set Price inline */}
              {showSetPrice && (
                <div className="p-3 rounded-xl bg-slate-800/60 border border-white/5 space-y-2">
                  <label className="block text-xs font-semibold text-slate-300">Subscription Price (DA)</label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      value={newPriceInput}
                      onChange={(e) => setNewPriceInput(e.target.value)}
                      placeholder="e.g. 21900"
                    />
                    <Button variant="primary" size="sm" disabled={savingPrice} onClick={handleSavePrice}>
                      {savingPrice ? "Saving..." : "Save"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setShowSetPrice(false)}>Cancel</Button>
                  </div>
                </div>
              )}

              {/* Add Payment inline */}
              {showAddPayment && (
                <form onSubmit={handleAddPayment} className="p-3 rounded-xl bg-slate-800/60 border border-white/5 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">{t("amountLabel")}</label>
                      <Input
                        type="number"
                        required
                        value={paymentAmount}
                        onChange={(e) => setPaymentAmount(e.target.value)}
                        placeholder="e.g. 21900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">{t("methodLabel")}</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="cash">{t("methodCash")}</option>
                        <option value="baridi_mob">{t("methodBaridiMob")}</option>
                        <option value="virement">{t("methodVirement")}</option>
                        <option value="cheque">{t("methodCheque")}</option>
                      </select>
                    </div>
                  </div>
                  <Input
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="Receipt note (optional)"
                  />
                  {isStarter && (
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={isPaymentForNextMonth}
                        onChange={(e) => {
                          setIsPaymentForNextMonth(e.target.checked);
                          if (e.target.checked && (!paymentAmount || paymentAmount === "0")) {
                            setPaymentAmount(String(priceDA || 7800));
                          }
                        }}
                        className="h-4 w-4 accent-cyan-500 rounded"
                      />
                      <span>
                        {t("nextMonthOptionLabel").replace("{month}", nextMonthInfo.targetMonthLabel)}
                      </span>
                    </label>
                  )}
                  <div className="flex gap-2 pt-1">
                    <Button type="submit" variant="primary" size="sm" disabled={submittingPayment}>
                      {submittingPayment ? t("recording") : "Confirm Payment"}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddPayment(false)}>{t("cancel")}</Button>
                  </div>
                </form>
              )}

              {paymentActionNotice && (
                <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center justify-between">
                  <span>{paymentActionNotice}</span>
                  <button
                    type="button"
                    onClick={() => setPaymentActionNotice(null)}
                    className="text-emerald-400/70 hover:text-emerald-300 text-[11px] font-mono px-1.5"
                  >
                    x
                  </button>
                </div>
              )}

              {/* Payment History */}
              {member.payments.length > 0 ? (
                <div
                  className={`divide-y divide-white/5 overflow-y-auto ${
                    editingPaymentId ? "max-h-[420px]" : "max-h-64"
                  }`}
                >
                  {member.payments.map((p) => {
                    const tags = parsePaymentTags(p.notes);
                    const isNextMonthReceipt = tags.monthTag?.type === "NEXT_MONTH";
                    const isRegularMonthReceipt = tags.monthTag?.type === "MONTH";
                    const isEditingThis = editingPaymentId === p.id;
                    const showCycleControls = isStarter || Boolean(tags.monthTag);

                    return (
                      <div key={p.id} className="py-2.5 text-xs font-mono space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-emerald-400 font-bold">
                                +{p.amount.toLocaleString("fr-DZ")} DA
                              </span>
                              <span className="text-[var(--muted)] capitalize">
                                ({paymentMethodLabel(p.method)})
                              </span>
                              {isNextMonthReceipt && tags.monthTag && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sky-950/90 text-sky-300 border border-sky-500/40 shadow-[0_0_8px_rgba(14,165,233,0.2)]">
                                  {t("nextMonthPaidBadge")} ({tags.monthTag.monthKey})
                                </span>
                              )}
                              {isRegularMonthReceipt && tags.monthTag && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-800 text-slate-300 border border-white/10">
                                  {t("cycleBadgeLabel").replace("{month}", tags.monthTag.monthKey)}
                                </span>
                              )}
                              {tags.upgradeDuration && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-950/80 text-amber-300 border border-amber-500/40">
                                  {t("upgradeBadgeLabel").replace(
                                    "{tier}",
                                    tags.upgradeDuration.toUpperCase()
                                  )}
                                </span>
                              )}
                              {tags.sidePocketDeposit !== null && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-cyan-950/80 text-cyan-300 border border-cyan-500/40">
                                  {t("sidePocketBadgeLabel")}
                                </span>
                              )}
                            </div>
                            {tags.cleanNotes && (
                              <div className="text-slate-400 text-[11px] mt-0.5 font-sans break-words">
                                {tags.cleanNotes}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[var(--muted)] text-[11px] mr-1">
                              {new Date(p.paidAt).toLocaleDateString("fr-DZ")}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                isEditingThis ? cancelEditPayment() : startEditPayment(p)
                              }
                              className="px-2 py-1 rounded-lg text-[11px] font-sans font-semibold bg-slate-800/80 hover:bg-sky-500/20 text-slate-300 hover:text-sky-300 border border-white/10 hover:border-sky-500/40 transition-colors"
                            >
                              {isEditingThis ? t("cancel") : t("editPaymentBtn")}
                            </button>
                            <button
                              type="button"
                              onClick={() => promptErasePayment(p)}
                              className="px-2 py-1 rounded-lg text-[11px] font-sans font-semibold bg-rose-950/40 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:border-rose-500/50 transition-colors"
                            >
                              {t("erasePaymentBtn")}
                            </button>
                          </div>
                        </div>

                        {isEditingThis && (
                          <form
                            onSubmit={handleSavePaymentEdit}
                            className="p-3 rounded-xl bg-slate-900/90 border border-sky-500/30 space-y-2.5 font-sans shadow-[0_0_15px_rgba(0,242,255,0.08)]"
                          >
                            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                              {t("editPaymentTitle")}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  {t("amountLabel")}
                                </label>
                                <Input
                                  type="number"
                                  min={1}
                                  required
                                  value={editPayAmount}
                                  onChange={(e) => setEditPayAmount(e.target.value)}
                                  className="font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  {t("methodLabel")}
                                </label>
                                <select
                                  value={editPayMethod}
                                  onChange={(e) => setEditPayMethod(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                                >
                                  <option value="cash">{t("methodCash")}</option>
                                  <option value="baridi_mob">{t("methodBaridiMob")}</option>
                                  <option value="virement">{t("methodVirement")}</option>
                                  <option value="cheque">{t("methodCheque")}</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  {t("paymentDate")}
                                </label>
                                <Input
                                  type="date"
                                  required
                                  value={editPayDate}
                                  onChange={(e) => setEditPayDate(e.target.value)}
                                  className="font-mono text-xs"
                                />
                              </div>
                            </div>

                            {showCycleControls && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] text-slate-400 mb-1">
                                    {t("paymentCycleTypeLabel")}
                                  </label>
                                  <select
                                    value={editPayCycleMode}
                                    onChange={(e) => {
                                      const mode = e.target.value as PaymentCycleMode;
                                      setEditPayCycleMode(mode);
                                      if (
                                        (mode === "month" || mode === "next_month") &&
                                        !editPayCycleMonth
                                      ) {
                                        setEditPayCycleMonth(
                                          mode === "next_month"
                                            ? nextMonthInfo.targetMonthKey
                                            : editPayDate.slice(0, 7)
                                        );
                                      }
                                    }}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                                  >
                                    <option value="none">{t("paymentCycleNone")}</option>
                                    <option value="month">{t("paymentCycleRegular")}</option>
                                    <option value="next_month">{t("paymentCycleAdvance")}</option>
                                  </select>
                                </div>
                                {(editPayCycleMode === "month" ||
                                  editPayCycleMode === "next_month") && (
                                  <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">
                                      {t("paymentTargetMonthLabel")}
                                    </label>
                                    <Input
                                      type="month"
                                      required
                                      value={editPayCycleMonth}
                                      onChange={(e) => setEditPayCycleMonth(e.target.value)}
                                      className="font-mono text-xs"
                                    />
                                  </div>
                                )}
                              </div>
                            )}

                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                {t("paymentNotes")}
                              </label>
                              <Input
                                value={editPayNotes}
                                onChange={(e) => setEditPayNotes(e.target.value)}
                                placeholder={t("paymentNotes")}
                                className="text-xs"
                              />
                            </div>

                            {paymentEditError && (
                              <div className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-300 text-[11px]">
                                {paymentEditError}
                              </div>
                            )}

                            <div className="flex items-center gap-2 pt-1">
                              <Button
                                type="submit"
                                variant="primary"
                                size="sm"
                                disabled={savingPaymentEdit}
                              >
                                {savingPaymentEdit ? t("savingPaymentBtn") : t("savePaymentBtn")}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={cancelEditPayment}
                                disabled={savingPaymentEdit}
                              >
                                {t("cancel")}
                              </Button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs italic text-[var(--muted)]">No payment receipts logged yet.</p>
              )}
            </div>
          </Card>

          {/* Edit Profile Panel */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white uppercase tracking-wider">Swimmer Profile</span>
                <Button size="sm" variant="secondary" onClick={() => setShowEditPanel(!showEditPanel)}>
                  {showEditPanel ? "Cancel" : "Edit Profile"}
                </Button>
              </div>

              {!showEditPanel ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[var(--muted)]">Phone:</span>
                    <span className="ml-2 font-mono text-cyan-400">{member.phone || "-"}</span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Email:</span>
                    <span className="ml-2 text-slate-200">{member.email || "-"}</span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Start Date:</span>
                    <span className="ml-2 font-mono text-slate-200">
                      {new Date(member.dateOfStart).toLocaleDateString("fr-DZ")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Member since:</span>
                    <span className="ml-2 font-mono text-slate-200">
                      {new Date(member.createdAt).toLocaleDateString("fr-DZ")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">{tPortal("subscriptionStartLabel")}:</span>
                    <span className="ml-2 font-mono text-slate-200">
                      {formattedSubStart}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">{tPortal("subscriptionEndLabel")}:</span>
                    <span className={`ml-2 font-mono font-bold ${
                      subStatus === "expired" ? "text-rose-400" : subStatus === "expiring_soon" ? "text-amber-300" : "text-cyan-300"
                    }`}>
                      {formattedSubEnd}
                    </span>
                  </div>
                  {member.notes && (
                    <div className="col-span-2">
                      <span className="text-[var(--muted)]">Notes:</span>
                      <span className="ml-2 text-slate-300 italic">{member.notes}</span>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSaveEdit} className="space-y-3">
                  {editError && (
                    <div className="p-2.5 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-300">{editError}</div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Full Name *</label>
                      <Input required value={editFullName} onChange={(e) => setEditFullName(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Phone</label>
                      <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="0661234567" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Email</label>
                      <Input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Photo URL</label>
                      <Input value={editPhotoUrl} onChange={(e) => setEditPhotoUrl(e.target.value)} placeholder="https://..." />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Category</label>
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="homme">Homme</option>
                        <option value="femme">Femme</option>
                        <option value="enfants">Enfants</option>
                        <option value="apnea">Apnee</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Level</label>
                      <select
                        value={editLevel}
                        onChange={(e) => setEditLevel(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      >
                        <option value="new_aqa">New AQA Member</option>
                        <option value="old_aqa">Old AQA Member</option>
                        {!["new_aqa", "old_aqa"].includes(editLevel) && (
                          <option value={editLevel}>{getLevelLabel(editLevel)} (legacy)</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Date of Start</label>
                      <Input type="date" value={editDateOfStart} onChange={(e) => setEditDateOfStart(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">{tPortal("subscriptionStartInput")}</label>
                      <Input type="date" value={editSubStart} onChange={(e) => handleSubStartChange(e.target.value)} />
                    </div>
                    <div className="col-span-2">
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] text-slate-400">{tPortal("subscriptionEndInput")}</label>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                          isSubEndManual
                            ? "bg-amber-950/70 text-amber-300 border border-amber-500/30"
                            : "bg-cyan-950/70 text-cyan-300 border border-cyan-500/30"
                        }`}>
                          {isSubEndManual ? tPortal("manuallyEdited") : tPortal("autoCalculated")}
                        </span>
                      </div>
                      <Input type="date" value={editSubEnd} onChange={(e) => handleSubEndChange(e.target.value)} />
                      {isSubEndManual && (
                        <button
                          type="button"
                          onClick={handleRecalculateAutoEnd}
                          className="text-[10px] text-cyan-400 hover:underline mt-1 block"
                        >
                          {tPortal("recalculateAuto")}
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Notes</label>
                    <textarea
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      rows={2}
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" variant="primary" size="sm" disabled={savingEdit}>
                      {savingEdit ? "Saving..." : "Save Changes"}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setShowEditPanel(false)}>Cancel</Button>
                  </div>
                </form>
              )}
            </div>
          </Card>

          {/* Reinscription & Call Observation Card */}
          <Card>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Reinscription Calls & Observations
                  </span>
                  <div className="text-[11px] text-[var(--muted)] mt-0.5">
                    Renewal follow-ups, client feedback, and scheduled callbacks.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => router.push(`/admin/swim/calls?q=${encodeURIComponent(member.fullName)}`)}
                  >
                    Open in Call Desk
                  </Button>
                </div>
              </div>

              {member.notes ? (
                <div className="p-3 rounded-xl bg-slate-950 border border-[var(--border)] text-xs space-y-1.5 max-h-48 overflow-y-auto">
                  {member.notes.split("\n").map((line, idx) => (
                    <p key={idx} className="text-slate-300 font-mono text-[11px] leading-relaxed">
                      {line}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--muted)] italic">
                  No call observations logged yet. Open the Call Desk to record interactions.
                </p>
              )}
            </div>
          </Card>

          {/* Danger Zone */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-rose-500/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-display">
                  Danger Zone
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Permanently delete this swimmer profile from the database. Unassigns from group and voids any issued pass card. Useful for eliminating duplicates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(true);
                  setDeleteError(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-300 font-semibold text-xs border border-rose-500/40 transition-colors"
              >
                Delete Profile
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Add Debt Modal (Ancien Impayé) */}
      {showAddDebt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md p-6 rounded-2xl bg-slate-900 border border-rose-500/40 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider font-display">
                  {t("addDebtModalTitle")}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {t("addDebtModalDesc")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddDebt(false)}
                className="text-slate-400 hover:text-white p-1 text-sm font-mono"
              >
                X
              </button>
            </div>

            <form onSubmit={handleAddDebt} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t("debtAmount")}
                </label>
                <Input
                  type="number"
                  min="1"
                  step="100"
                  required
                  placeholder="e.g. 5000"
                  value={debtAmountInput}
                  onChange={(e) => setDebtAmountInput(e.target.value)}
                  className="w-full font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t("debtReason")}
                </label>
                <Input
                  type="text"
                  placeholder="e.g. Ancien impaye saison precedente"
                  value={debtReasonInput}
                  onChange={(e) => setDebtReasonInput(e.target.value)}
                  className="w-full text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowAddDebt(false)}
                  disabled={savingDebt}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={savingDebt || !debtAmountInput}
                >
                  {savingDebt ? t("savingDebt") : t("saveDebt")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Erase Payment Confirmation Modal */}
      {paymentToErase && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/30 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white font-display">
                {t("erasePaymentModalTitle")}
              </h3>
              <p className="text-xs text-slate-200 leading-relaxed">
                {t("erasePaymentModalDesc")
                  .replace("{amount}", paymentToErase.amount.toLocaleString("fr-DZ"))
                  .replace("{method}", paymentMethodLabel(paymentToErase.method))
                  .replace("{date}", new Date(paymentToErase.paidAt).toLocaleDateString("fr-DZ"))}
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {t("erasePaymentReconcileHint")}
              </p>
            </div>

            {(() => {
              const eraseTags = parsePaymentTags(paymentToErase.notes);
              if (!eraseTags.upgradeDuration) return null;
              return (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revertUpgradeOnErase}
                    onChange={(e) => setRevertUpgradeOnErase(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-500 rounded shrink-0"
                  />
                  <span>
                    {t("revertUpgradeOnEraseLabel").replace(
                      "{tier}",
                      eraseTags.upgradeDuration.toUpperCase()
                    )}
                  </span>
                </label>
              );
            })()}

            <div className="p-2.5 rounded-xl bg-slate-800/70 border border-white/10 text-[11px] text-slate-300">
              {t("erasePaymentBackupWarning")}
            </div>

            {erasePaymentError && (
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
                {erasePaymentError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPaymentToErase(null)}
                disabled={erasingPayment}
              >
                {t("cancel")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleConfirmErasePayment}
                disabled={erasingPayment}
              >
                {erasingPayment ? t("erasingPaymentBtn") : t("confirmErasePaymentBtn")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/30 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>

            <div>
              <h3 className="text-base font-bold text-white font-display">
                Delete Swimmer Profile
              </h3>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Are you sure you want to permanently delete <strong className="text-white">{member.fullName}</strong> ({member.swimId})?
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                This action will delete the profile, unassign them from {member.group?.name || "their group"}, and remove any duplicate records. This operation cannot be reversed.
              </p>
            </div>

            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleDeleteProfile}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Yes, Delete Swimmer Profile"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* AQA Swim members app access */}
      {showAppAccess && (
        <MemberAppAccessDialog
          memberId={member.id}
          memberName={`${member.fullName} (${member.swimId})`}
          onClose={() => setShowAppAccess(false)}
        />
      )}

      {/* PVC Pass Card Print Dialog */}
      {showPrintModal && member && (
        <SwimPvcPrintDialog
          isOpen={showPrintModal}
          onClose={() => setShowPrintModal(false)}
          member={member}
          qrDataUrl={cardQrDataUrl}
        />
      )}

      {/* Smart Dynamic Swim Payment Modal */}
      <SmartSwimPaymentModal
        isOpen={showSmartPaymentModal}
        member={member}
        onClose={() => setShowSmartPaymentModal(false)}
        onSuccess={async () => {
          setShowSmartPaymentModal(false);
          await loadMember();
        }}
      />
    </div>
  );
}
