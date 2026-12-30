import { z } from "zod";

/**
 * AQA feed and YELL contract, shared by AQA ERP (/api/coach/feed/*, /api/members/feed/*, /api/coach/yells),
 * the coach app and the members app. Copied byte-for-byte to coach-mobile/src/contract/feed-contract.ts and
 * members-mobile/src/contract/feed-contract.ts (a root test checks both), so it may only import zod.
 */

export const FEED_TEXT_MAX = 4000;
export const FEED_MEDIA_MAX = 10;
export const FEED_VIDEO_MAX_MS = 60_000;
export const COMMENT_MAX = 500;
export const YELL_MAX = 280;
export const YELL_PER_DAY = 3;
/** A YELL stays at the top of the apps this long, unless the reader closes it. */
export const YELL_VISIBLE_MS = 72 * 60 * 60_000;

/** Ids made by the phone: sending the same thing twice stores it once. */
const phoneId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

// Media -------------------------------------------------------------------------------------------

export const mediaKindSchema = z.enum(["image", "gif", "video"]);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const mediaSignRequestSchema = z.object({
  /** "post": a file of a post. "photo": the coach's own photo (image only). */
  purpose: z.enum(["post", "photo"]),
  kind: mediaKindSchema,
});
export type MediaSignRequest = z.infer<typeof mediaSignRequestSchema>;

/** The phone sends the file straight to `uploadUrl` with these form fields, plus `file`. */
export const mediaSignResponseSchema = z.object({
  uploadUrl: z.string().url(),
  fields: z.record(z.string()),
});
export type MediaSignResponse = z.infer<typeof mediaSignResponseSchema>;

/** What the media host answered. The server checks `signature` before it uses the file. */
export const uploadedMediaSchema = z.object({
  kind: mediaKindSchema,
  publicId: z.string().min(1).max(200),
  version: z.number().int().positive(),
  signature: z.string().min(40).max(64),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  // One second of tolerance: recorders stop slightly after the limit.
  durationMs: z.number().int().min(0).max(FEED_VIDEO_MAX_MS + 1_000).nullable(),
});
export type UploadedMedia = z.infer<typeof uploadedMediaSchema>;

export const feedMediaSchema = z.object({
  id: z.string(),
  kind: mediaKindSchema,
  url: z.string(),
  /** First image of a video. */
  posterUrl: z.string().nullable(),
  width: z.number(),
  height: z.number(),
  durationMs: z.number().nullable(),
});
export type FeedMedia = z.infer<typeof feedMediaSchema>;

// Posts -------------------------------------------------------------------------------------------

export const feedPublishRequestSchema = z
  .object({
    id: phoneId,
    text: z.string().trim().max(FEED_TEXT_MAX),
    media: z.array(uploadedMediaSchema).max(FEED_MEDIA_MAX),
  })
  .refine((post) => post.text.length > 0 || post.media.length > 0, "Write something or add a photo");
export type FeedPublishRequest = z.infer<typeof feedPublishRequestSchema>;

export const feedAuthorSchema = z.object({
  kind: z.enum(["coach", "staff"]),
  name: z.string(),
  photoUrl: z.string().nullable(),
});

export const feedPostSchema = z.object({
  id: z.string(),
  author: feedAuthorSchema,
  /** Only posts written in the ERP with a title have one. */
  title: z.string().nullable(),
  text: z.string(),
  titleAr: z.string().nullable(),
  textAr: z.string().nullable(),
  media: z.array(feedMediaSchema),
  pinned: z.boolean(),
  publishedAt: z.string(),
  likes: z.number(),
  comments: z.number(),
  liked: z.boolean(),
  /** The reader wrote it and may remove it. */
  mine: z.boolean(),
});
export type FeedPost = z.infer<typeof feedPostSchema>;

export const feedPageSchema = z.object({
  posts: z.array(feedPostSchema),
  /** Send it back as ?cursor= to get the next page; null at the end. */
  nextCursor: z.string().nullable(),
  /** False until the media account is connected: only text can be posted. */
  mediaReady: z.boolean(),
});
export type FeedPage = z.infer<typeof feedPageSchema>;

export const feedPostResponseSchema = z.object({ post: feedPostSchema });

export const feedLikeRequestSchema = z.object({ liked: z.boolean() });
export const feedLikeResponseSchema = z.object({ liked: z.boolean(), likes: z.number() });
export type FeedLikeResponse = z.infer<typeof feedLikeResponseSchema>;

// Comments ----------------------------------------------------------------------------------------

export const feedCommentRequestSchema = z.object({
  id: phoneId,
  body: z.string().trim().min(1).max(COMMENT_MAX),
});
export type FeedCommentRequest = z.infer<typeof feedCommentRequestSchema>;

export const feedCommentSchema = z.object({
  id: z.string(),
  author: z.object({
    kind: z.enum(["coach", "family"]),
    /** Full name for coaches, first name only for families. */
    name: z.string(),
    /** A parent writing for a child: shown as "Lina (parent)". */
    isParent: z.boolean(),
    photoUrl: z.string().nullable(),
  }),
  body: z.string(),
  createdAt: z.string(),
  mine: z.boolean(),
});
export type FeedComment = z.infer<typeof feedCommentSchema>;

export const feedCommentsResponseSchema = z.object({
  /** Newest first. */
  comments: z.array(feedCommentSchema),
  nextCursor: z.string().nullable(),
});
export type FeedCommentsPage = z.infer<typeof feedCommentsResponseSchema>;

export const feedCommentResponseSchema = z.object({ comment: feedCommentSchema });

// Coach photo -------------------------------------------------------------------------------------

export const coachPhotoRequestSchema = z.object({ photo: uploadedMediaSchema.nullable() });
export const coachPhotoResponseSchema = z.object({ photoUrl: z.string().nullable() });

// YELL --------------------------------------------------------------------------------------------

export const yellAudienceSchema = z.enum(["all", "coaches", "families"]);
export type YellAudience = z.infer<typeof yellAudienceSchema>;

export const yellRequestSchema = z.object({
  id: phoneId,
  audience: yellAudienceSchema,
  body: z.string().trim().min(1).max(YELL_MAX),
});
export type YellRequest = z.infer<typeof yellRequestSchema>;

export const yellSchema = z.object({
  id: z.string(),
  coachId: z.string(),
  coachName: z.string(),
  photoUrl: z.string().nullable(),
  audience: yellAudienceSchema,
  body: z.string(),
  createdAt: z.string(),
  mine: z.boolean(),
  /** False for the sender, and for families while family threads are off. */
  canReply: z.boolean(),
});
export type Yell = z.infer<typeof yellSchema>;

export const yellsResponseSchema = z.object({
  yells: z.array(yellSchema),
  /** How many this coach can still send today; 0 for assistants and families. */
  left: z.number(),
});
export type YellsResponse = z.infer<typeof yellsResponseSchema>;
