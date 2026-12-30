import { FEED_VIDEO_MAX_MS, uploadedMediaSchema, type MediaKind, type UploadedMedia } from "@/lib/feed-contract";

/** The browser does not compress videos like the phones do, so big files are refused. */
const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
const GIF_MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_MAX_SIDE = 2048;

export const POST_FILE_TYPES = "image/jpeg,image/png,image/webp,image/gif,video/mp4";

export function kindOfFile(file: File): MediaKind | null {
  if (file.type === "image/gif") return "gif";
  if (file.type === "video/mp4") return "video";
  return ["image/jpeg", "image/png", "image/webp"].includes(file.type) ? "image" : null;
}

/** Redrawn as JPEG: smaller, and the place written inside the photo by the phone is left out. */
async function preparePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("This photo cannot be read. Use a JPG or PNG file.");
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (context) {
    // JPEG has no transparency: without this, a transparent logo gets a black background.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!context || !blob) throw new Error("This photo cannot be read. Use a JPG or PNG file.");
  return blob;
}

/** A video this browser cannot open would not play on many phones either. */
function checkVideo(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (!video.videoWidth) reject(new Error("This video cannot be played. Save it as a standard MP4 (H.264)."));
      else if (video.duration * 1000 > FEED_VIDEO_MAX_MS + 1_000) reject(new Error("This video is longer than 60 seconds. Cut it, then add it again."));
      else resolve();
    };
    video.onerror = () => reject(new Error("This video cannot be played. Save it as a standard MP4 (H.264)."));
    video.src = url;
  });
}

function send(uploadUrl: string, form: FormData, onProgress: (share: number) => void, signal: AbortSignal): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", uploadUrl);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) return reject(new Error("The file was refused. Try another one."));
      try {
        resolve(JSON.parse(xhr.responseText));
      } catch {
        reject(new Error("The file was refused. Try another one."));
      }
    };
    xhr.onerror = () => reject(new Error("Connection lost during the upload. Try again."));
    xhr.onabort = () => reject(new Error("Stopped."));
    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

/** Checks one file, then sends it straight to the media host: the ERP only signs the permission. */
export async function uploadPostFile(
  file: File,
  kind: MediaKind,
  previewUrl: string,
  onProgress: (share: number) => void,
  signal: AbortSignal
): Promise<UploadedMedia> {
  if (kind === "video" && file.size > VIDEO_MAX_BYTES) throw new Error("This video is over 50 MB. Make it smaller, or post it from the coach app.");
  if (kind === "gif" && file.size > GIF_MAX_BYTES) throw new Error("This GIF is over 10 MB. Use a smaller one.");
  if (kind === "video") await checkVideo(previewUrl);
  const body = kind === "image" ? await preparePhoto(file) : file;

  const res = await fetch("/api/admin/swim/media/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ purpose: "post", kind }),
    signal,
  });
  const signed = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(signed.error || "The upload could not start. Try again.");

  const form = new FormData();
  Object.entries(signed.fields as Record<string, string>).forEach(([key, value]) => form.append(key, value));
  form.append("file", body, kind === "video" ? "video.mp4" : kind === "gif" ? "image.gif" : "photo.jpg");
  const answer = await send(signed.uploadUrl, form, onProgress, signal);
  const uploaded = uploadedMediaSchema.safeParse({
    kind,
    publicId: answer.public_id,
    version: answer.version,
    signature: answer.signature,
    width: answer.width,
    height: answer.height,
    durationMs: kind === "video" ? Math.round(Number(answer.duration) * 1000) : null,
  });
  if (!uploaded.success) throw new Error("The file was refused. Try another one.");
  return uploaded.data;
}
