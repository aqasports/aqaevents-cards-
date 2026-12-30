import { coachRoute } from "@/lib/feed-routes";
import { removeComment } from "@/lib/feed";

export const dynamic = "force-dynamic";

export const POST = coachRoute("feed/comment/remove", {}, ({ id, viewer }) => removeComment(viewer, id));
