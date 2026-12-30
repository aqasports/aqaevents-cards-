import { coachError, coachRoute, LIMITS } from "@/lib/feed-routes";
import { mediaSignRequestSchema } from "@/lib/feed-contract";
import { signUpload } from "@/lib/media-host";

export const dynamic = "force-dynamic";

/** Permission to send one file straight to the media host. Assistants may only change their own photo. */
export const POST = coachRoute(
  "media/sign",
  { body: mediaSignRequestSchema, limit: LIMITS.upload },
  async ({ body, isAssistant }) => {
    if (body.purpose === "post" && isAssistant) return coachError("FORBIDDEN", 403);
    if (body.purpose === "photo" && body.kind !== "image") return coachError("INVALID_REQUEST", 400);
    return signUpload(body) ?? coachError("MEDIA_NOT_READY", 503);
  }
);
