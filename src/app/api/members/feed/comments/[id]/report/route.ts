import { familyRoute, LIMITS } from "@/lib/feed-routes";
import { reportComment } from "@/lib/feed";

export const dynamic = "force-dynamic";

export const POST = familyRoute("feed/comment/report", { limit: LIMITS.report }, ({ id, viewer }) => reportComment(viewer, id));
