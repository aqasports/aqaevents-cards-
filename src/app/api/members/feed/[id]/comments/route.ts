import { familyRoute, LIMITS } from "@/lib/feed-routes";
import { feedCommentRequestSchema } from "@/lib/feed-contract";
import { addComment, loadComments } from "@/lib/feed";
import { announceComment } from "@/lib/feed-push";

export const dynamic = "force-dynamic";

export const GET = familyRoute("feed/comments", {}, ({ req, id, viewer }) =>
  loadComments(viewer, id, req.nextUrl.searchParams.get("cursor"))
);

export const POST = familyRoute(
  "feed/comment",
  { body: feedCommentRequestSchema, limit: LIMITS.comment, status: 201 },
  async ({ id, viewer, body }) => {
    const { comment, created, post } = await addComment(viewer, id, body);
    if (created) announceComment(post, comment.author.name, comment.body);
    return { comment };
  }
);
