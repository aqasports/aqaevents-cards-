import { NextRequest, NextResponse } from "next/server";
import type { SwimActionArgs, SwimActionName } from "@/lib/mcp/swim-actions";
import { PATCH as patchCall } from "@/app/api/admin/swim/calls/[id]/route";
import { POST as reinscribe } from "@/app/api/admin/swim/calls/reinscribe/route";
import { POST as logCall } from "@/app/api/admin/swim/calls/route";
import { POST as assignCard } from "@/app/api/admin/swim/cards/assign/route";
import { POST as createCards } from "@/app/api/admin/swim/cards/route";
import { PUT as putStaff } from "@/app/api/admin/swim/coaching/groups/[id]/staff/route";
import { POST as postReplacement } from "@/app/api/admin/swim/coaching/replacements/route";
import { POST as coaching } from "@/app/api/admin/swim/coaching/route";
import { POST as apnea } from "@/app/api/admin/swim/apnea/route";
import { POST as decideRequest } from "@/app/api/admin/swim/group-requests/[id]/decide/route";
import { DELETE as unassign } from "@/app/api/admin/swim/groups/[id]/assign/route";
import { PATCH as patchGroup } from "@/app/api/admin/swim/groups/[id]/route";
import { POST as createGroup } from "@/app/api/admin/swim/groups/route";
import { POST as kidsSuivi } from "@/app/api/admin/swim/kids-suivi/route";
import { PATCH as patchLead } from "@/app/api/admin/swim/leads/[id]/route";
import { POST as promoteLead } from "@/app/api/admin/swim/leads/promote/route";
import { POST as createLead } from "@/app/api/admin/swim/leads/route";
import { PATCH as patchMember } from "@/app/api/admin/swim/members/[id]/route";
import { POST as createMember } from "@/app/api/admin/swim/members/route";
import { PATCH as patchNews } from "@/app/api/admin/swim/news/[id]/route";
import { POST as createNews } from "@/app/api/admin/swim/news/route";
import { PATCH as patchPerks } from "@/app/api/admin/swim/perks/route";
import { PATCH as patchSubscription } from "@/app/api/admin/swim/subscriptions/route";

type Reply = Response | undefined;
type Handler = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Reply>;

/** Calls the admin page's own route, as the super admin who approves: same rules, prices, notifications and log. */
const send = (handler: Handler, method: string, body: unknown, id = "", query = "") =>
  handler(new NextRequest(`http://erp.internal/${query}`, { method, body: body === null ? undefined : JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });

/** A second step that fails leaves the first one done: say so, and never offer to run the whole change again. */
async function then(first: Reply, done: string, second: (created: { id: string }) => Promise<Reply>): Promise<Reply> {
  if (!first?.ok) return first;
  const reply = await second(await first.json());
  if (reply?.ok) return reply;
  const error = (await reply?.json().catch(() => null))?.error ?? "no reason given";
  return NextResponse.json({ error: `${done}, but the next step failed: ${error}` }, { status: 500 });
}

export const SWIM_RUNNERS: { [K in SwimActionName]: (args: SwimActionArgs[K]) => Promise<Reply> } = {
  set_group_coaches: ({ groupId, ...staff }) => send(putStaff, "PUT", staff, groupId),
  create_group: async ({ leadCoachId, ...group }) => {
    const created = await send(createGroup, "POST", group);
    if (!leadCoachId) return created;
    return then(created, "The group was created", ({ id }) => send(putStaff, "PUT", { leadCoachId }, id));
  },
  edit_group: ({ groupId, fields }) => send(patchGroup, "PATCH", fields, groupId),

  add_swimmer: async ({ swimmer, groups }) => {
    const created = await send(createMember, "POST", swimmer);
    if (!groups) return created;
    return then(created, "The swimmer was created", ({ id }) => send(patchMember, "PATCH", groups, id));
  },
  edit_swimmer: ({ memberId, fields }) => send(patchMember, "PATCH", fields, memberId),
  set_swimmer_groups: ({ memberId, ...groups }) => send(patchMember, "PATCH", groups, memberId),
  remove_from_group: ({ memberId, groupId }) => send(unassign, "DELETE", null, groupId, `?memberId=${encodeURIComponent(memberId)}`),
  set_subscription_dates: (args) => send(patchSubscription, "PATCH", args),
  renew_subscription: (args) => send(reinscribe, "POST", args),

  add_lead: (args) => send(createLead, "POST", args),
  edit_lead: ({ leadId, fields }) => send(patchLead, "PATCH", fields, leadId),
  confirm_lead: (args) => send(promoteLead, "POST", args),

  decide_absence: (args) => send(coaching, "POST", { action: "DECIDE_ABSENCE", ...args }),
  set_replacement: (args) => send(postReplacement, "POST", args),
  decide_group_request: async ({ requestId, decision, note, memberId, groupIds }) => {
    const decide = () => send(decideRequest, "POST", { decision, note }, requestId);
    if (!groupIds) return decide();
    return then(await send(patchMember, "PATCH", { groupIds }, memberId), "The groups were changed", decide);
  },

  award_badge: (args) => send(coaching, "POST", { action: "AWARD_SWIMMER_BADGE", ...args }),
  decide_nomination: (args) => send(coaching, "POST", { action: "DECIDE_HONOR_NOMINATION", ...args }),
  log_call: (args) => send(logCall, "POST", args),
  edit_call_followup: ({ entityId, fields }) => send(patchCall, "PATCH", fields, entityId),
  add_perk: (args) => send(patchPerks, "PATCH", args),
  update_perk: (args) => send(patchPerks, "PATCH", args),

  add_kids_assessment: (args) => send(kidsSuivi, "POST", { action: "save_assessment", ...args }),
  publish_kids_assessment: ({ published, ...args }) => send(kidsSuivi, "POST", { action: "toggle_publish", ...args, publishedToPortal: published }),

  create_apnea_pack: (args) => send(apnea, "POST", { action: "create_pack", ...args }),
  add_apnea_sessions: (args) => send(apnea, "POST", { action: "add_extras", ...args }),
  mark_apnea_presence: (args) => send(apnea, "POST", { action: "mark_presence", ...args }),
  add_apnea_record: (args) => send(apnea, "POST", { action: "add_record", ...args }),

  create_blank_cards: (args) => send(createCards, "POST", args),
  issue_card: ({ memberId }) => send(assignCard, "POST", { autoIssueMemberIds: [memberId] }),
  link_card: (args) => send(assignCard, "POST", args),

  save_news_draft: ({ post }) => send(createNews, "POST", { post, action: "save" }),
  edit_news: ({ postId, post }) => send(patchNews, "PATCH", { action: "save", post }, postId),
  publish_news: ({ postId, ...args }) => send(patchNews, "PATCH", { action: "publish", ...args }, postId),
  archive_news: ({ postId }) => send(patchNews, "PATCH", { action: "archive" }, postId),
};

/** The name decides both the arguments and the runner, which TypeScript cannot follow for a name read from the queue. */
export const runSwimAction = (name: SwimActionName, args: unknown) => (SWIM_RUNNERS[name] as (args: unknown) => Promise<Reply>)(args);
