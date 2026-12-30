import { coachError, coachRoute } from "@/lib/feed-routes";
import { coachPhotoRequestSchema } from "@/lib/feed-contract";
import { coachPhotoUrl, isOurUpload } from "@/lib/media-host";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The coach's own photo, shown on posts, comments and messages. null takes it away. */
export const POST = coachRoute("photo", { body: coachPhotoRequestSchema }, async ({ body, coach }) => {
  const { photo } = body;
  if (photo && (photo.kind !== "image" || !isOurUpload(photo, "photo"))) return coachError("MEDIA_INVALID", 400);
  const data = { photoPublicId: photo?.publicId ?? null, photoVersion: photo?.version ?? null };
  await prisma.coach.update({ where: { id: coach.id }, data, select: { id: true } });
  return { photoUrl: coachPhotoUrl(data) };
});
