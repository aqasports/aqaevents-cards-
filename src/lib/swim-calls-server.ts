import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import {
  SwimCallRecord,
  SwimCallStatus,
  SwimCallOutcome,
  ReinscriptionIntent,
  SwimCallEntry,
  calculateSubscriptionExpiration,
} from "./swim-calls";
import { withGroupNames } from "@/lib/swim-group-directory";
import { writeSettingIfUnchanged } from "@/lib/setting-store";

export const SWIM_CALLS_SETTING_KEY = "swim_reinscription_calls";

let cachedCallRecords: { data: Record<string, SwimCallRecord>; timestamp: number } | null = null;
const CACHE_TTL_MS = 15000; // 15 seconds

export function invalidateCallRecordsCache(): void {
  cachedCallRecords = null;
}

/**
 * Reads all stored call records from PlatformSetting.
 */
export async function getStoredCallRecords(): Promise<Record<string, SwimCallRecord>> {
  const now = Date.now();
  if (cachedCallRecords && now - cachedCallRecords.timestamp < CACHE_TTL_MS) {
    return cachedCallRecords.data;
  }

  // A failed read throws: returning {} here would let the next save replace every record with one.
  const setting = await prisma.platformSetting.findUnique({
    where: { key: SWIM_CALLS_SETTING_KEY },
    select: { value: true },
  });
  if (!setting?.value) return {};

  const parsed = JSON.parse(setting.value);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Stored swim call records are not readable.");
  }
  cachedCallRecords = { data: parsed as Record<string, SwimCallRecord>, timestamp: now };
  return parsed as Record<string, SwimCallRecord>;
}

/**
 * Changes the stored call records on top of their current value, so two servers saving at once
 * cannot drop each other's entry. `change` returns false when there is nothing to write.
 */
export async function updateCallRecords(
  change: (records: Record<string, SwimCallRecord>) => boolean | void
): Promise<void> {
  const select = { value: true, updatedAt: true } as const;
  for (let attempt = 0; attempt < 3; attempt++) {
    const setting = await prisma.platformSetting.findUnique({ where: { key: SWIM_CALLS_SETTING_KEY }, select });
    invalidateCallRecordsCache();
    const records: Record<string, SwimCallRecord> = setting?.value ? JSON.parse(setting.value) : {};
    if (typeof records !== "object" || records === null || Array.isArray(records)) {
      throw new Error("Stored swim call records are not readable.");
    }
    if (change(records) === false) return;
    const version = await writeSettingIfUnchanged(
      SWIM_CALLS_SETTING_KEY,
      JSON.stringify(records),
      setting?.updatedAt.toISOString() ?? null
    );
    if (version !== null) return;
  }
  throw new Error("Call records are being changed by someone else. Try again.");
}

/**
 * Helper to record a call outcome and sync with SwimMember notes.
 */
export async function logCallForEntity(params: {
  entityId: string;
  callerName: string;
  callerEmail?: string;
  outcome: SwimCallOutcome;
  observation: string;
  reinscriptionIntent: ReinscriptionIntent;
  callbackDate?: string | null;
  proposedFormula?: string | null;
  proposedDuration?: string | null;
  proposedGroupId?: string | null;
  userId?: string | null;
}): Promise<SwimCallRecord | null> {
  const {
    entityId,
    callerName,
    callerEmail,
    outcome,
    observation,
    reinscriptionIntent,
    callbackDate,
    proposedFormula,
    proposedDuration,
    proposedGroupId,
    userId,
  } = params;

  const now = new Date().toISOString();
  const records = await getStoredCallRecords();
  let existing = records[entityId];

  // If not found in records, fetch member to construct base
  if (!existing) {
    const member = await prisma.swimMember.findUnique({
      where: { id: entityId },
      include: { group: true },
    });

    if (member) {
      const expDate = calculateSubscriptionExpiration(member.dateOfStart, member.duration).toISOString();
      existing = {
        id: member.id,
        entityType: "member",
        entityId: member.id,
        swimId: member.swimId,
        fullName: member.fullName,
        phone: member.phone,
        email: member.email,
        category: member.category,
        level: member.level,
        formula: member.formula,
        duration: member.duration || "3m",
        dateOfStart: member.dateOfStart.toISOString(),
        expirationDate: expDate,
        groupId: member.groupId,
        groupName: (await withGroupNames([member]))[0].groupNames,
        coachName: member.group?.coachName || null,
        status: "to_call",
        reinscriptionIntent: "none",
        callHistory: [],
        createdAt: now,
        updatedAt: now,
      };
    } else {
      // Check if it's a lead
      const lead = await prisma.swimLead.findUnique({
        where: { id: entityId },
      });
      if (lead) {
        const expDate = calculateSubscriptionExpiration(lead.createdAt, lead.duration).toISOString();
        existing = {
          id: lead.id,
          entityType: "lead",
          entityId: lead.id,
          fullName: lead.fullName,
          phone: lead.phone,
          email: lead.email,
          category: lead.category || "homme",
          level: lead.level || "beginner",
          formula: lead.formula || "G10",
          duration: lead.duration || "3m",
          dateOfStart: lead.createdAt.toISOString(),
          expirationDate: expDate,
          status: "to_call",
          reinscriptionIntent: "none",
          callHistory: [],
          createdAt: now,
          updatedAt: now,
        };
      }
    }
  }

  if (!existing) {
    return null;
  }

  const base = existing;
  let newStatus: SwimCallStatus = base.status;
  await updateCallRecords((current) => {
    // A copy: a retried save must not add this call to the same object a second time.
    const record = current[entityId] ?? structuredClone(base);
    // Determine new call status
    newStatus = record.status;
    if (outcome === "answered_reinscribed") {
      newStatus = "reinscribed";
    } else if (outcome === "answered_interested") {
      newStatus = "interested";
    } else if (outcome === "answered_callback") {
      newStatus = "callback_scheduled";
    } else if (outcome === "answered_declined") {
      newStatus = "declined";
    } else if (outcome === "no_answer" || outcome === "busy" || outcome === "invalid_number") {
      newStatus = "unreachable";
    }

    const callEntry: SwimCallEntry = {
      id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      callerName,
      callerEmail,
      outcome,
      observation: observation.trim(),
      reinscriptionIntent,
      callbackDate: callbackDate || null,
      calledAt: now,
    };

    record.status = newStatus;
    record.lastOutcome = outcome;
    record.lastObservation = observation.trim();
    record.lastCalledAt = now;
    record.callbackDate = callbackDate || null;
    record.reinscriptionIntent = reinscriptionIntent;
    if (proposedFormula) record.proposedFormula = proposedFormula;
    if (proposedDuration) record.proposedDuration = proposedDuration;
    if (proposedGroupId) record.proposedGroupId = proposedGroupId;
    record.updatedAt = now;
    record.callHistory = [callEntry, ...(record.callHistory || [])];

    current[entityId] = record;
    existing = record;
  });

  // Sync to SwimMember.notes if entity is a member
  if (existing.entityType === "member") {
    try {
      const member = await prisma.swimMember.findUnique({
        where: { id: entityId },
        select: { notes: true },
      });
      const dateFormatted = new Date().toLocaleDateString("en-GB");
      const noteLine = `[Call ${dateFormatted} by ${callerName} - ${outcome}]: ${observation.trim()}`;
      const updatedNotes = member?.notes ? `${member.notes}\n${noteLine}` : noteLine;

      await prisma.swimMember.update({
        where: { id: entityId },
        data: { notes: updatedNotes },
      });
    } catch (err) {
      logger.error("Failed to sync call observation to SwimMember.notes:", err);
    }
  }

  // Audit log
  await logAdminAction(
    userId ?? null,
    "SWIM_CALL_LOGGED",
    `SwimCall:${existing.fullName} (${existing.phone})`,
    JSON.stringify({
      outcome,
      status: newStatus,
      reinscriptionIntent,
      observation: observation.trim(),
    })
  );

  return existing;
}
