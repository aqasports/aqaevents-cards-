import { familyRoute, LIMITS } from "@/lib/feed-routes";
import { feedLikeRequestSchema } from "@/lib/feed-contract";
import { setLike } from "@/lib/feed";

export const dynamic = "force-dynamic";

export const POST = familyRoute("feed/like", { body: feedLikeRequestSchema, limit: LIMITS.like }, ({ id, viewer, body }) =>
  setLike(viewer, id, body.liked)
);
