import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { getVideoMetaData, Video } from "react-native-compressor";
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

export type MediaProblem = "unreadable" | "too_long" | "refused" | "network";
export class MediaError extends Error {
  constructor(public readonly problem: MediaProblem) {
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
async function preparePhoto({ uri, width, height }: Pick): Promise<string> {
  const work = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > PHOTO_MAX) work.resize(width >= height ? { width: PHOTO_MAX } : { height: PHOTO_MAX });
  const image = await work.renderAsync();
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
  const file = result.startsWith("file:") ? result : `file://${result}`;
  const { duration } = await getVideoMetaData(file);
  if (duration * 1000 > FEED_VIDEO_MAX_MS + 1_000) throw new MediaError("too_long");
  return file;
}

/** Straight to the media host: the ERP only signs the permission. */
function send(
  sign: { uploadUrl: string; fields: Record<string, string> },
  kind: MediaKind,
  uri: string,
  onProgress: (share: number) => void,
  stop: Stop
): Promise<UploadedMedia> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    Object.entries(sign.fields).forEach(([key, value]) => form.append(key, value));
    const [name, type] =
      kind === "video" ? ["video.mp4", "video/mp4"] : kind === "gif" ? ["image.gif", "image/gif"] : ["photo.jpg", "image/jpeg"];
    form.append("file", { uri, name, type } as unknown as Blob);

    const xhr = new XMLHttpRequest();
    const fail = (problem: MediaProblem) => {
      stop.now = undefined;
      reject(new MediaError(problem));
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
      if (xhr.status < 200 || xhr.status >= 300) return fail(xhr.status >= 500 ? "network" : "refused");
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
      } catch {
        fail("refused");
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

/** Text key of what went wrong. */
export function mediaErrorKey(err: unknown): string {
  if (err instanceof MediaError) return `media.${err.problem}`;
  if (err instanceof CoachApiError) {
    if (err.isNetworkError) return "media.network";
    if (err.code === "MEDIA_NOT_READY") return "media.not_ready";
    if (err.status === 429) return "posts.rate_limited";
  }
  return "posts.publish_error";
}
