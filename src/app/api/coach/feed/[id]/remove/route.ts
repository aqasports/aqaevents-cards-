import { coachRoute } from "@/lib/feed-routes";
import { removeCoachPost } from "@/lib/feed";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** The coach takes their own post out of the feed. */
export const POST = coachRoute("feed/remove", {}, async ({ id, coach }) => {
  await removeCoachPost(coach.id, id);
  await logAdminAction(null, "NEWS_POST_ARCHIVED", id, `Coach ${coach.name}`);
});
