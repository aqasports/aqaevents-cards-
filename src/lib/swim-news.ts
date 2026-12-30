/**
 * AQA news for the members app: staff input validation, audience matching and the shape members get.
 * Posts are plain text. The app never renders HTML from them.
 */
import { z } from "zod";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import type { MemberNewsPost } from "@/lib/member-contract";

export const NEWS_CATEGORIES = ["homme", "femme", "enfants", "apnea"] as const;
export const NEWS_AUDIENCES = ["all", "category", "group"] as const;
export type NewsAudience = (typeof NEWS_AUDIENCES)[number];

const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

/** What staff send from the ERP form. */
export const newsPostInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(4000),
    titleAr: optionalText(120),
    bodyAr: optionalText(4000),
    imageUrl: z.preprocess(
      emptyToNull,
      z
        .string()
        .trim()
        .max(500)
        .url()
        .refine((url) => url.startsWith("https://"), "Image link must start with https://")
        .nullable()
        .optional()
    ),
    audience: z.enum(NEWS_AUDIENCES),
    audienceValue: optionalText(64),
    pinned: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.audience === "category" && !NEWS_CATEGORIES.includes(value.audienceValue as never)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["audienceValue"], message: "Choose a category" });
    }
    if (value.audience === "group" && !value.audienceValue) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["audienceValue"], message: "Choose a group" });
    }
  });
export type NewsPostInput = z.infer<typeof newsPostInputSchema>;

/** Fields to store from validated input ("all" never keeps an audience value). */
export function toNewsPostData(input: NewsPostInput) {
  return {
    title: input.title,
    body: input.body,
    titleAr: input.titleAr ?? null,
    bodyAr: input.bodyAr ?? null,
    imageUrl: input.imageUrl ?? null,
    audience: input.audience,
    audienceValue: input.audience === "all" ? null : input.audienceValue ?? null,
    pinned: input.pinned ?? false,
  };
}

export interface AudienceSwimmer {
  category: string;
  groupId: string | null;
  notes: string | null;
}

/** True when the post is meant for at least one of these swimmers (primary or secondary group). */
export function postMatchesSwimmers(
  post: { audience: string; audienceValue: string | null },
  swimmers: AudienceSwimmer[]
): boolean {
  if (post.audience === "all") return true;
  if (!post.audienceValue) return false;
  if (post.audience === "category") return swimmers.some((s) => s.category === post.audienceValue);
  if (post.audience === "group") {
    return swimmers.some((s) => decodeMemberGroupIds(s.notes, s.groupId).includes(post.audienceValue as string));
  }
  return false;
}

export interface StoredNewsPost {
  id: string;
  title: string;
  body: string;
  titleAr: string | null;
  bodyAr: string | null;
  imageUrl: string | null;
  audience: string;
  audienceValue: string | null;
  pinned: boolean;
  publishedAt: Date | null;
  authorName?: string | null;
}

/** Posts for this family: matching audience, pinned first, then newest, at most `limit`. */
export function selectFamilyNews(
  posts: StoredNewsPost[],
  swimmers: AudienceSwimmer[],
  limit = 30
): MemberNewsPost[] {
  return posts
    .filter((p) => p.publishedAt && postMatchesSwimmers(p, swimmers))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
    })
    .slice(0, limit)
    .map((p) => ({
      id: p.id,
      title: p.title,
      body: p.body,
      titleAr: p.titleAr,
      bodyAr: p.bodyAr,
      imageUrl: p.imageUrl,
      pinned: p.pinned,
      publishedAt: (p.publishedAt as Date).toISOString(),
      authorName: p.authorName ?? null,
    }));
}

/** Newest published post for this family, or null. */
export function latestFamilyPost<T extends { audience: string; audienceValue: string | null; publishedAt: Date | null }>(
  posts: T[],
  swimmers: AudienceSwimmer[]
): (T & { publishedAt: Date }) | null {
  let latest: (T & { publishedAt: Date }) | null = null;
  for (const p of posts) {
    if (!p.publishedAt || !postMatchesSwimmers(p, swimmers)) continue;
    if (!latest || p.publishedAt > latest.publishedAt) latest = { ...p, publishedAt: p.publishedAt };
  }
  return latest;
}
