import { createHash } from "crypto";
import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";
import { z } from "zod";
import { CUSTOMER_SEGMENTS, PROPOSABLE_LEAD_STATUSES } from "@/lib/ai-actions";
import { logAdminAction } from "@/lib/audit";
import { getClientBalance } from "@/lib/balance";
import { prisma } from "@/lib/prisma";
import { formulaToLevels } from "@/lib/swim-billing";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { isSwimAction, SWIM_ACTIONS, swimAction, swimBatchSchema, type SwimBatch } from "./swim-actions";
import { ToolInputError } from "./tables";

const MAX_WAITING = 50;

interface Proposal {
  actionType: string;
  targetEntityId: string;
  // Written here from the records, not by the AI, so the approver reads what will really happen.
  summary: string;
  payload: Record<string, unknown>;
}

/** Puts a change in the approval queue. Nothing else in the ERP is written until a super admin approves it. */
async function propose(app: string, reason: string, { actionType, targetEntityId, summary, payload }: Proposal) {
  const tag = `[${app}] `;
  const [same, waiting] = await Promise.all([
    prisma.aiActionQueue.findFirst({ where: { actionType, targetEntityId, status: "pending" }, select: { id: true } }),
    prisma.aiActionQueue.count({ where: { status: "pending", reasoning: { startsWith: tag } } }),
  ]);
  if (same) throw new ToolInputError(`The same kind of change is already waiting for this record (proposal ${same.id}).`);
  if (waiting >= MAX_WAITING) throw new ToolInputError(`${waiting} proposals are already waiting. Ask for them to be reviewed first.`);

  const item = await prisma.aiActionQueue.create({
    data: { actionType, targetEntityId, proposedPayload: JSON.stringify({ summary, ...payload }), reasoning: tag + reason, status: "pending" },
  });
  await logAdminAction(null, "MCP_PROPOSE", `${actionType} (Queue ID: ${item.id})`, `App: ${app}`);
  return { proposalId: item.id, status: "pending", summary, next: "A super admin must approve it on the AI Proposals page. Nothing has changed yet." };
}

async function activeClient(clientId: string) {
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { fullName: true, archived: true, customerSegment: true } });
  if (!client) throw new ToolInputError("No client has this id. Use find_person first.");
  if (client.archived) throw new ToolInputError(`${client.fullName} is archived.`);
  return client;
}

export async function proposeCredits(app: string, input: { clientId: string; credits: number; description: string; reason: string }) {
  const { clientId, credits, description } = input;
  const [client, balance] = await Promise.all([activeClient(clientId), getClientBalance(clientId)]);
  return propose(app, input.reason, {
    actionType: "PROVISION_CREDITS",
    targetEntityId: clientId,
    summary: `Add ${credits} free credits to ${client.fullName} (balance was ${balance} when proposed). No invoice is created.`,
    payload: { clientId, amount: credits, description },
  });
}

export async function proposeSegment(app: string, input: { clientId: string; segment: (typeof CUSTOMER_SEGMENTS)[number]; reason: string }) {
  const { clientId, segment } = input;
  const client = await activeClient(clientId);
  if (client.customerSegment === segment) throw new ToolInputError(`${client.fullName} is already ${segment}.`);
  return propose(app, input.reason, {
    actionType: "UPDATE_CLIENT_SEGMENT",
    targetEntityId: clientId,
    summary: `Change the segment of ${client.fullName} from ${client.customerSegment} to ${segment}.`,
    payload: { clientId, customerSegment: segment },
  });
}

export async function proposeLeadStatus(app: string, input: { leadId: string; status: (typeof PROPOSABLE_LEAD_STATUSES)[number]; reason: string }) {
  const { leadId, status } = input;
  const lead = await prisma.swimLead.findUnique({ where: { id: leadId }, select: { fullName: true, status: true } });
  if (!lead) throw new ToolInputError("No lead has this id. Use find_person first.");
  if (lead.status === status) throw new ToolInputError(`This lead is already ${status}.`);
  if (lead.status === "confirmed") throw new ToolInputError("This lead already became a swimmer.");
  return propose(app, input.reason, {
    actionType: "UPDATE_LEAD_STATUS",
    targetEntityId: leadId,
    summary: `Change the swim request of ${lead.fullName} from ${lead.status} to ${status}.`,
    payload: { leadId, status, fromStatus: lead.status },
  });
}

export async function proposeGroupMove(app: string, input: { memberId: string; toGroupId: string; reason: string }) {
  const { memberId, toGroupId } = input;
  const [member, group] = await Promise.all([
    prisma.swimMember.findUnique({ where: { id: memberId }, select: { fullName: true, swimId: true, category: true, groupId: true, notes: true, formula: true, priceDA: true } }),
    prisma.swimGroup.findUnique({ where: { id: toGroupId }, select: { name: true, category: true, active: true } }),
  ]);
  if (!member) throw new ToolInputError("No swimmer has this id. Use find_person first.");
  if (!group) throw new ToolInputError("No group has this id. Use swim_groups first.");
  if (!group.active) throw new ToolInputError(`${group.name} is archived.`);
  if (group.category !== member.category) throw new ToolInputError(`${group.name} is for ${group.category}, the swimmer is in ${member.category}.`);

  const fromGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
  if (fromGroupIds.includes(toGroupId)) throw new ToolInputError(`${member.fullName} is already in ${group.name}.`);
  const from = await prisma.swimGroup.findMany({ where: { id: { in: fromGroupIds } }, select: { name: true } });
  // Same rule as the group page: a free slot in the formula adds the group, otherwise it replaces the only one.
  const adds = from.length > 0 && from.length < (formulaToLevels(member.formula).length || 1);
  if (!adds && from.length > 1) throw new ToolInputError(`${member.fullName} is in ${from.length} groups with no free slot. Staff must choose on the swimmer page.`);

  const names = from.map((g) => g.name).join(", ");
  const who = `${member.fullName} (${member.swimId})`;
  const move = adds ? `Add ${who} to ${group.name}, keeping ${names}.` : names ? `Move ${who} from ${names} to ${group.name}.` : `Put ${who} in ${group.name}.`;
  return propose(app, input.reason, {
    actionType: "MOVE_SWIMMER_GROUP",
    targetEntityId: memberId,
    summary: `${move} Now ${member.formula} at ${member.priceDA} DA: approving can change both the formula and the price. Refused if the group is full.${adds ? "" : " The swimmer has to confirm the new group."}`,
    payload: { memberId, toGroupId, fromGroupIds },
  });
}

/** Every action by name, or the exact input of one. */
export function listActions(name?: string) {
  if (!name) return Object.entries(SWIM_ACTIONS).map(([action, { about }]) => ({ action, about }));
  if (!isSwimAction(name)) throw new ToolInputError(`There is no action "${name}". Call list_actions with no name to see them all.`);
  const { about, warning, input } = swimAction(name);
  return { action: name, about, warning, input: toJsonSchemaCompat(z.object({ item: input })).properties };
}

export async function proposeChange(app: string, input: { action: string; items: string[]; reason: string }) {
  const { action: name } = input;
  if (!isSwimAction(name)) throw new ToolInputError(`There is no action "${name}". Call list_actions first.`);
  const action = swimAction(name);

  const keys = new Set<string>();
  const checked = await Promise.all(
    input.items.map(async (raw, index) => {
      const at = input.items.length > 1 ? `Item ${index + 1}: ` : "";
      let item: unknown;
      try {
        item = JSON.parse(raw);
      } catch {
        throw new ToolInputError(`${at}this is not a JSON object.`);
      }
      const parsed = action.input.safeParse(item);
      if (!parsed.success) throw new ToolInputError(`${at}${parsed.error.issues.map((i) => `${i.path.join(".") || "item"}: ${i.message}`).join("; ")}. See list_actions.`);
      try {
        const { key, summary, before } = await action.describe(parsed.data);
        if (keys.has(key)) throw new ToolInputError("another item already changes the same record. Propose it separately, once the first is done.");
        keys.add(key);
        return { summary, input: item, before };
      } catch (err) {
        throw err instanceof ToolInputError ? new ToolInputError(at + err.message) : err;
      }
    })
  );

  const label = name.replaceAll("_", " ");
  const proposal = await propose(app, input.reason, {
    actionType: name,
    // The same list sent twice is refused, a different one is not.
    targetEntityId: createHash("sha256").update(JSON.stringify(checked.map((c) => c.input))).digest("hex").slice(0, 32),
    summary: checked.length === 1 ? checked[0].summary : `${checked.length} changes: ${label}.`,
    payload: { warning: action.warning, items: checked } satisfies Omit<SwimBatch, "summary">,
  });
  return { ...proposal, warning: action.warning, changes: checked.map((c) => c.summary) };
}

/** Which changes of a list were made, and why the others were not. */
function outcomeOf(payload: unknown) {
  const batch = swimBatchSchema.safeParse(payload);
  if (!batch.success || !batch.data.items.some((i) => i.result)) return undefined;
  const { items } = batch.data;
  return {
    done: items.filter((i) => i.result?.status === "done").length,
    total: items.length,
    notDone: items.filter((i) => i.result?.status !== "done").map((i) => `${i.summary} ${i.result ? `${i.result.status}: ${i.result.error}` : "not started"}`),
  };
}

export async function listProposals(status?: string) {
  const rows = await prisma.aiActionQueue.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: MAX_WAITING,
    select: { id: true, actionType: true, status: true, reasoning: true, proposedPayload: true, createdAt: true, reviewedAt: true, executedAt: true },
  });
  // Other proposals can hold an email, a phone or a message in their payload and text: only those made here are shown in words.
  return rows.map(({ proposedPayload, reasoning, ...row }) => {
    let summary: unknown = null;
    let outcome: ReturnType<typeof outcomeOf>;
    try {
      const payload = JSON.parse(proposedPayload);
      summary = payload?.summary ?? null;
      outcome = outcomeOf(payload);
    } catch {
      // An unreadable payload has no summary to show.
    }
    return { ...row, summary, outcome, reasoning: summary ? reasoning : null };
  });
}
