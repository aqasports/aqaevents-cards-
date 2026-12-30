import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { coachPhotoUrl, isOurUpload, mediaReady, mediaUrls, signParams, signUpload } from "./media-host";

const VARS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
const before = VARS.map((v) => process.env[v]);

beforeEach(() => {
  process.env.CLOUDINARY_CLOUD_NAME = "aqa-test";
  process.env.CLOUDINARY_API_KEY = "111";
  process.env.CLOUDINARY_API_SECRET = "abcd";
});
afterEach(() => VARS.forEach((v, i) => (before[i] === undefined ? delete process.env[v] : (process.env[v] = before[i]))));

const upload = (over: object = {}) => {
  const publicId = "aqa/feed/f1";
  return {
    kind: "image" as const,
    publicId,
    version: 1315060510,
    signature: signParams({ public_id: publicId, version: 1315060510 }, "abcd"),
    width: 100,
    height: 100,
    durationMs: null,
    ...over,
  };
};

describe("media host", () => {
  it("signs like the Cloudinary documentation and its Node SDK", () => {
    expect(signParams({ timestamp: 1315060510 }, "abcd")).toBe("a21ad0f63beb4de2e5575204b79ab90bffb02c10");
    // Upload answers: the documented string, hashed here. The hash printed on that page does not match its own string.
    const answer = crypto.createHash("sha1").update("public_id=sample&version=1315060510abcd").digest("hex");
    expect(signParams({ version: 1315060510, public_id: "sample" }, "abcd")).toBe(answer);
  });

  it("never sends the secret, and signs exactly the fields it sends", () => {
    const signed = signUpload({ purpose: "post", kind: "video" })!;
    expect(signed.uploadUrl).toBe("https://api.cloudinary.com/v1_1/aqa-test/video/upload");
    expect(JSON.stringify(signed)).not.toContain("abcd\"");
    const { api_key, signature, ...params } = signed.fields;
    expect(api_key).toBe("111");
    expect(signature).toBe(signParams(params, "abcd"));
    expect(params.public_id).toMatch(/^aqa\/feed\/[0-9a-f-]{36}$/);
    expect(params.overwrite).toBe("false");
  });

  it("accepts only files the host confirmed, in the folder of their purpose", () => {
    expect(isOurUpload(upload(), "post")).toBe(true);
    expect(isOurUpload(upload(), "photo")).toBe(false);
    expect(isOurUpload(upload({ version: 1315060511 }), "post")).toBe(false);
    expect(isOurUpload(upload({ publicId: "aqa/feed/other" }), "post")).toBe(false);
    expect(isOurUpload(upload({ signature: "0".repeat(40) }), "post")).toBe(false);
  });

  it("stays off without an account", () => {
    delete process.env.CLOUDINARY_API_SECRET;
    expect(mediaReady()).toBe(false);
    expect(signUpload({ purpose: "post", kind: "image" })).toBeNull();
    expect(isOurUpload(upload(), "post")).toBe(false);
    expect(coachPhotoUrl({ photoPublicId: "aqa/coaches/a", photoVersion: 2 })).toBeNull();
  });

  it("gives a video its first image", () => {
    const urls = mediaUrls({ kind: "video", publicId: "aqa/feed/v", version: 7 });
    expect(urls.url).toBe("https://res.cloudinary.com/aqa-test/video/upload/v7/aqa/feed/v.mp4");
    expect(urls.posterUrl).toContain("so_0");
  });
});
