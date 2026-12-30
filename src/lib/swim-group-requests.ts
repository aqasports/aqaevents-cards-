/**
 * Rules for group change requests from the members app. A request never changes groups by itself:
 * staff apply it from the swimmer page (price check), then the request is marked approved.
 */
import { calculateGroupRemainingPlaces } from "@/lib/swim-groups";
import { toMemberScheduleSlots } from "@/lib/swim-member-progress";
import type {
  MemberGroupOption,
  MemberGroupRequest,
  MemberGroupRequestKind,
  MemberGroupRequestStatus,
} from "@/lib/member-contract";

export type GroupRequestRuleError = "REQUEST_PENDING" | "GROUP_NOT_AVAILABLE" | "INVALID_REQUEST";

export interface GroupRequestDraft {
  kind: MemberGroupRequestKind;
  toGroupId: string;
  fromGroupId?: string | null;
}

/**
 * The group a move leaves: the one chosen, or the only current group when there is one.
 * Always null for "add".
 */
export function resolveFromGroupId(draft: GroupRequestDraft, currentGroupIds: string[]): string | null {
  if (draft.kind !== "move") return null;
  if (draft.fromGroupId) return draft.fromGroupId;
  return currentGroupIds.length === 1 ? currentGroupIds[0] : null;
}

/** Returns why the request cannot be sent, or null when it can. */
export function validateGroupRequest(params: {
  draft: GroupRequestDraft;
  currentGroupIds: string[];
  memberCategory: string;
  target: { id: string; active: boolean; category: string } | null;
  hasPendingRequest: boolean;
}): GroupRequestRuleError | null {
  const { draft, currentGroupIds, memberCategory, target } = params;
  if (params.hasPendingRequest) return "REQUEST_PENDING";
  if (!target || !target.active || target.category !== memberCategory) return "GROUP_NOT_AVAILABLE";
  if (currentGroupIds.includes(target.id)) return "GROUP_NOT_AVAILABLE";
  if (draft.kind === "move") {
    const from = resolveFromGroupId(draft, currentGroupIds);
    if (!from || !currentGroupIds.includes(from)) return "INVALID_REQUEST";
  }
  return null;
}

/** The groups the swimmer would have once the request is applied (used to pre-fill the ERP form). */
export function groupIdsAfterRequest(
  request: { kind: string; fromGroupId: string | null; toGroupId: string },
  currentGroupIds: string[]
): string[] {
  if (request.kind === "move" && request.fromGroupId && currentGroupIds.includes(request.fromGroupId)) {
    return currentGroupIds.map((id) => (id === request.fromGroupId ? request.toGroupId : id));
  }
  if (currentGroupIds.includes(request.toGroupId)) return [...currentGroupIds];
  return [...currentGroupIds, request.toGroupId];
}

/** True once staff saved a group change that fulfils the request. Required before "approved". */
export function isRequestApplied(
  request: { kind: string; fromGroupId: string | null; toGroupId: string },
  currentGroupIds: string[]
): boolean {
  if (!currentGroupIds.includes(request.toGroupId)) return false;
  if (request.kind === "move" && request.fromGroupId) return !currentGroupIds.includes(request.fromGroupId);
  return true;
}

export function toGroupOption(group: {
  id: string;
  name: string;
  level: string;
  schedule: string;
  capacity: number;
  _count: { swimmers: number };
}): MemberGroupOption {
  return {
    id: group.id,
    name: group.name,
    level: group.level,
    slots: toMemberScheduleSlots(group.schedule),
    placesLeft: calculateGroupRemainingPlaces(group.capacity, group._count.swimmers),
  };
}

const STATUSES: readonly string[] = ["pending", "approved", "rejected", "cancelled"];

export function toMemberGroupRequest(
  row: {
    id: string;
    kind: string;
    fromGroupId: string | null;
    toGroupId: string;
    status: string;
    note: string | null;
    decisionNote: string | null;
    createdAt: Date;
    decidedAt: Date | null;
    toGroup: { name: string };
  },
  groupNameById: Map<string, string>
): MemberGroupRequest {
  return {
    id: row.id,
    kind: row.kind === "add" ? "add" : "move",
    toGroupId: row.toGroupId,
    fromGroupName: row.fromGroupId ? groupNameById.get(row.fromGroupId) ?? null : null,
    toGroupName: row.toGroup.name,
    status: (STATUSES.includes(row.status) ? row.status : "pending") as MemberGroupRequestStatus,
    note: row.note,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
  };
}
