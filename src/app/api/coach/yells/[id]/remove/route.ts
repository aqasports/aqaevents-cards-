import { coachRoute } from "@/lib/feed-routes";
import { removeYell } from "@/lib/yell";

export const dynamic = "force-dynamic";

export const POST = coachRoute("yell/remove", {}, ({ id, coach }) => removeYell(coach.id, id));
