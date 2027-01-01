import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Platform } from "react-native";
import { getVideoMetaData, Video } from "react-native-compressor";
import { ZodError } from "zod";
import { coachApiClient, CoachApiError } from "../api/client";
import { FEED_VIDEO_MAX_MS, uploadedMediaSchema, type MediaKind, type UploadedMedia } from "../contract/feed-contract";

/** A file chosen in the gallery or taken with the camera. */
export interface Pick {
  id: string;
  uri: string;
  kind: MediaKind;
  width: number;
  height: number;
  durationMs: number | null;
}

export type MediaProblem = "unreadable" | "too_long" | "too_big" | "refused" | "network";
export class MediaError extends Error {
  constructor(
    public readonly problem: MediaProblem,
    /** In the words of the media host. */
    public readonly reason = ""
  ) {
    super(problem);
  }
}

/** Lets the coach stop a long upload. */
export interface Stop {
  stopped: boolean;
  now?: () => void;
}

const PHOTO_MAX = 2048;
const VIDEO_MAX = 960;

/** Redrawn as JPEG: smaller, and the place written inside the photo by the phone is left out. */
async function preparePhoto({ uri }: Pick): Promise<string> {
  // The size the phone lists can be missing or turned: only the opened photo is sure.
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  const { width, height } = image;
  if (Math.max(width, height) > PHOTO_MAX) {
    image = await ImageManipulator.manipulate(image)
      .resize(width >= height ? { width: PHOTO_MAX } : { height: PHOTO_MAX })
      .renderAsync();
  }
  return (await image.saveAsync({ compress: 0.82, format: SaveFormat.JPEG })).uri;
}

async function prepareVideo(uri: string, onProgress: (share: number) => void, stop: Stop): Promise<string> {
  let job = "";
  stop.now = () => Video.cancelCompression(job);
  const result = await Video.compress(
    uri,
    {
      compressionMethod: "auto",
      maxSize: VIDEO_MAX,
      minimumFileSizeForCompress: 0,
      // The default copies where the video was filmed into the new file.
      preserveMetadata: false,
      getCancellationId: (id) => {
        job = id;
      },
    },
    onProgress
  );
  stop.now = undefined;
  // The original must never leave the phone in place of the new file.
  if (!result || result === uri) throw new MediaError("unreadable");
  const file = /^(file|blob):/.test(result) ? result : `file://${result}`;
  const { duration } = await getVideoMetaData(file);
  if (duration * 1000 > FEED_VIDEO_MAX_MS + 1_000) throw new MediaError("too_long");
  return file;
}

/** The sentence of the media host: {"error":{"message":"..."}}. */
function refusal(answer: string): string {
  try {
    return String((JSON.parse(answer) as { error?: { message?: unknown } }).error?.message ?? "").slice(0, 140);
  } catch {
    return "";
  }
}

/** Straight to the media host: the ERP only signs the permission. */
async function send(
  sign: { uploadUrl: string; fields: Record<string, string> },
  kind: MediaKind,
  uri: string,
  onProgress: (share: number) => void,
  stop: Stop
): Promise<UploadedMedia> {
  // Windows sends the file itself; a phone sends its address and the system reads it.
  const onDisk = Platform.OS === "web" ? await (await fetch(uri)).blob() : null;
  return new Promise((resolve, reject) => {
    const form = new FormData();
    Object.entries(sign.fields).forEach(([key, value]) => form.append(key, value));
    const [name, type] =
      kind === "video" ? ["video.mp4", "video/mp4"] : kind === "gif" ? ["image.gif", "image/gif"] : ["photo.jpg", "image/jpeg"];
    if (onDisk) form.append("file", onDisk, name);
    else form.append("file", { uri, name, type } as unknown as Blob);

    const xhr = new XMLHttpRequest();
    const fail = (problem: MediaProblem, reason?: string) => {
      stop.now = undefined;
      reject(new MediaError(problem, reason));
    };
    stop.now = () => xhr.abort();
    xhr.open("POST", sign.uploadUrl);
    xhr.timeout = 5 * 60_000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => fail("network");
    xhr.ontimeout = () => fail("network");
    xhr.onabort = () => fail("network");
    xhr.onload = () => {
      stop.now = undefined;
      if (xhr.status >= 500) return fail("network");
      if (xhr.status < 200 || xhr.status >= 300) {
        const words = refusal(xhr.responseText);
        return fail(xhr.status === 413 || /too large/i.test(words) ? "too_big" : "refused", `${xhr.status} ${words}`.trim());
      }
      try {
        const answer = JSON.parse(xhr.responseText) as Record<string, unknown>;
        resolve(
          uploadedMediaSchema.parse({
            kind,
            publicId: answer.public_id,
            version: answer.version,
            signature: answer.signature,
            width: answer.width,
            height: answer.height,
            durationMs: kind === "video" ? Math.round(Number(answer.duration) * 1000) : null,
          })
        );
      } catch (err) {
        fail("refused", err instanceof ZodError ? `answer: ${err.issues.map((i) => i.path.join(".")).join(", ")}` : "answer");
      }
    };
    xhr.send(form);
  });
}

/** Prepares one file and sends it. `onProgress` goes from 0 to 1 over both. */
export async function uploadMedia(
  pick: Pick,
  purpose: "post" | "photo",
  onProgress: (share: number) => void,
  stop: Stop = { stopped: false }
): Promise<UploadedMedia> {
  const check = () => {
    if (stop.stopped) throw new MediaError("network");
  };
  // Compressing takes about as long as sending.
  const prepareShare = pick.kind === "video" ? 0.5 : 0;
  let uri = pick.uri;
  try {
    if (pick.kind === "image") uri = await preparePhoto(pick);
    if (pick.kind === "video") uri = await prepareVideo(pick.uri, (p) => onProgress(p * prepareShare), stop);
  } catch (err) {
    check();
    throw err instanceof MediaError ? err : new MediaError("unreadable");
  }
  check();
  const sign = await coachApiClient.signUpload({ purpose, kind: pick.kind });
  check();
  return send(sign, pick.kind, uri, (p) => onProgress(prepareShare + p * (1 - prepareShare)), stop);
}

/** What went wrong, for the coach. `other` is the text key for a problem that is not about the file. */
export function mediaErrorText(
  err: unknown,
  t: (key: string, params?: Record<string, string>) => string,
  other = "posts.publish_error"
): string {
  if (err instanceof MediaError) return t(`media.${err.problem}`, { reason: err.reason || "?" });
  if (err instanceof CoachApiError) {
    if (err.isNetworkError) return t("media.network");
    if (err.code === "MEDIA_NOT_READY") return t("media.not_ready");
    if (err.status === 429) return t("posts.rate_limited");
  }
  return t(other);
}
