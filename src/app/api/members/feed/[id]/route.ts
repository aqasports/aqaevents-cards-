import { familyRoute } from "@/lib/feed-routes";
import { loadPost } from "@/lib/feed";

export const dynamic = "force-dynamic";

export const GET = familyRoute("feed/post", {}, async ({ id, viewer }) => ({ post: await loadPost(viewer, id) }));
