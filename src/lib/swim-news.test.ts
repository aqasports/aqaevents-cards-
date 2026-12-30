import { describe, expect, it } from "vitest";
import {
  latestFamilyPost,
  newsPostInputSchema,
  postMatchesSwimmers,
  selectFamilyNews,
  toNewsPostData,
  type StoredNewsPost,
} from "./swim-news";
import { encodeMemberGroupIds } from "./swim-groups";
import { memberNewsPostSchema } from "./member-contract";

const base = { title: "Gala de fin d'année", body: "Samedi à 10:00 à Azal.", audience: "all" as const };

describe("newsPostInputSchema", () => {
  it("accepts a French post and turns empty optional fields into nothing", () => {
    const parsed = newsPostInputSchema.parse({ ...base, titleAr: "", bodyAr: " ", imageUrl: "", audienceValue: "" });
    expect(toNewsPostData(parsed)).toEqual({
      title: "Gala de fin d'année",
      body: "Samedi à 10:00 à Azal.",
      titleAr: null,
      bodyAr: null,
      imageUrl: null,
      audience: "all",
      audienceValue: null,
      pinned: false,
    });
  });

  it("refuses empty or too long text", () => {
    expect(newsPostInputSchema.safeParse({ ...base, title: " " }).success).toBe(false);
    expect(newsPostInputSchema.safeParse({ ...base, title: "x".repeat(121) }).success).toBe(false);
    expect(newsPostInputSchema.safeParse({ ...base, body: "x".repeat(4001) }).success).toBe(false);
  });

  it("only accepts https image links", () => {
    expect(newsPostInputSchema.safeParse({ ...base, imageUrl: "http://aqa.example/a.jpg" }).success).toBe(false);
    expect(newsPostInputSchema.safeParse({ ...base, imageUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(newsPostInputSchema.safeParse({ ...base, imageUrl: "https://aqa.example/a.jpg" }).success).toBe(true);
  });

  it("needs a known category or a group for targeted posts, and drops the value for everyone", () => {
    expect(newsPostInputSchema.safeParse({ ...base, audience: "category", audienceValue: "seniors" }).success).toBe(false);
    expect(newsPostInputSchema.safeParse({ ...base, audience: "category", audienceValue: "enfants" }).success).toBe(true);
    expect(newsPostInputSchema.safeParse({ ...base, audience: "group" }).success).toBe(false);
    expect(toNewsPostData(newsPostInputSchema.parse({ ...base, audienceValue: "enfants" })).audienceValue).toBeNull();
  });
});

describe("postMatchesSwimmers", () => {
  const lina = { category: "enfants", groupId: "grp_a", notes: null };
  const twoGroups = { category: "enfants", groupId: "grp_a", notes: encodeMemberGroupIds("", ["grp_a", "grp_c"]) };

  it("matches everyone, the category and the primary or secondary group", () => {
    expect(postMatchesSwimmers({ audience: "all", audienceValue: null }, [lina])).toBe(true);
    expect(postMatchesSwimmers({ audience: "category", audienceValue: "enfants" }, [lina])).toBe(true);
    expect(postMatchesSwimmers({ audience: "category", audienceValue: "homme" }, [lina])).toBe(false);
    expect(postMatchesSwimmers({ audience: "group", audienceValue: "grp_a" }, [lina])).toBe(true);
    expect(postMatchesSwimmers({ audience: "group", audienceValue: "grp_c" }, [lina])).toBe(false);
    expect(postMatchesSwimmers({ audience: "group", audienceValue: "grp_c" }, [twoGroups])).toBe(true);
  });

  it("matches when any child of the family is in the audience", () => {
    const brother = { category: "homme", groupId: "grp_h", notes: null };
    expect(postMatchesSwimmers({ audience: "category", audienceValue: "homme" }, [lina, brother])).toBe(true);
  });

  it("never shows a targeted post to a family without swimmers", () => {
    expect(postMatchesSwimmers({ audience: "category", audienceValue: "enfants" }, [])).toBe(false);
  });
});

describe("selectFamilyNews and latestFamilyPost", () => {
  const post = (id: string, overrides: Partial<StoredNewsPost>): StoredNewsPost => ({
    id,
    title: `Post ${id}`,
    body: "Texte",
    titleAr: null,
    bodyAr: null,
    imageUrl: null,
    audience: "all",
    audienceValue: null,
    pinned: false,
    publishedAt: new Date("2026-11-20T10:00:00Z"),
    ...overrides,
  });
  const swimmers = [{ category: "enfants", groupId: "grp_a", notes: null }];

  it("keeps this family's posts, pinned first then newest, in the contract shape", () => {
    const result = selectFamilyNews(
      [
        post("old", { publishedAt: new Date("2026-11-01T10:00:00Z") }),
        post("new", { publishedAt: new Date("2026-11-25T10:00:00Z") }),
        post("pinned", { pinned: true, publishedAt: new Date("2026-10-01T10:00:00Z") }),
        post("men", { audience: "category", audienceValue: "homme" }),
      ],
      swimmers
    );
    expect(result.map((p) => p.id)).toEqual(["pinned", "new", "old"]);
    for (const p of result) expect(memberNewsPostSchema.safeParse(p).success).toBe(true);
  });

  it("gives the newest post for the tab dot and Home, ignoring other families' posts", () => {
    expect(
      latestFamilyPost(
        [
          { audience: "category", audienceValue: "homme", publishedAt: new Date("2026-11-26T10:00:00Z") },
          { audience: "all", audienceValue: null, publishedAt: new Date("2026-11-20T10:00:00Z") },
        ],
        swimmers
      )?.publishedAt.toISOString()
    ).toBe("2026-11-20T10:00:00.000Z");
    expect(latestFamilyPost([], swimmers)).toBeNull();
  });
});
