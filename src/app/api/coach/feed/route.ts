import { coachError, coachRoute, LIMITS } from "@/lib/feed-routes";
import { feedPublishRequestSchema } from "@/lib/feed-contract";
import { loadFeed, loadPost, publishCoachPost } from "@/lib/feed";
import { announcePost } from "@/lib/feed-push";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** 10 posts at a time (?cursor=). ?mine=1: only the coach's own posts. */
export const GET = coachRoute("feed", {}, ({ req, viewer }) =>
  loadFeed(viewer, req.nextUrl.searchParams.get("cursor"), req.nextUrl.searchParams.get("mine") === "1")
);

/** Publishes at once, for every family and coach. */
export const POST = coachRoute(
  "feed/publish",
  { body: feedPublishRequestSchema, limit: LIMITS.post, status: 201 },
  async ({ body, coach, viewer, isAssistant }) => {
    if (isAssistant) return coachError("FORBIDDEN", 403);
    const { post, created } = await publishCoachPost(coach.id, body);
    if (created) {
      await logAdminAction(null, "NEWS_POST_PUBLISHED", post.id, `Coach ${coach.name}: ${post.title}`);
      announcePost(post, { coachId: coach.id, name: coach.name });
    }
    return { post: await loadPost(viewer, post.id) };
  }
);
