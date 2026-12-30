"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/admin/ui";
import { FEED_MEDIA_MAX, type MediaKind, type UploadedMedia } from "@/lib/feed-contract";
import { kindOfFile, POST_FILE_TYPES, uploadPostFile } from "./post-files";

/** One file of the post being written, in the order readers see it. */
export interface PostFile {
  key: string;
  kind: MediaKind;
  previewUrl: string;
  /** A file already on the post, or one just uploaded; null while it uploads or when it failed. */
  value: { id: string } | UploadedMedia | null;
  progress: number;
  error: string | null;
}

const ROUND = "h-8 w-8 rounded-full bg-black/75 text-white text-sm font-bold disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400";

/** Photos, GIFs and videos of a post: add, order, remove. */
export function PostFilesField({
  files,
  onChange,
  ready,
}: {
  files: PostFile[];
  onChange: Dispatch<SetStateAction<PostFile[]>>;
  /** False until the media account is connected. */
  ready: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const uploads = useRef(new Map<string, { stop: AbortController; url: string }>());

  // Leaving the form stops what is still uploading and frees the previews.
  useEffect(() => {
    const running = uploads.current;
    return () => {
      running.forEach(({ stop, url }) => {
        stop.abort();
        URL.revokeObjectURL(url);
      });
      running.clear();
    };
  }, []);

  const change = (key: string, part: Partial<PostFile>) =>
    onChange((prev) => prev.map((f) => (f.key === key ? { ...f, ...part } : f)));

  const add = async (chosen: File[]) => {
    const added = chosen.slice(0, FEED_MEDIA_MAX - files.length).map((file) => {
      const kind = kindOfFile(file);
      const url = URL.createObjectURL(file);
      const entry: PostFile = {
        key: crypto.randomUUID(),
        kind: kind ?? "image",
        previewUrl: url,
        value: null,
        progress: 0,
        error: kind ? null : "Only JPG, PNG, WebP, GIF and MP4 files can be posted.",
      };
      const stop = new AbortController();
      uploads.current.set(entry.key, { stop, url });
      return { file, entry, stop, supported: Boolean(kind) };
    });
    onChange((prev) => [...prev, ...added.map((a) => a.entry)]);
    // One after the other: ten videos at once would make each of them slower.
    for (const { file, entry, stop, supported } of added) {
      if (!supported || stop.signal.aborted) continue;
      try {
        const value = await uploadPostFile(file, entry.kind, entry.previewUrl, (progress) => change(entry.key, { progress }), stop.signal);
        change(entry.key, { value, progress: 1 });
      } catch (err) {
        if (!stop.signal.aborted) change(entry.key, { error: err instanceof Error ? err.message : "The upload failed. Try again." });
      }
    }
  };

  const remove = (key: string) => {
    const upload = uploads.current.get(key);
    upload?.stop.abort();
    if (upload) URL.revokeObjectURL(upload.url);
    uploads.current.delete(key);
    onChange((prev) => prev.filter((f) => f.key !== key));
  };

  const move = (index: number, by: number) =>
    onChange((prev) => {
      const next = [...prev];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-[var(--foreground)]">Photos, GIFs and videos</p>
      {files.length > 0 && (
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {files.map((file, index) => (
            <li key={file.key} className="relative aspect-square overflow-hidden rounded-xl bg-slate-950 border border-white/10">
              {file.kind === "video" ? (
                <video src={file.previewUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={file.previewUrl} alt={`File ${index + 1}`} className="h-full w-full object-cover" />
              )}
              <div className="absolute top-1.5 inset-x-1.5 flex justify-between">
                <span className="flex gap-1">
                  <button type="button" className={ROUND} disabled={index === 0} aria-label={`Move file ${index + 1} earlier`} onClick={() => move(index, -1)}>
                    &lt;
                  </button>
                  <button type="button" className={ROUND} disabled={index === files.length - 1} aria-label={`Move file ${index + 1} later`} onClick={() => move(index, 1)}>
                    &gt;
                  </button>
                </span>
                <button type="button" className={ROUND} aria-label={`Remove file ${index + 1}`} onClick={() => remove(file.key)}>
                  &#215;
                </button>
              </div>
              {file.error ? (
                <p role="alert" className="absolute inset-x-0 bottom-0 bg-rose-950 text-rose-200 text-xs p-2">
                  {file.error}
                </p>
              ) : !file.value ? (
                <p className="absolute inset-x-0 bottom-0 bg-black/80 text-white text-xs p-2" aria-live="polite">
                  {file.progress > 0 ? `Uploading ${Math.round(file.progress * 100)}%` : "Waiting..."}
                </p>
              ) : file.kind !== "image" ? (
                <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white">
                  {file.kind === "video" ? "Video" : "GIF"}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={POST_FILE_TYPES}
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          // The same file can be chosen again after it was removed.
          e.target.value = "";
        }}
      />
      <Button type="button" variant="secondary" size="sm" disabled={!ready || files.length >= FEED_MEDIA_MAX} onClick={() => input.current?.click()}>
        Add photos or videos
      </Button>
      <p className="text-xs text-slate-400">
        {ready
          ? `Up to ${FEED_MEDIA_MAX} files. Videos: MP4, 60 seconds and 50 MB at most.`
          : "The media account is not connected yet: only text can be posted."}
      </p>
    </div>
  );
}
