import type { MemberNewsPost } from "../contract";
import type { SupportedLocale } from "./translations";

/** Arabic version when the app is in Arabic and the post has one; otherwise the French text. */
export function newsText(post: MemberNewsPost, locale: SupportedLocale): { title: string; body: string } {
  if (locale === "ar") {
    return { title: post.titleAr || post.title, body: post.bodyAr || post.body };
  }
  return { title: post.title, body: post.body };
}
