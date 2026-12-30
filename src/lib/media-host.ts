import crypto from "crypto";
import type { MediaKind, MediaSignRequest, MediaSignResponse, UploadedMedia } from "@/lib/feed-contract";

/**
 * Photos, GIFs and videos live on Cloudinary. Phones and the ERP upload straight to it with a
 * signature made here (Netlify refuses bodies above 6 MB), so the secret never leaves the server.
 * Signatures: https://cloudinary.com/documentation/signatures and /response_signatures
 */

interface MediaHost {
  cloud: string;
  key: string;
  secret: string;
}

function mediaHost(): MediaHost | null {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const key = process.env.CLOUDINARY_API_KEY?.trim();
  const secret = process.env.CLOUDINARY_API_SECRET?.trim();
  return cloud && key && secret ? { cloud, key, secret } : null;
}

export function mediaReady(): boolean {
  return mediaHost() !== null;
}

const FOLDER = { post: "aqa/feed", photo: "aqa/coaches" } as const;
const FORMATS: Record<MediaKind, string> = {
  image: "jpg,jpeg,png,webp,heic,heif",
  gif: "gif",
  video: "mp4,mov,webm,3gp",
};

/** Sorted name=value pairs, then the secret with no separator. */
export function signParams(params: Record<string, string | number>, secret: string, algorithm = "sha1"): string {
  const text = Object.keys(params)
    .sort()
    .map((name) => `${name}=${params[name]}`)
    .join("&");
  return crypto.createHash(algorithm).update(text + secret).digest("hex");
}

/** Form fields for one upload, valid one hour, or null when no media account is connected. */
export function signUpload({ purpose, kind }: MediaSignRequest): MediaSignResponse | null {
  const host = mediaHost();
  if (!host) return null;
  const params = {
    allowed_formats: FORMATS[kind],
    overwrite: "false",
    public_id: `${FOLDER[purpose]}/${crypto.randomUUID()}`,
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${host.cloud}/${kind === "video" ? "video" : "image"}/upload`,
    fields: { ...params, api_key: host.key, signature: signParams(params, host.secret) },
  };
}

/** True when the media host itself confirmed this file, in the right folder of our own account. */
export function isOurUpload(media: UploadedMedia, purpose: MediaSignRequest["purpose"]): boolean {
  const host = mediaHost();
  if (!host || !media.publicId.startsWith(`${FOLDER[purpose]}/`)) return false;
  const expected = signParams(
    { public_id: media.publicId, version: media.version },
    host.secret,
    media.signature.length === 64 ? "sha256" : "sha1"
  );
  const given = Buffer.from(media.signature.toLowerCase());
  return given.length === expected.length && crypto.timingSafeEqual(given, Buffer.from(expected));
}

/** Addresses of a stored file. Images are resized by the host; videos play as the phone compressed them. */
export function mediaUrls(media: { kind: string; publicId: string; version: number }): { url: string; posterUrl: string | null } {
  const cloud = mediaHost()?.cloud;
  if (!cloud) return { url: "", posterUrl: null };
  const base = `https://res.cloudinary.com/${encodeURIComponent(cloud)}`;
  const file = `v${media.version}/${media.publicId}`;
  if (media.kind === "video") {
    return {
      url: `${base}/video/upload/${file}.mp4`,
      posterUrl: `${base}/video/upload/so_0,c_limit,w_1080,q_auto/${file}.jpg`,
    };
  }
  const resize = media.kind === "gif" ? "c_limit,w_720,q_auto,fl_awebp" : "c_limit,w_1080,q_auto";
  return { url: `${base}/image/upload/${resize}/${file}.webp`, posterUrl: null };
}

export function coachPhotoUrl(coach: { photoPublicId?: string | null; photoVersion?: number | null } | null | undefined): string | null {
  const cloud = mediaHost()?.cloud;
  if (!cloud || !coach?.photoPublicId || !coach.photoVersion) return null;
  return `https://res.cloudinary.com/${encodeURIComponent(cloud)}/image/upload/c_fill,w_256,h_256,q_auto/v${coach.photoVersion}/${coach.photoPublicId}.webp`;
}
