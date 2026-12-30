import { coachError, coachRoute } from "@/lib/feed-routes";
import { yellRequestSchema } from "@/lib/feed-contract";
import { loadYells, sendYell } from "@/lib/yell";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

export const GET = coachRoute("yells", {}, ({ viewer, isAssistant }) => loadYells(viewer, isAssistant));

/** One message to everybody, all coaches or all families. 3 a day per coach, not for assistants. */
export const POST = coachRoute("yell", { body: yellRequestSchema, status: 201 }, async ({ body, coach, isAssistant }) => {
  if (isAssistant) return coachError("FORBIDDEN", 403);
  const sent = await sendYell(coach, body);
  if (sent === "DAILY_LIMIT") return coachError("DAILY_LIMIT", 429);
  if (sent.created) await logAdminAction(null, "COACH_YELL_SENT", sent.yell.id, `Coach ${coach.name} (${body.audience})`);
  return { yell: sent.yell };
});
