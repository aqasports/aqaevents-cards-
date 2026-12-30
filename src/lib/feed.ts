/**
 * The AQA feed: one list of posts for every family and every coach, with photos, GIFs, videos, likes
 * and comments. Families are shown by first name only. No polling: apps fetch when it is opened,
 * pulled, or when a push arrives.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { extractFirstName } from "@/lib/swim-groups";
import { coachPhotoUrl, isOurUpload, mediaReady, mediaUrls } from "@/lib/media-host";
import {
  FEED_MEDIA_MAX,
  FEED_TEXT_MAX,
  uploadedMediaSchema,
  type FeedComment,
  type FeedCommentRequest,
  type FeedCommentsPage,
  type FeedLikeResponse,
  type FeedPage,
  type FeedPost,
  type FeedPublishRequest,
  type UploadedMedia,
} from "@/lib/feed-contract";

export const FEED_PAGE_SIZE = 10;
export const COMMENT_PAGE_SIZE = 30;
const TITLE_MAX = 120;

export type FeedViewer = { kind: "coach"; coachId: string } | { kind: "family"; accountId: string };

export class FeedError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "INVALID_REQUEST" | "MEDIA_INVALID",
    readonly status: number
  ) {
    super(code);
  }
}

const isDuplicate = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

// Posts -------------------------------------------------------------------------------------------

/** Posts of one group or category (older ERP posts) were never meant for everyone: they stay out. */
const inFeed = { status: "published", audience: "all", publishedAt: { not: null } } satisfies Prisma.SwimNewsPostWhereInput;
const shownComment = { deletedAt: null, hiddenAt: null } satisfies Prisma.SwimPostCommentWhereInput;

/**
 * Every post is stored with a title, used by notifications and the ERP list: the first line of the
 * text, or what the files are when there is no text. The apps show it only when staff typed one.
 */
export function postHeadline(text: string, media: Array<{ kind: string }>): { title: string; titleAr: string | null } {
  const firstLine = text.split("\n").find((line) => line.trim())?.trim() ?? "";
  if (firstLine) return { title: firstLine.slice(0, TITLE_MAX), titleAr: null };
  return media.some((m) => m.kind === "video") ? { title: "Nouvelle vidéo", titleAr: "فيديو جديد" } : { title: "Nouvelle photo", titleAr: "صورة جديدة" };
}

const FILE_TITLES = ["Nouvelle photo", "Nouvelle vidéo", "صورة جديدة", "فيديو جديد"];

/** The title staff typed, or null when it was made from the text or the files. */
export function ownTitle(title: string | null, text: string | null): string | null {
  if (!title) return null;
  const automatic = text?.trim() ? postHeadline(text, []).title === title : FILE_TITLES.includes(title);
  return automatic ? null : title;
}

function postSelect(viewer: FeedViewer) {
  const mine = viewer.kind === "coach" ? { coachId: viewer.coachId } : { accountId: viewer.accountId };
  return {
    id: true,
    title: true,
    body: true,
    titleAr: true,
    bodyAr: true,
    imageUrl: true,
    pinned: true,
    publishedAt: true,
    authorCoachId: true,
    media: { orderBy: { position: "asc" } },
    likes: { where: mine, select: { id: true }, take: 1 },
    _count: { select: { likes: true, comments: { where: shownComment } } },
  } satisfies Prisma.SwimNewsPostSelect;
}
type PostRow = Prisma.SwimNewsPostGetPayload<{ select: ReturnType<typeof postSelect> }>;

const coachFields = { id: true, name: true, photoPublicId: true, photoVersion: true } satisfies Prisma.CoachSelect;
type CoachRow = Prisma.CoachGetPayload<{ select: typeof coachFields }>;

function toFeedPost(row: PostRow, coaches: Map<string, CoachRow>, viewer: FeedViewer): FeedPost {
  const coach = row.authorCoachId ? coaches.get(row.authorCoachId) : undefined;
  const media: FeedPost["media"] = row.media.map((m) => ({
    id: m.id,
    kind: m.kind === "video" || m.kind === "gif" ? m.kind : "image",
    ...mediaUrls(m),
    width: m.width,
    height: m.height,
    durationMs: m.durationMs,
  }));
  // Older posts carry one image link, with no known size.
  if (media.length === 0 && row.imageUrl) {
    media.push({ id: `${row.id}-image`, kind: "image", url: row.imageUrl, posterUrl: null, width: 4, height: 3, durationMs: null });
  }
  return {
    id: row.id,
    author: coach
      ? { kind: "coach", name: coach.name, photoUrl: coachPhotoUrl(coach) }
      : { kind: "staff", name: "AQA", photoUrl: null },
    title: ownTitle(row.title, row.body),
    text: row.body,
    titleAr: ownTitle(row.titleAr, row.bodyAr),
    textAr: row.bodyAr,
    media,
    pinned: row.pinned,
    publishedAt: (row.publishedAt as Date).toISOString(),
    likes: row._count.likes,
    comments: row._count.comments,
    liked: row.likes.length > 0,
    mine: viewer.kind === "coach" && row.authorCoachId === viewer.coachId,
  };
}

/** Pinned posts first, then the newest. One round trip. */
export async function loadFeed(viewer: FeedViewer, cursor?: string | null, onlyMine = false): Promise<FeedPage> {
  const [rows, coaches] = await Promise.all([
    prisma.swimNewsPost.findMany({
      where: { ...inFeed, ...(onlyMine && viewer.kind === "coach" ? { authorCoachId: viewer.coachId } : {}) },
      orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }, { id: "desc" }],
      take: FEED_PAGE_SIZE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: postSelect(viewer),
    }),
    prisma.coach.findMany({ select: coachFields }),
  ]);
  const byId = new Map(coaches.map((c) => [c.id, c]));
  const page = rows.slice(0, FEED_PAGE_SIZE);
  return {
    posts: page.map((row) => toFeedPost(row, byId, viewer)),
    nextCursor: rows.length > FEED_PAGE_SIZE ? page[page.length - 1].id : null,
    mediaReady: mediaReady(),
  };
}

/** One post, opened from a notification. */
export async function loadPost(viewer: FeedViewer, id: string): Promise<FeedPost> {
  const [row, coaches] = await Promise.all([
    prisma.swimNewsPost.findFirst({ where: { id, ...inFeed }, select: postSelect(viewer) }),
    prisma.coach.findMany({ select: coachFields }),
  ]);
  if (!row) throw new FeedError("NOT_FOUND", 404);
  return toFeedPost(row, new Map(coaches.map((c) => [c.id, c])), viewer);
}

/** Rows to store for files the media host confirmed. Anything else is refused. */
export function mediaRows(media: UploadedMedia[]) {
  if (!media.every((m) => isOurUpload(m, "post"))) throw new FeedError("MEDIA_INVALID", 400);
  return media.map((m, position) => ({
    position,
    kind: m.kind,
    publicId: m.publicId,
    version: m.version,
    width: m.width,
    height: m.height,
    durationMs: m.kind === "video" ? m.durationMs : null,
  }));
}

/** A coach's post, visible to everyone at once. The same id sent twice stores and notifies once. */
export async function publishCoachPost(coachId: string, input: FeedPublishRequest) {
  const media = mediaRows(input.media);
  const now = new Date();
  try {
    const post = await prisma.swimNewsPost.create({
      data: {
        id: input.id,
        ...postHeadline(input.text, input.media),
        body: input.text,
        audience: "all",
        status: "published",
        publishedAt: now,
        notifiedAt: now,
        authorCoachId: coachId,
        media: { create: media },
      },
    });
    return { post, created: true };
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    const post = await prisma.swimNewsPost.findUnique({ where: { id: input.id } });
    if (!post || post.authorCoachId !== coachId || post.status !== "published") throw new FeedError("INVALID_REQUEST", 409);
    return { post, created: false };
  }
}

/** Takes the coach's own post out of the feed. It stays in the ERP, archived. */
export async function removeCoachPost(coachId: string, id: string): Promise<void> {
  const { count } = await prisma.swimNewsPost.updateMany({
    where: { id, authorCoachId: coachId, status: "published" },
    data: { status: "archived" },
  });
  if (count !== 1) throw new FeedError("NOT_FOUND", 404);
}

async function requireShownPost(id: string) {
  const post = await prisma.swimNewsPost.findFirst({
    where: { id, ...inFeed },
    select: { id: true, title: true, authorCoachId: true },
  });
  if (!post) throw new FeedError("NOT_FOUND", 404);
  return post;
}

export async function setLike(viewer: FeedViewer, postId: string, liked: boolean): Promise<FeedLikeResponse> {
  await requireShownPost(postId);
  const who = viewer.kind === "coach" ? { coachId: viewer.coachId } : { accountId: viewer.accountId };
  if (liked) {
    // Two quick taps race: the second insert finds the first one, which is what was wanted.
    await prisma.swimPostLike.create({ data: { postId, ...who } }).catch((err) => {
      if (!isDuplicate(err)) throw err;
    });
  } else {
    await prisma.swimPostLike.deleteMany({ where: { postId, ...who } });
  }
  return { liked, likes: await prisma.swimPostLike.count({ where: { postId } }) };
}

// Comments ----------------------------------------------------------------------------------------

type CommentRow = Prisma.SwimPostCommentGetPayload<object>;

async function toComments(rows: CommentRow[], viewer: FeedViewer): Promise<FeedComment[]> {
  const ids = (key: "memberId" | "coachId") => [...new Set(rows.map((r) => r[key]).filter((v): v is string => Boolean(v)))];
  const memberIds = ids("memberId");
  const coachIds = ids("coachId");
  const [members, coaches] = await Promise.all([
    memberIds.length
      ? prisma.swimMember.findMany({ where: { id: { in: memberIds } }, select: { id: true, fullName: true, category: true } })
      : [],
    coachIds.length ? prisma.coach.findMany({ where: { id: { in: coachIds } }, select: coachFields }) : [],
  ]);
  const member = new Map(members.map((m) => [m.id, m]));
  const coach = new Map(coaches.map((c) => [c.id, c]));
  return rows.map((row) => {
    const swimmer = row.memberId ? member.get(row.memberId) : undefined;
    const writer = row.coachId ? coach.get(row.coachId) : undefined;
    return {
      id: row.id,
      author: row.coachId
        ? { kind: "coach", name: writer?.name ?? "Coach", isParent: false, photoUrl: coachPhotoUrl(writer) }
        : { kind: "family", name: extractFirstName(swimmer?.fullName), isParent: swimmer?.category === "enfants", photoUrl: null },
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      mine: viewer.kind === "coach" ? row.coachId === viewer.coachId : row.accountId === viewer.accountId,
    };
  });
}

export async function loadComments(viewer: FeedViewer, postId: string, cursor?: string | null): Promise<FeedCommentsPage> {
  await requireShownPost(postId);
  const rows = await prisma.swimPostComment.findMany({
    where: { postId, ...shownComment },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: COMMENT_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, COMMENT_PAGE_SIZE);
  return {
    comments: await toComments(page, viewer),
    nextCursor: rows.length > COMMENT_PAGE_SIZE ? page[page.length - 1].id : null,
  };
}

export async function addComment(viewer: FeedViewer, postId: string, input: FeedCommentRequest) {
  const post = await requireShownPost(postId);
  let author: Pick<CommentRow, "accountId" | "memberId" | "coachId">;
  if (viewer.kind === "coach") {
    author = { accountId: null, memberId: null, coachId: viewer.coachId };
  } else {
    const link = await prisma.memberAccountLink.findFirst({
      where: { accountId: viewer.accountId, account: { loginEnabled: true } },
      orderBy: { createdAt: "asc" },
      select: { memberId: true },
    });
    if (!link) throw new FeedError("NOT_FOUND", 404);
    author = { accountId: viewer.accountId, memberId: link.memberId, coachId: null };
  }

  let row: CommentRow | null;
  let created = true;
  try {
    row = await prisma.swimPostComment.create({ data: { id: input.id, postId, body: input.body, ...author } });
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    created = false;
    row = await prisma.swimPostComment.findUnique({ where: { id: input.id } });
    if (!row || row.postId !== postId || row.accountId !== author.accountId || row.coachId !== author.coachId) {
      throw new FeedError("INVALID_REQUEST", 409);
    }
  }
  const [comment] = await toComments([row], viewer);
  return { comment, created, post };
}

/** The author removes their own comment. */
export async function removeComment(viewer: FeedViewer, id: string): Promise<void> {
  const who = viewer.kind === "coach" ? { coachId: viewer.coachId } : { accountId: viewer.accountId };
  const { count } = await prisma.swimPostComment.updateMany({ where: { id, ...who, deletedAt: null }, data: { deletedAt: new Date() } });
  if (count !== 1) throw new FeedError("NOT_FOUND", 404);
}

/** Staff decide in the ERP. Reporting the same comment twice counts once. */
export async function reportComment(viewer: FeedViewer, id: string): Promise<void> {
  const comment = await prisma.swimPostComment.findFirst({ where: { id, ...shownComment, post: inFeed }, select: { id: true } });
  if (!comment) throw new FeedError("NOT_FOUND", 404);
  const who = viewer.kind === "coach" ? { reporterCoachId: viewer.coachId } : { reporterAccountId: viewer.accountId };
  await prisma.swimCommentReport.create({ data: { commentId: id, ...who } }).catch((err) => {
    if (!isDuplicate(err)) throw err;
  });
}

// ERP ---------------------------------------------------------------------------------------------

const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && !v.trim() ? null : v), z.string().trim().max(max).nullable().default(null));

/** Text of a post written by staff, or proposed by an agent and approved by staff. */
export const staffPostTextSchema = z.object({
  title: optionalText(TITLE_MAX),
  body: z.string().trim().max(FEED_TEXT_MAX),
  titleAr: optionalText(TITLE_MAX),
  bodyAr: optionalText(FEED_TEXT_MAX),
  pinned: z.boolean().default(false),
});

/**
 * What staff send from the ERP form. `media` is the whole ordered list: files left out are dropped.
 * Without `media` (agent proposals) the stored files stay as they are.
 */
export const staffPostSchema = staffPostTextSchema
  .extend({
    media: z
      .array(z.union([z.object({ id: z.string().min(1).max(64) }), uploadedMediaSchema]))
      .max(FEED_MEDIA_MAX)
      .optional(),
  })
  .refine((post) => post.body.length > 0 || post.media?.length !== 0, "Write something or add a photo or a video");
export type StaffPost = z.infer<typeof staffPostSchema>;

/** Text fields to store. A title staff left empty comes from the text, like coach posts. */
export function staffPostData(post: StaffPost, kinds: Array<{ kind: string }>) {
  const headline = postHeadline(post.body, kinds);
  return {
    title: post.title ?? headline.title,
    body: post.body,
    titleAr: post.titleAr ?? (post.bodyAr ? postHeadline(post.bodyAr, []).title : post.title ? null : headline.titleAr),
    bodyAr: post.bodyAr,
    pinned: post.pinned,
  };
}
