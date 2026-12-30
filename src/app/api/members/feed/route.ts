import { familyRoute } from "@/lib/feed-routes";
import { loadFeed } from "@/lib/feed";

export const dynamic = "force-dynamic";

/** 10 posts at a time (?cursor=): the same feed for every family and coach. */
export const GET = familyRoute("feed", {}, ({ req, viewer }) => loadFeed(viewer, req.nextUrl.searchParams.get("cursor")));
