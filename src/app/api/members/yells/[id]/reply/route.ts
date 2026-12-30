import { familyRoute } from "@/lib/feed-routes";
import { openFamilyReply } from "@/lib/yell";

export const dynamic = "force-dynamic";

/** Opens the private conversation with the coach who sent this YELL. */
export const POST = familyRoute("yell/reply", {}, async ({ id, viewer }) => ({ threadId: await openFamilyReply(viewer.accountId, id) }));
