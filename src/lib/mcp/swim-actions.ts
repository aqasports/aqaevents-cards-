import { createHash } from "crypto";
import { z } from "zod";
import { isSqlite, prisma } from "@/lib/prisma";
import { APNEA_PACK_SESSIONS, getApneaExtrasPrice, getApneaPackPrice, validateApneaRecordValue } from "@/lib/swim-apnea";
import { swimPriceFor } from "@/lib/swim-billing";
import { getStoredCallRecords } from "@/lib/swim-calls-server";
import { groupIdsAfterRequest } from "@/lib/swim-group-requests";
import { decodeMemberGroupIds, parseScheduleSlots, renewablePriceDA, SWIM_GROUP_DEFAULT_CAPACITIES, SWIM_LEVELS } from "@/lib/swim-groups";
import { listHonorNominationsForAdmin } from "@/lib/swim-honors";
import { assessmentInputSchema } from "@/lib/swim-kids-physical";
import { getKidsPhysicalProfile } from "@/lib/swim-kids-physical-server";
import { parseSwimLeadNotes } from "@/lib/swim-lead-details";
import { ownTitle, postHeadline, staffPostTextSchema } from "@/lib/feed";
import { parsePerksFromNotes } from "@/lib/swim-perks";
import { calculateSwimPrice, resolveMultiGroupFormula } from "@/lib/swim-pricing";
import { AQA_SUIVI_BADGES } from "@/lib/swim-skills";
import { computeSubscriptionEnd, getEffectiveSubscriptionStart, planRenewal, upgradeLevels } from "@/lib/swim-subscription";
import { ToolInputError } from "./tables";

/**
 * The swimming changes an AI app may propose. Nothing here writes: `describe` checks one change against the
 * records and words it. It runs when proposed and again on approval, where `before` must still be the same.
 * The writing is in swim-runners.ts, next to the approval route, so the AI address never holds it.
 */
interface Plan<A> {
  /** One proposal cannot hold two changes with the same key. */
  key: string;
  summary: string;
  /** What the change was decided on. Kept in the queue: no phone, email or notes in here. */
  before: unknown;
  /** What the runner needs. Rebuilt on approval, never read from the queue. */
  args: A;
}

const action = <S extends z.ZodTypeAny, A>(definition: {
  about: string;
  /** Shown to the approver: what cannot be taken back, or is easy to miss. */
  warning?: string;
  input: S;
  describe: (input: z.infer<S>) => Promise<Plan<A>>;
}) => definition;

const stop = (message: string): never => {
  throw new ToolInputError(message);
};
const id = z.string().min(1).max(100);
const text = (max: number) => z.string().trim().min(1).max(max);
const day = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toJSON()?.startsWith(v), "Use a real date such as 2026-10-01")
  .describe("A date such as 2026-10-01");
const category = z.enum(["homme", "femme", "enfants", "apnea"]);
const groupLevel = z.enum(["G10", "MAX5", "indiv"]);
const duration = z.enum(["1m", "3m", "6m", "9m"]);
const frequency = z.enum(["1x", "2x", "3x"]);
const decision = z.enum(["approved", "rejected"]);
const schedule = text(120).describe('French day and 24 h time, then the pool: "Samedi 18:30 + Mercredi 18:30 · Azal"');
const groupIds = z.array(id).min(1).max(3);

const dayOf = (date: Date | null | undefined) => date?.toISOString().slice(0, 10) ?? "none";
const da = (amount: number) => `${amount} DA`;
const list = (items: string[]) => items.join(", ") || "none";
const sameText = (value: string) => (isSqlite ? { equals: value } : { equals: value, mode: "insensitive" as const });
/** Notices that a private text changed, without copying it into the queue. */
const mark = (value: string | null | undefined) => (value ? createHash("sha256").update(value).digest("hex").slice(0, 12) : null);

function checkSchedule(value: string) {
  const slots = parseScheduleSlots(value);
  if (!slots.every((s) => s.day && s.time && s.location)) stop(`The schedule "${value}" is not readable. Write it like "Samedi 18:30 + Mercredi 18:30 · Azal".`);
}

/** Swimmers per group, second and third groups included. */
export async function enrolledByGroup() {
  const members = await prisma.swimMember.findMany({ where: { groupId: { not: null } }, select: { groupId: true, notes: true } });
  const enrolled = new Map<string, number>();
  for (const m of members) {
    for (const groupId of decodeMemberGroupIds(m.notes, m.groupId)) enrolled.set(groupId, (enrolled.get(groupId) ?? 0) + 1);
  }
  return enrolled;
}

async function findGroup(groupId: string) {
  const group = await prisma.swimGroup.findUnique({ where: { id: groupId } });
  return group ?? stop(`No group has the id "${groupId}". Use swim_groups first.`);
}

async function findSwimmer(memberId: string) {
  const member = await prisma.swimMember.findUnique({ where: { id: memberId }, include: { payments: true, card: { select: { id: true } } } });
  if (!member) return stop(`No swimmer has the id "${memberId}". Use find_person first.`);
  return { ...member, who: `${member.fullName} (${member.swimId})`, groupIds: decodeMemberGroupIds(member.notes, member.groupId) };
}

async function activeCoach(coachId: string) {
  const coach = await prisma.coach.findUnique({ where: { id: coachId }, select: { id: true, name: true, active: true } });
  if (!coach?.active) return stop(`No active coach has the id "${coachId}". Read the coach table first.`);
  return coach;
}

/** The groups in the order asked. The admin pages do not all check places and category, so it is done here. */
async function checkGroups(wanted: string[], held: string[], swimmerCategory: string) {
  const ids = [...new Set(wanted)];
  const [found, enrolled] = await Promise.all([prisma.swimGroup.findMany({ where: { id: { in: ids } } }), enrolledByGroup()]);
  return ids.map((groupId) => {
    const group = found.find((g) => g.id === groupId) ?? stop(`No group has the id "${groupId}". Use swim_groups first.`);
    if (!held.includes(groupId)) {
      if (!group.active) stop(`${group.name} is archived.`);
      if (group.category !== swimmerCategory) stop(`${group.name} is for ${group.category}, the swimmer is in ${swimmerCategory}.`);
      if ((enrolled.get(groupId) ?? 0) >= group.capacity) stop(`${group.name} is full (${group.capacity} places).`);
    }
    return group;
  });
}

/** Same rule as the swimmer page: archived groups do not count while an active one is held. */
function tariff(groups: { level: string; active: boolean }[], swimmerCategory: string, months: string | null) {
  const active = groups.filter((g) => g.active);
  const levels = (active.length ? active : groups).map((g) => g.level);
  return {
    formula: resolveMultiGroupFormula(levels).formula,
    priceDA: calculateSwimPrice({ category: swimmerCategory, groupTypes: levels, duration: months || "3m" }),
  };
}

type Swimmer = Awaited<ReturnType<typeof findSwimmer>>;
const billing = (m: Swimmer) => ({ groupIds: m.groupIds, formula: m.formula, duration: m.duration, priceDA: m.priceDA, category: m.category });

const groupNames = async (ids: string[]) =>
  list((await prisma.swimGroup.findMany({ where: { id: { in: ids } }, select: { name: true } })).map((g) => g.name));

const changes = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  Object.entries(after)
    .filter(([field, value]) => value !== undefined && value !== before[field])
    .map(([field, value]) => `${field}: ${before[field] ?? "none"} -> ${value}`);

async function findNews(postId: string) {
  const post = await prisma.swimNewsPost.findUnique({ where: { id: postId } });
  if (!post) return stop(`No news post has the id "${postId}". Read the swimNewsPost table first.`);
  const { title, body, titleAr, bodyAr, pinned } = post;
  return { ...post, content: { title: ownTitle(title, body), body, titleAr: ownTitle(titleAr, bodyAr), bodyAr, pinned } };
}

/** Agents write text only. Without a title, notifications use the first line of the text. */
const newsText = staffPostTextSchema.extend({ body: z.string().trim().min(1).max(4000) }).strict();
const newsName = (post: { title: string | null; body: string }) => post.title ?? postHeadline(post.body, []).title;

async function audienceOf(post: { audience: string; audienceValue?: string | null }) {
  if (post.audience === "all") return "every group and coach";
  return post.audience === "group" ? `the group ${(await findGroup(post.audienceValue ?? "")).name}` : `the category ${post.audienceValue}`;
}

async function findCallRecord(entityId: string) {
  const record = (await getStoredCallRecords())[entityId];
  return record ?? stop("This person has no call record yet. Use log_call.");
}

/** The form fills what is left out with a normal result. Here it must be given: nobody may invent a child's health result. */
const observed = assessmentInputSchema.omit({ id: true });
const assessment = z.strictObject({
  ...(Object.fromEntries(Object.entries(observed.shape).map(([field, type]) => [field, type instanceof z.ZodDefault ? type.removeDefault() : type])) as unknown as typeof observed.shape),
  publishedToPortal: z.boolean(),
});

export const SWIM_ACTIONS = {
  // ── Groups ────────────────────────────────────────────────────────────────
  set_group_coaches: action({
    about: "Link a group to its lead coach, and its assistants. Leave assistantCoachIds out to keep the present ones.",
    input: z.strictObject({ groupId: id, leadCoachId: id, assistantCoachIds: z.array(id).max(5).optional() }),
    describe: async ({ groupId, leadCoachId, assistantCoachIds }) => {
      const [group, lead, staff] = await Promise.all([
        findGroup(groupId),
        activeCoach(leadCoachId),
        prisma.swimGroupStaff.findMany({ where: { groupId, endsOn: null }, orderBy: { coachId: "asc" }, select: { coachId: true, role: true, coach: { select: { name: true } } } }),
      ]);
      if (!group.active) stop(`${group.name} is archived.`);
      const leads = staff.filter((s) => s.role === "lead");
      const present = staff.filter((s) => s.role !== "lead");
      const wanted = [...new Set(assistantCoachIds ?? present.map((s) => s.coachId))].filter((c) => c !== leadCoachId).sort();
      const assistants = await Promise.all(wanted.map((c) => present.find((s) => s.coachId === c)?.coach ?? activeCoach(c)));
      if (leads.length === 1 && leads[0].coachId === leadCoachId && group.coachName === lead.name && wanted.join() === present.map((s) => s.coachId).join()) {
        stop(`${group.name} already has these coaches.`);
      }
      const was = leads.length ? list(leads.map((s) => s.coach.name)) : `none linked${group.coachName ? `, only the name ${group.coachName} was written` : ""}`;
      return {
        key: groupId,
        summary: `${group.name}: lead coach ${lead.name} (was: ${was}). Assistants: ${list(assistants.map((a) => a.name))} (was: ${list(present.map((s) => s.coach.name))}).`,
        before: { coachName: group.coachName, staff: staff.map((s) => [s.coachId, s.role]) },
        args: { groupId, leadCoachId, assistantCoachIds: wanted },
      };
    },
  }),
  create_group: action({
    about: "Create a swim group, with its lead coach if known.",
    input: z.strictObject({ name: text(80), category, level: groupLevel, schedule, capacity: z.number().int().min(1).max(60).optional(), leadCoachId: id.optional() }),
    describe: async (input) => {
      checkSchedule(input.schedule);
      const [taken, coach] = await Promise.all([
        prisma.swimGroup.findFirst({ where: { active: true, name: sameText(input.name) }, select: { id: true } }),
        input.leadCoachId ? activeCoach(input.leadCoachId) : null,
      ]);
      if (taken) stop(`An active group is already named ${input.name}.`);
      const capacity = input.capacity ?? SWIM_GROUP_DEFAULT_CAPACITIES[input.level];
      return {
        key: input.name.toLowerCase(),
        summary: `Create the group ${input.name}: ${input.category}, ${input.level}, ${input.schedule}, ${capacity} places, lead coach ${coach?.name ?? "none"}.`,
        before: null,
        args: { ...input, capacity, coachName: coach?.name ?? null },
      };
    },
  }),
  edit_group: action({
    about: "Change a group's name, schedule or places, or archive it (active false) and bring it back. Category and level only while it has no swimmer. For the coach use set_group_coaches.",
    input: z.strictObject({ groupId: id, name: text(80).optional(), schedule: schedule.optional(), capacity: z.number().int().min(1).max(60).optional(), category: category.optional(), level: groupLevel.optional(), active: z.boolean().optional() }),
    describe: async ({ groupId, ...fields }) => {
      if (fields.schedule) checkSchedule(fields.schedule);
      const [group, enrolled] = await Promise.all([findGroup(groupId), enrolledByGroup()]);
      const count = enrolled.get(groupId) ?? 0;
      const before = { name: group.name, schedule: group.schedule, capacity: group.capacity, category: group.category, level: group.level, active: group.active };
      const changed = changes(before, fields);
      if (!changed.length) stop(`Nothing would change on ${group.name}.`);
      if (fields.capacity !== undefined && fields.capacity < count) stop(`${group.name} has ${count} swimmers: ${fields.capacity} places are not enough.`);
      if (count && ((fields.category ?? group.category) !== group.category || (fields.level ?? group.level) !== group.level)) {
        stop(`${group.name} has ${count} swimmers. Its category and level set their price, so staff must change them.`);
      }
      return { key: groupId, summary: `${group.name}: ${changed.join("; ")}. ${count} swimmers in it.`, before, args: { groupId, fields } };
    },
  }),

  // ── Swimmers ──────────────────────────────────────────────────────────────
  add_swimmer: action({
    about: "Create a swimmer, in up to 3 groups. The price comes from the official tariff. Record the payment separately.",
    input: z.strictObject({
      fullName: text(120), phone: text(30), category, level: z.enum(SWIM_LEVELS).describe("new_aqa: first time at AQA. old_aqa: was a member before."),
      email: z.string().email().max(200).optional(), whatsapp: text(30).optional(), coachMessage: text(500).optional(),
      dateOfStart: day, groupIds: groupIds.optional(), duration: duration.optional().describe("Needed with groupIds."),
    }),
    describe: async ({ groupIds: wanted, duration: months, ...swimmer }) => {
      if (Boolean(wanted) !== Boolean(months)) stop("Give groupIds and duration together, or neither.");
      const [same, groups] = await Promise.all([
        prisma.swimMember.findFirst({ where: { fullName: sameText(swimmer.fullName), phone: swimmer.phone }, select: { swimId: true } }),
        wanted ? checkGroups(wanted, [], swimmer.category) : [],
      ]);
      if (same) stop(`${swimmer.fullName} already exists with this phone number (${same.swimId}).`);
      const price = groups.length ? tariff(groups, swimmer.category, months!) : null;
      return {
        key: `${swimmer.fullName}|${swimmer.phone}`.toLowerCase(),
        summary: `Create the swimmer ${swimmer.fullName} (${swimmer.category}, ${swimmer.level}), starting ${swimmer.dateOfStart}. ${price ? `Groups: ${list(groups.map((g) => g.name))}. ${price.formula}, ${months}, ${da(price.priceDA)}, not paid.` : "No group and no price yet."}`,
        before: null,
        args: { swimmer, groups: groups.length ? { groupIds: groups.map((g) => g.id), duration: months } : null },
      };
    },
  }),
  edit_swimmer: action({
    about: "Change a swimmer's name, contact, level or message from the coach. Category only while in no group. For groups and dates use the other actions.",
    input: z.strictObject({ memberId: id, fullName: text(120).optional(), phone: text(30).optional(), email: z.string().email().max(200).optional(), whatsapp: text(30).optional(), level: z.enum(SWIM_LEVELS).optional(), category: category.optional(), coachMessage: text(500).optional() }),
    describe: async ({ memberId, ...fields }) => {
      const member = await findSwimmer(memberId);
      const shown = changes({ fullName: member.fullName, level: member.level, category: member.category }, { fullName: fields.fullName, level: fields.level, category: fields.category });
      // The summary goes back to the AI app, so contacts are only named. The approver sees them in the details.
      const hidden = (["phone", "email", "coachMessage", "whatsapp"] as const).filter((f) => fields[f] !== undefined && (f === "whatsapp" || fields[f] !== member[f]));
      if (!shown.length && !hidden.length) stop(`Nothing would change on ${member.who}.`);
      if (fields.category && fields.category !== member.category && member.groupIds.length) stop(`${member.who} is in a group. The category can only change without one.`);
      return {
        key: memberId,
        summary: `${member.who}: ${[...shown, ...hidden.map((f) => `new ${f}`)].join("; ")}.`,
        before: { fullName: member.fullName, level: member.level, category: member.category, groupIds: member.groupIds, contact: mark([member.phone, member.email, member.coachMessage, member.notes].join("|")) },
        args: { memberId, fields },
      };
    },
  }),
  set_swimmer_groups: action({
    about: "Choose all the groups of a swimmer (1 to 3), replacing the present ones, and the duration if it changes.",
    warning: "The formula and the price become the official tariff of these groups, even if a special price was agreed.",
    input: z.strictObject({ memberId: id, groupIds, duration: duration.optional() }),
    describe: async ({ memberId, groupIds: wanted, duration: months }) => {
      const member = await findSwimmer(memberId);
      const groups = await checkGroups(wanted, member.groupIds, member.category);
      const ids = groups.map((g) => g.id);
      if ([...ids].sort().join() === [...member.groupIds].sort().join() && (!months || months === member.duration)) stop(`${member.who} already has these groups.`);
      const next = tariff(groups, member.category, months ?? member.duration);
      return {
        key: memberId,
        summary: `${member.who}: groups ${await groupNames(member.groupIds)} -> ${list(groups.map((g) => g.name))}. ${member.formula || "No formula"} ${da(member.priceDA)} -> ${next.formula} ${da(next.priceDA)}${months && months !== member.duration ? `, ${member.duration ?? "no duration"} -> ${months}` : ""}.`,
        before: billing(member),
        args: { memberId, groupIds: ids, duration: months },
      };
    },
  }),
  remove_from_group: action({
    about: "Take a swimmer out of one group. With no group left, the swimmer waits for a new one and keeps the present price.",
    input: z.strictObject({ memberId: id, groupId: id }),
    describe: async ({ memberId, groupId }) => {
      const [member, group] = await Promise.all([findSwimmer(memberId), findGroup(groupId)]);
      if (!member.groupIds.includes(groupId)) stop(`${member.who} is not in ${group.name}.`);
      const others = await prisma.swimGroup.findMany({ where: { id: { in: member.groupIds.filter((g) => g !== groupId) } }, select: { id: true, name: true, level: true } });
      const rest = member.groupIds.flatMap((held) => others.filter((g) => g.id === held));
      const levels = rest.map((g) => g.level);
      const effect = rest.length
        ? `Keeps ${list(rest.map((g) => g.name))}. ${member.formula} ${da(member.priceDA)} -> ${resolveMultiGroupFormula(levels).formula} ${da(calculateSwimPrice({ category: member.category, groupTypes: levels, duration: member.duration || "3m" }))}.`
        : `No group left. The price stays ${da(member.priceDA)}.`;
      return { key: memberId, summary: `Take ${member.who} out of ${group.name}. ${effect}`, before: billing(member), args: { memberId, groupId } };
    },
  }),
  set_subscription_dates: action({
    about: "Correct the start of a swimmer's subscription. The end is calculated, unless given.",
    input: z.strictObject({ memberId: id, subscriptionStart: day, subscriptionEnd: day.optional() }),
    describe: async ({ memberId, subscriptionStart, subscriptionEnd }) => {
      const member = await findSwimmer(memberId);
      const start = getEffectiveSubscriptionStart(new Date(subscriptionStart));
      const end = subscriptionEnd ? new Date(subscriptionEnd) : computeSubscriptionEnd(start, member.duration, undefined, member.formula);
      if (end <= start) stop("The subscription would end before it starts.");
      return {
        key: memberId,
        summary: `${member.who}: subscription ${dayOf(member.subscriptionStart)} to ${dayOf(member.subscriptionEnd)} -> ${dayOf(start)} to ${dayOf(end)}.`,
        before: { start: member.subscriptionStart, end: member.subscriptionEnd, duration: member.duration, formula: member.formula },
        args: { memberId, subscriptionStart, subscriptionEnd },
      };
    },
  }),
  renew_subscription: action({
    about: "Renew a swimmer for a new term. Give groupId only to change group. The payment is recorded separately.",
    warning: "Starts a new billing term: what was paid before counts for the old one.",
    input: z.strictObject({ memberId: id, startDate: day, duration: duration.optional(), groupId: id.optional(), notes: text(300).optional() }),
    describe: async ({ memberId, startDate, duration: months, groupId, notes }) => {
      const member = await findSwimmer(memberId);
      const nextIds = !groupId || member.groupIds.includes(groupId) ? member.groupIds : [groupId];
      const groups = nextIds.length ? await checkGroups(nextIds, member.groupIds, member.category) : [];
      const term = months ?? member.duration ?? "3m";
      const start = new Date(startDate);
      const plan = planRenewal(member, { start, duration: term, formula: member.formula });
      if ("error" in plan) return stop(`${member.who}: ${plan.error}.`);
      const same = term === (member.duration || "3m") && nextIds.join() === member.groupIds.join();
      const priceDA = same && renewablePriceDA(member) > 0
        ? renewablePriceDA(member)
        : swimPriceFor({ category: member.category, levels: upgradeLevels({ formula: member.formula, groups }), duration: term, formula: member.formula });
      const begins = getEffectiveSubscriptionStart(start);
      const end = computeSubscriptionEnd(begins, term, undefined, member.formula);
      const keeps = plan.subscriptionStart.getTime() !== begins.getTime() ? ` Earlier months are unpaid, so the subscription keeps its start of ${dayOf(plan.subscriptionStart)}.` : "";
      return {
        key: memberId,
        summary: `Renew ${member.who} from ${startDate} to ${dayOf(end)}, ${term}. Groups ${await groupNames(member.groupIds)} -> ${list(groups.map((g) => g.name))}. Price ${da(member.priceDA)} -> ${da(priceDA)}.${keeps}`,
        before: { ...billing(member), start: member.subscriptionStart, end: member.subscriptionEnd, paid: member.payments.reduce((sum, p) => sum + p.amount, 0) },
        args: { memberId, startDate, duration: months, groupId, notes },
      };
    },
  }),

  // ── Inscription requests ──────────────────────────────────────────────────
  add_lead: action({
    about: "Record an inscription request, for example from a phone call.",
    input: z.strictObject({ fullName: text(120), phone: text(30), email: z.string().email().max(200).optional(), category, level: text(30).optional(), frequency: frequency.optional(), formula: text(40).optional(), duration: duration.optional(), preferredDays: text(200).optional(), city: text(80).optional(), goal: text(200).optional(), notes: text(500).optional() }),
    describe: async (input) => {
      const same = await prisma.swimLead.findFirst({ where: { fullName: sameText(input.fullName), phone: input.phone, status: { in: ["incomplete", "pending", "called"] } }, select: { id: true } });
      if (same) stop(`${input.fullName} already has an open request with this phone number (${same.id}).`);
      return {
        key: `${input.fullName}|${input.phone}`.toLowerCase(),
        summary: `Add an inscription request for ${input.fullName}: ${input.category}, ${input.formula ?? "G10"}, ${input.frequency ?? "1x"}, ${input.duration ?? "3m"}.`,
        before: null,
        args: input,
      };
    },
  }),
  edit_lead: action({
    about: "Change what an inscription request asks for. For its status use propose_lead_status.",
    input: z.strictObject({ leadId: id, category: category.optional(), level: text(30).optional(), frequency: frequency.optional(), formula: text(40).optional(), duration: duration.optional() }),
    describe: async ({ leadId, ...fields }) => {
      const lead = (await prisma.swimLead.findUnique({ where: { id: leadId } })) ?? stop("No lead has this id. Use find_person first.");
      if (lead.status === "confirmed") stop(`${lead.fullName} already became a swimmer.`);
      const before = { category: lead.category, level: lead.level, frequency: lead.frequency, formula: lead.formula, duration: lead.duration };
      const changed = changes(before, fields);
      if (!changed.length) stop("Nothing would change on this request.");
      return { key: leadId, summary: `Request of ${lead.fullName}: ${changed.join("; ")}.`, before: { ...before, status: lead.status }, args: { leadId, fields } };
    },
  }),
  confirm_lead: action({
    about: "Turn an inscription request into a swimmer in 1 to 3 groups, at the official tariff.",
    warning: "Creates a swimmer, or updates the one the request names. The request itself was typed by the public.",
    input: z.strictObject({ leadId: id, groupIds, coachMessage: text(500).optional(), issueCard: z.boolean().optional() }),
    describe: async ({ leadId, groupIds: wanted, coachMessage, issueCard }) => {
      const lead = (await prisma.swimLead.findUnique({ where: { id: leadId } })) ?? stop("No lead has this id. Use find_person first.");
      if (lead.status === "confirmed") stop(`${lead.fullName} already became a swimmer.`);
      const months = lead.duration || "3m";
      if (!duration.safeParse(months).success) stop(`This request asks for "${months}", which is not a swim duration. Use edit_lead first.`);
      // Same search as the leads page, so the approver sees which swimmer would be changed.
      const { memberId, personalId } = parseSwimLeadNotes(lead.notes).demographics;
      const existing =
        (memberId && (await prisma.swimMember.findUnique({ where: { id: memberId } }))) ||
        (personalId && (await prisma.swimMember.findFirst({ where: { swimId: sameText(personalId.trim().toUpperCase()) } }))) ||
        null;
      const swimmerCategory = lead.category || "homme";
      if (existing && existing.category !== swimmerCategory) stop(`The request is for ${swimmerCategory}, but names ${existing.fullName} (${existing.swimId}), in ${existing.category}. Staff must check it.`);
      const held = existing ? decodeMemberGroupIds(existing.notes, existing.groupId) : [];
      const groups = await checkGroups(wanted, held, swimmerCategory);
      const levels = groups.map((g) => g.level);
      const priceDA = calculateSwimPrice({ category: swimmerCategory, groupTypes: levels, duration: months });
      return {
        key: leadId,
        summary: `${existing ? `Request of ${lead.fullName}: UPDATE the existing swimmer ${existing.fullName} (${existing.swimId})` : `Create the swimmer ${lead.fullName}`} in ${list(groups.map((g) => g.name))}. ${resolveMultiGroupFormula(levels).formula}, ${months}, ${da(priceDA)}.${existing ? ` Was: ${await groupNames(held)}, ${existing.formula}, ${existing.duration ?? "no duration"}, ${da(existing.priceDA)}. The subscription dates stay.` : ""}${issueCard ? " Issue a card." : ""}`,
        before: { status: lead.status, category: lead.category, duration: lead.duration, existing: existing && [existing.id, existing.groupId, existing.priceDA, mark(existing.notes)] },
        args: { leadId, groupIds: groups.map((g) => g.id), coachMessage, issueCard: issueCard ?? false },
      };
    },
  }),

  // ── Coaches ───────────────────────────────────────────────────────────────
  decide_absence: action({
    about: "Approve or reject a coach's absence request.",
    input: z.strictObject({ absenceId: id, decision }),
    describe: async ({ absenceId, decision: status }) => {
      const absence = (await prisma.swimCoachAbsence.findUnique({ where: { id: absenceId }, include: { coach: { select: { name: true } } } })) ?? stop("No absence has this id.");
      if (absence.status !== "pending") stop(`This absence is already ${absence.status}.`);
      return {
        key: absenceId,
        summary: `Absence of ${absence.coach.name}, ${dayOf(absence.startsAt)} to ${dayOf(absence.endsAt)}: ${status}.`,
        before: { status: absence.status, startsAt: absence.startsAt, endsAt: absence.endsAt },
        args: { absenceId, status },
      };
    },
  }),
  set_replacement: action({
    about: "Name a substitute coach for one session, or ask one first (mode ask).",
    warning: "The substitute gets a notification at once.",
    input: z.strictObject({ sessionId: id, substituteCoachId: id, mode: z.enum(["assign", "ask"]), absenceId: id.optional(), note: text(300).optional() }),
    describe: async ({ sessionId, substituteCoachId, mode, absenceId, note }) => {
      const [session, coach, live] = await Promise.all([
        prisma.swimSession.findUnique({ where: { id: sessionId }, include: { group: { select: { name: true } } } }),
        activeCoach(substituteCoachId),
        prisma.swimReplacement.findMany({ where: { sessionId, status: { in: ["proposed", "accepted", "assigned"] } }, orderBy: { id: "asc" }, select: { id: true, status: true } }),
      ]);
      if (!session) return stop("No session has this id.");
      if (session.status !== "scheduled" || dayOf(session.sessionDate) < dayOf(new Date())) stop("This session is over or cancelled.");
      if ((session.actualCoachId ?? session.plannedCoachId) === substituteCoachId) stop(`${coach.name} already has this session.`);
      if (absenceId && !(await prisma.swimCoachAbsence.findUnique({ where: { id: absenceId }, select: { id: true } }))) stop("No absence has this id.");
      return {
        key: sessionId,
        summary: `${session.group.name}, ${dayOf(session.sessionDate)} at ${session.startTime}: ${mode === "assign" ? `${coach.name} replaces the coach` : `ask ${coach.name} to replace the coach`}.${live.length ? ` Cancels ${live.length} earlier replacement.` : ""}`,
        before: { planned: session.plannedCoachId, actual: session.actualCoachId, live },
        args: { sessionId, substituteCoachId, absenceId, note, status: mode === "assign" ? ("assigned" as const) : ("proposed" as const) },
      };
    },
  }),
  decide_group_request: action({
    about: "Answer a swimmer's request to move group or add one. Approving also changes the swimmer's groups.",
    warning: "The swimmer gets a notification with the answer and the note. Approving sets the price to the official tariff.",
    input: z.strictObject({ requestId: id, decision, note: text(500).optional().describe("Shown to the swimmer.") }),
    describe: async ({ requestId, decision: answer, note }) => {
      const request = (await prisma.swimGroupChangeRequest.findUnique({ where: { id: requestId } })) ?? stop("No request has this id.");
      if (request.status !== "pending") stop(`This request is already ${request.status}.`);
      const member = await findSwimmer(request.memberId);
      const nextIds = groupIdsAfterRequest(request, member.groupIds);
      const names = `${await groupNames(member.groupIds)} -> ${await groupNames(nextIds)}`;
      let effect = `Request of ${member.who} (${names}): rejected. Nothing changes.`;
      const applies = answer === "approved" && nextIds.join() !== member.groupIds.join();
      if (answer === "approved") {
        const next = tariff(await checkGroups(nextIds, member.groupIds, member.category), member.category, member.duration);
        effect = `Request of ${member.who} approved: ${names}. ${applies ? `${member.formula} ${da(member.priceDA)} -> ${next.formula} ${da(next.priceDA)}` : "The groups are already changed"}.`;
      }
      return { key: request.memberId, summary: effect, before: { status: request.status, ...billing(member) }, args: { requestId, decision: answer, note, memberId: member.id, groupIds: applies ? nextIds : null } };
    },
  }),

  // ── Follow-up, badges, perks ──────────────────────────────────────────────
  award_badge: action({
    about: "Give a swimmer a progress badge.",
    input: z.strictObject({ memberId: id, badgeKey: z.enum(AQA_SUIVI_BADGES.map((b) => b.key) as [string, ...string[]]), notes: text(300).optional() }),
    describe: async ({ memberId, badgeKey, notes }) => {
      const member = await findSwimmer(memberId);
      return { key: memberId, summary: `Give ${member.who} the badge ${AQA_SUIVI_BADGES.find((b) => b.key === badgeKey)!.label}.`, before: null, args: { memberId, badgeKey, notes } };
    },
  }),
  decide_nomination: action({
    about: "Approve or reject a coach's nomination for swimmer of the month or year. Read honor_nominations first.",
    warning: "Approving closes that month or year: the other nominations are refused.",
    input: z.strictObject({ requestId: id, decision }),
    describe: async ({ requestId, decision: answer }) => {
      const all = (await listHonorNominationsForAdmin()).nominations;
      const nomination = all.find((n) => n.id === requestId) ?? stop("No nomination has this id. Read honor_nominations first.");
      if (nomination.status !== "pending") stop(`This nomination is already ${nomination.status}.`);
      return {
        key: `${nomination.honorType}:${nomination.periodKey}:${answer === "approved" ? "winner" : requestId}`,
        summary: `${nomination.memberName}, ${nomination.honorType.replaceAll("_", " ")} ${nomination.periodKey}: ${answer}.`,
        before: { status: nomination.status },
        args: { requestId, decision: answer },
      };
    },
  }),
  log_call: action({
    about: "Record a phone call that was made to a swimmer or a lead. Only calls that really happened.",
    warning: "The call is recorded under the name of the person who approves.",
    input: z.strictObject({ entityId: id.describe("The swimmer's or the lead's id."), outcome: z.enum(["answered_interested", "answered_callback", "answered_declined", "no_answer", "busy", "invalid_number"]), observation: text(500), reinscriptionIntent: z.enum(["high", "medium", "low", "none"]).optional(), callbackDate: day.optional() }),
    describe: async (input) => {
      const where = { where: { id: input.entityId }, select: { fullName: true } };
      const person = (await prisma.swimMember.findUnique(where)) ?? (await prisma.swimLead.findUnique(where)) ?? stop("No swimmer or lead has this id.");
      return { key: input.entityId, summary: `Record a call to ${person.fullName}: ${input.outcome.replaceAll("_", " ")}${input.callbackDate ? `, call back on ${input.callbackDate}` : ""}.`, before: null, args: input };
    },
  }),
  edit_call_followup: action({
    about: "Change the follow-up of a person already called: status, call-back date, interest.",
    input: z.strictObject({ entityId: id, status: z.enum(["to_call", "callback_scheduled", "interested", "unreachable", "declined"]).optional(), callbackDate: day.optional(), reinscriptionIntent: z.enum(["high", "medium", "low", "none"]).optional() }),
    describe: async ({ entityId, ...fields }) => {
      const record = await findCallRecord(entityId);
      const before = { status: record.status, callbackDate: record.callbackDate?.slice(0, 10) ?? null, reinscriptionIntent: record.reinscriptionIntent };
      const changed = changes(before, fields);
      if (!changed.length) stop("Nothing would change on this follow-up.");
      return { key: entityId, summary: `Follow-up of ${record.fullName}: ${changed.join("; ")}.`, before, args: { entityId, fields } };
    },
  }),
  add_perk: action({
    about: "Add a special perk to a swimmer.",
    input: z.strictObject({ memberId: id, title: text(100), description: text(250).optional() }),
    describe: async ({ memberId, title, description }) => {
      const member = await findSwimmer(memberId);
      if (parsePerksFromNotes(member.notes, member).some((p) => p.title.toLowerCase() === title.toLowerCase())) stop(`${member.who} already has the perk ${title}.`);
      return { key: memberId, summary: `Add the perk ${title} to ${member.who}.`, before: null, args: { memberId, customPerk: { title, description } } };
    },
  }),
  update_perk: action({
    about: "Mark a swimmer's perk as pending, in progress, delivered or cancelled. open_person shows the perks.",
    input: z.strictObject({ memberId: id, perkId: id, status: z.enum(["pending", "in_progress", "delivered", "cancelled"]), deliveredBy: text(100).optional(), notes: text(500).optional() }),
    describe: async (input) => {
      const member = await findSwimmer(input.memberId);
      const perk = parsePerksFromNotes(member.notes, member).find((p) => p.id === input.perkId) ?? stop(`${member.who} has no perk with this id. Use open_person.`);
      if (perk.status === input.status) stop(`This perk is already ${perk.status}.`);
      return { key: input.memberId, summary: `${member.who}, perk ${perk.title}: ${perk.status} -> ${input.status}.`, before: { status: perk.status }, args: input };
    },
  }),

  // ── Children's physical follow-up ─────────────────────────────────────────
  add_kids_assessment: action({
    about: "Record a new physical assessment of a child, from results the user gave. Never fill in one that was not given: ask.",
    warning: "Health results of a child. publishedToPortal true shows them on the swimmer's profile.",
    input: z.strictObject({ memberId: id, assessment }),
    describe: async ({ memberId, assessment }) => {
      const [member, profile] = await Promise.all([findSwimmer(memberId), getKidsPhysicalProfile(memberId)]);
      if (member.category !== "enfants") stop(`${member.who} is not in the children's category.`);
      if (profile.assessments.some((a) => a.assessedAt === assessment.assessedAt)) stop(`${member.who} already has an assessment on ${assessment.assessedAt}. Staff can edit it.`);
      return {
        key: memberId,
        summary: `Record a physical assessment of ${member.who} on ${assessment.assessedAt} by ${assessment.evaluatorName}, ${assessment.publishedToPortal ? "VISIBLE on the swimmer's profile" : "hidden from the swimmer's profile"}.`,
        before: null,
        args: { memberId, assessment },
      };
    },
  }),
  publish_kids_assessment: action({
    about: "Show a child's physical assessment on the swimmer's profile, or hide it. open_person lists the assessments.",
    input: z.strictObject({ memberId: id, assessmentId: id, published: z.boolean() }),
    describe: async ({ memberId, assessmentId, published }) => {
      const [member, profile] = await Promise.all([findSwimmer(memberId), getKidsPhysicalProfile(memberId)]);
      const assessment = profile.assessments.find((a) => a.id === assessmentId) ?? stop(`${member.who} has no assessment with this id. Use open_person.`);
      if (assessment.publishedToPortal === published) stop(`This assessment is already ${published ? "visible" : "hidden"}.`);
      return { key: assessmentId, summary: `Assessment of ${member.who} on ${assessment.assessedAt}: ${published ? "SHOW it on" : "hide it from"} the swimmer's profile.`, before: { published: assessment.publishedToPortal }, args: { memberId, assessmentId, published } };
    },
  }),

  // ── Apnea ─────────────────────────────────────────────────────────────────
  create_apnea_pack: action({
    about: `Open a pack of ${APNEA_PACK_SESSIONS} apnea sessions, plus extra ones. The price comes from the tariff. Record the payment separately.`,
    input: z.strictObject({ memberId: id, withFins: z.boolean(), extraSessions: z.number().int().min(0).max(20).optional() }),
    describe: async ({ memberId, withFins, extraSessions = 0 }) => {
      const [member, packs] = await Promise.all([findSwimmer(memberId), prisma.swimApneaPack.count({ where: { memberId } })]);
      const priceDA = getApneaPackPrice(withFins) + getApneaExtrasPrice(extraSessions);
      return { key: memberId, summary: `Open an apnea pack for ${member.who}: ${APNEA_PACK_SESSIONS + extraSessions} sessions, ${withFins ? "with" : "without"} fins, ${da(priceDA)}. Packs before: ${packs}.`, before: { packs }, args: { memberId, withFins, extraSessions } };
    },
  }),
  add_apnea_sessions: action({
    about: "Add extra sessions to an apnea pack, at the tariff.",
    input: z.strictObject({ packId: id, count: z.number().int().min(1).max(20) }),
    describe: async ({ packId, count }) => {
      const pack = (await prisma.swimApneaPack.findUnique({ where: { id: packId }, include: { member: { select: { fullName: true } } } })) ?? stop("No apnea pack has this id.");
      return { key: packId, summary: `Apnea pack of ${pack.member.fullName}: ${pack.sessionsTotal} -> ${pack.sessionsTotal + count} sessions, ${da(pack.priceDA)} -> ${da(pack.priceDA + getApneaExtrasPrice(count))}.`, before: { sessions: pack.sessionsTotal, priceDA: pack.priceDA }, args: { packId, count } };
    },
  }),
  mark_apnea_presence: action({
    about: "Mark an apnea swimmer present or absent on a day.",
    input: z.strictObject({ memberId: id, date: day, status: z.enum(["present", "absent"]) }),
    describe: async ({ memberId, date, status }) => {
      const [member, mark] = await Promise.all([findSwimmer(memberId), prisma.swimApneaPresence.findUnique({ where: { memberId_sessionDate: { memberId, sessionDate: new Date(date) } }, select: { status: true } })]);
      if (date > dayOf(new Date())) stop("This day has not come yet.");
      if (mark?.status === status) stop(`${member.who} is already marked ${status} on ${date}.`);
      return { key: `${memberId}|${date}`, summary: `${member.who}, apnea on ${date}: ${mark?.status ?? "not marked"} -> ${status}.`, before: { status: mark?.status ?? null }, args: { memberId, date, status } };
    },
  }),
  add_apnea_record: action({
    about: "Record an apnea performance. static: seconds. dynamic: meters.",
    input: z.strictObject({ memberId: id, kind: z.enum(["static", "dynamic"]), value: z.number().int().positive(), date: day }),
    describe: async ({ memberId, kind, value, date }) => {
      const problem = validateApneaRecordValue(kind, value);
      if (problem) stop(problem);
      const member = await findSwimmer(memberId);
      return { key: `${memberId}|${kind}|${date}`, summary: `${member.who}: ${kind} apnea of ${value} ${kind === "static" ? "seconds" : "meters"} on ${date}.`, before: null, args: { memberId, kind, value, recordedAt: date } };
    },
  }),

  // ── Swim cards ────────────────────────────────────────────────────────────
  create_blank_cards: action({
    about: "Create blank swim cards to print.",
    input: z.strictObject({ count: z.number().int().min(1).max(100) }),
    describe: async ({ count }) => ({ key: "blank", summary: `Create ${count} blank swim cards.`, before: null, args: { count } }),
  }),
  issue_card: action({
    about: "Give a swimmer who has none a swim card: the oldest blank one, or a new one.",
    input: z.strictObject({ memberId: id }),
    describe: async ({ memberId }) => {
      const member = await findSwimmer(memberId);
      if (member.card) stop(`${member.who} already has a card.`);
      return { key: memberId, summary: `Issue a swim card to ${member.who}.`, before: null, args: { memberId } };
    },
  }),
  link_card: action({
    about: "Link a printed card to a swimmer by its code.",
    warning: "The swimmer's earlier card stops working for good.",
    input: z.strictObject({ memberId: id, cardCode: text(30) }),
    describe: async ({ memberId, cardCode }) => {
      const code = cardCode.toUpperCase();
      const [member, card] = await Promise.all([findSwimmer(memberId), prisma.swimCard.findUnique({ where: { cardCode: code }, select: { id: true, memberId: true, status: true } })]);
      if (!card) return stop("No swim card has this code.");
      if (card.status !== "active" || card.memberId) stop("This card is already used or no longer valid.");
      return { key: memberId, summary: `Link the card ${code} to ${member.who}.${member.card ? " The earlier card is cancelled." : ""}`, before: { card: member.card?.id ?? null }, args: { memberId, cardCode: code } };
    },
  }),

  // ── News in the members app ───────────────────────────────────────────────
  save_news_draft: action({
    about: "Write a text post for the AQA feed, as a draft. Every group and every coach sees the feed. Photos and videos are added in the ERP.",
    input: z.strictObject({ post: newsText }),
    describe: async ({ post }) => ({ key: newsName(post).toLowerCase(), summary: `Save the feed draft "${newsName(post)}" for every group and coach. Nobody sees it yet.`, before: null, args: { post } }),
  }),
  edit_news: action({
    about: "Replace the text of a post. Give the whole text. Its photos and videos stay.",
    warning: "A post already published changes at once for the groups and coaches.",
    input: z.strictObject({ postId: id, post: newsText }),
    describe: async ({ postId, post }) => {
      const stored = await findNews(postId);
      return { key: postId, summary: `Rewrite the ${stored.status} news "${stored.title}" as "${newsName(post)}", for ${await audienceOf(stored)}.`, before: { status: stored.status, ...stored.content }, args: { postId, post } };
    },
  }),
  publish_news: action({
    about: "Publish a news post as it is saved. notify true also sends a notification, once.",
    warning: "Groups see it at once. A notification cannot be taken back.",
    input: z.strictObject({ postId: id, notify: z.boolean() }),
    describe: async ({ postId, notify }) => {
      const stored = await findNews(postId);
      if (stored.status === "published") stop("This post is already published.");
      return {
        key: postId,
        summary: `PUBLISH the news "${stored.title}" to ${await audienceOf(stored)}, ${notify && !stored.notifiedAt ? "WITH a notification" : "without a notification"}.`,
        before: { status: stored.status, ...stored.content },
        args: { postId, notify, post: stored.content },
      };
    },
  }),
  archive_news: action({
    about: "Take a news post out of the members app. It stays in the ERP.",
    input: z.strictObject({ postId: id }),
    describe: async ({ postId }) => {
      const stored = await findNews(postId);
      if (stored.status === "archived") stop("This post is already archived.");
      return { key: postId, summary: `Archive the ${stored.status} news "${stored.title}".`, before: { status: stored.status }, args: { postId } };
    },
  }),
};

export type SwimActionName = keyof typeof SWIM_ACTIONS;
export type SwimActionArgs = { [K in SwimActionName]: Awaited<ReturnType<(typeof SWIM_ACTIONS)[K]["describe"]>>["args"] };
/** One shape for code that handles any action. */
export type AnySwimAction = { about: string; warning?: string; input: z.ZodTypeAny; describe: (input: unknown) => Promise<Plan<unknown>> };

export const isSwimAction = (name: string): name is SwimActionName => Object.hasOwn(SWIM_ACTIONS, name);
export const swimAction = (name: SwimActionName) => SWIM_ACTIONS[name] as unknown as AnySwimAction;

export const MAX_ITEMS = 30;
/** What the queue holds for these actions. `result` is filled in on approval. */
export const swimBatchSchema = z.object({
  summary: z.string(),
  warning: z.string().optional(),
  items: z
    .array(
      z.object({
        summary: z.string(),
        input: z.unknown(),
        before: z.unknown(),
        result: z.object({ status: z.enum(["done", "refused", "unconfirmed"]), error: z.string().optional() }).optional(),
      })
    )
    .min(1)
    .max(MAX_ITEMS),
});
export type SwimBatch = z.infer<typeof swimBatchSchema>;
