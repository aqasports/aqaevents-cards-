import { prisma } from "@/lib/prisma";
import { sendCoachPushNotification } from "@/lib/coach-push";
import { runAfterResponse, scheduleNewsPush } from "@/lib/member-push";

/** A new post: one notification to every family and to every other coach, after the response. */
export function announcePost(
  post: Parameters<typeof scheduleNewsPush>[0],
  author: { coachId: string; name: string } | null
): void {
  scheduleNewsPush(post);
  if (post.audience !== "all") return;
  runAfterResponse(async () => {
    const coaches = await prisma.coach.findMany({
      where: { active: true, ...(author ? { id: { not: author.coachId } } : {}) },
      select: { id: true },
    });
    await sendCoachPushNotification({
      coachIds: coaches.map((c) => c.id),
      title: `Feed AQA: ${author?.name ?? "AQA"}`,
      body: post.title,
      data: { type: "feed", postId: post.id },
    });
  });
}

/** A coach learns that someone commented their post. */
export function announceComment(post: { id: string; authorCoachId: string | null }, name: string, body: string): void {
  const coachId = post.authorCoachId;
  if (!coachId) return;
  runAfterResponse(() =>
    sendCoachPushNotification({
      coachIds: [coachId],
      title: `Commentaire de ${name}`,
      body,
      data: { type: "feed", postId: post.id },
    })
  );
}
