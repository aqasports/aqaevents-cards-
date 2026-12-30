"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, ConfirmModal, Input, Textarea } from "@/components/admin/ui";
import type { MediaKind } from "@/lib/feed-contract";
import { FeedModeration } from "./FeedModeration";
import { formatDate } from "./format-date";
import { PostFilesField, type PostFile } from "./PostFilesField";

interface NewsPostRow {
  id: string;
  title: string;
  body: string;
  bodyAr: string | null;
  /** Null when the title only repeats the text. */
  ownTitle: string | null;
  ownTitleAr: string | null;
  /** Picture link of posts older than the uploads. */
  imageUrl: string | null;
  media: Array<{ id: string; kind: MediaKind; url: string; posterUrl: string | null }>;
  likes: number;
  comments: number;
  audience: string;
  status: "draft" | "published" | "archived" | string;
  pinned: boolean;
  publishedAt: string | null;
  notifiedAt: string | null;
  updatedAt: string;
  /** The coach who wrote it in the coach app; null for staff posts. */
  authorName?: string | null;
}

interface FormState {
  title: string;
  body: string;
  titleAr: string;
  bodyAr: string;
  pinned: boolean;
  notify: boolean;
}

const EMPTY_FORM: FormState = {
  title: "",
  body: "",
  titleAr: "",
  bodyAr: "",
  pinned: false,
  notify: true,
};

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-800 text-slate-300 border-white/10",
  published: "bg-emerald-950/60 text-emerald-300 border-emerald-500/40",
  archived: "bg-amber-950/60 text-amber-300 border-amber-500/40",
};

const VIEWS = [
  ["posts", "Posts"],
  ["reported", "Reported comments"],
  ["all", "All comments"],
  ["yells", "YELL"],
] as const;

/**
 * The AQA feed, the same for all coaches and families: write, preview, publish (optional push, sent
 * once), archive, and hide comments or YELLs.
 * Loads when the tab is opened; no polling.
 */
export function NewsDesk() {
  const [posts, setPosts] = useState<NewsPostRow[] | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("posts");
  const [files, setFiles] = useState<PostFile[]>([]);
  const [mediaReady, setMediaReady] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/swim/news");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPosts(data.posts as NewsPostRow[]);
      setMediaReady(Boolean(data.mediaReady));
      return data.posts as NewsPostRow[];
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the posts");
    }
    return null;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const startNew = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setFiles([]);
    setNotice(null);
  };

  const filesOf = (post: NewsPostRow): PostFile[] =>
    post.media.map((m) => ({ key: m.id, kind: m.kind, previewUrl: m.url, value: { id: m.id }, progress: 1, error: null }));

  const startEdit = (post: NewsPostRow) => {
    setEditingId(post.id);
    setForm({
      title: post.ownTitle ?? "",
      body: post.body,
      titleAr: post.ownTitleAr ?? "",
      bodyAr: post.bodyAr ?? "",
      pinned: post.pinned,
      notify: !post.notifiedAt,
    });
    setFiles(filesOf(post));
    setNotice(null);
  };

  const editingPost = editingId ? posts?.find((p) => p.id === editingId) ?? null : null;

  const uploading = files.some((f) => !f.value && !f.error);
  const failedFiles = files.some((f) => f.error);
  // Written for one group or category before the feed was general: it stays out of the apps' feed.
  const oldGroupPost = Boolean(editingPost && editingPost.audience !== "all");

  const submit = async (action: "save" | "publish") => {
    if (!form) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const post = {
      title: form.title,
      body: form.body,
      titleAr: form.titleAr,
      bodyAr: form.bodyAr,
      pinned: form.pinned,
      media: files.flatMap((f) => (f.value ? [f.value] : [])),
    };
    try {
      const res = await fetch(editingId ? `/api/admin/swim/news/${encodeURIComponent(editingId)}` : "/api/admin/swim/news", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "publish" ? { action, post, notify: form.notify } : { action, post }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNotice(
        action === "publish"
          ? form.notify && !editingPost?.notifiedAt
            ? "Published. Families and coaches are being notified."
            : "Published."
          : "Saved."
      );
      // Uploaded files now have ids of their own: saving again must keep them, not add them twice.
      const saved = (await load())?.find((p) => p.id === data.post.id);
      setEditingId(data.post.id);
      if (saved) setFiles(filesOf(saved));
      else setForm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save the post");
    } finally {
      setSaving(false);
    }
  };

  const archive = async (postId: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/news/${encodeURIComponent(postId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive the post");
    }
  };

  const removeDraft = async (postId: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/swim/news/${encodeURIComponent(postId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (editingId === postId) {
        setEditingId(null);
        setForm(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete the draft");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">AQA feed (both apps)</h2>
          <p className="text-xs text-slate-400 mt-1">
            Every published post is seen by all families and all coaches.
          </p>
        </div>
        {view === "posts" && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Refresh
            </Button>
            <Button size="sm" onClick={startNew}>
              New post
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {VIEWS.map(([key, label]) => (
          <Button key={key} size="sm" variant={view === key ? "primary" : "secondary"} aria-pressed={view === key} onClick={() => setView(key)}>
            {label}
          </Button>
        ))}
      </div>

      {view !== "posts" && <FeedModeration key={view} view={view} />}

      <div className="space-y-4" hidden={view !== "posts"}>
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {form && (
        <div className="p-4 rounded-2xl bg-slate-900/80 border border-cyan-500/30 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">{editingId ? "Edit post" : "New post"}</h3>
            <Input
              label="Title (French, optional)"
              value={form.title}
              maxLength={120}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <Textarea
              label="Text (French)"
              value={form.body}
              maxLength={4000}
              rows={6}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
            <Input
              label="Title (Arabic, optional)"
              dir="rtl"
              value={form.titleAr}
              maxLength={120}
              onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
            />
            <Textarea
              label="Text (Arabic, optional)"
              dir="rtl"
              value={form.bodyAr}
              maxLength={4000}
              rows={4}
              onChange={(e) => setForm({ ...form, bodyAr: e.target.value })}
            />
            <PostFilesField key={editingId ?? "new"} files={files} onChange={setFiles} ready={mediaReady} />

            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={form.pinned}
                onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
                className="h-4 w-4 accent-cyan-500"
              />
              Pin at the top of the feed
            </label>
            {editingPost?.notifiedAt ? (
              <p className="text-xs text-slate-400">Families and coaches were notified on {formatDate(editingPost.notifiedAt)}. Edits are not notified again.</p>
            ) : (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={form.notify}
                  onChange={(e) => setForm({ ...form, notify: e.target.checked })}
                  className="h-4 w-4 accent-cyan-500"
                />
                Notify families and coaches when publishing
              </label>
            )}

            {oldGroupPost && (
              <Alert tone="warning">
                This older post was written for one group, so it is not in the feed. To show it to everyone, write a new post.
              </Alert>
            )}
            {failedFiles && <Alert tone="danger">Remove the files that could not be uploaded, then save.</Alert>}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setForm(null)}>
                Close
              </Button>
              {editingPost?.status !== "published" && (
                <Button variant="secondary" size="sm" loading={saving} disabled={uploading || failedFiles} onClick={() => void submit("save")}>
                  Save draft
                </Button>
              )}
              {editingPost?.status === "published" ? (
                <Button size="sm" loading={saving} disabled={uploading || failedFiles} onClick={() => void submit("save")}>
                  Save changes
                </Button>
              ) : oldGroupPost ? null : (
                <Button size="sm" loading={saving} disabled={uploading || failedFiles} onClick={() => void submit("publish")}>
                  {uploading ? "Uploading..." : "Publish"}
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Preview</h3>
            {[
              { lang: "fr", title: form.title, body: form.body },
              { lang: "ar", title: form.titleAr || form.title, body: form.bodyAr || form.body },
            ].map((preview) => (
              <div
                key={preview.lang}
                dir={preview.lang === "ar" ? "rtl" : "ltr"}
                className="rounded-2xl bg-[#0B1120] border border-white/10 p-4 space-y-2"
              >
                <p className="text-xs text-slate-400">{preview.lang === "ar" ? "العربية" : "Français"}</p>
                {preview.title && <p className="text-sm font-bold text-white">{preview.title}</p>}
                <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">{preview.body}</p>
                {files[0] || editingPost?.imageUrl ? (
                  <div className="relative">
                    {files[0]?.kind === "video" ? (
                      <video src={files[0].previewUrl} controls muted playsInline preload="metadata" className="w-full max-h-72 rounded-xl bg-black" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={files[0]?.previewUrl ?? editingPost?.imageUrl ?? ""} alt="" className="w-full max-h-72 object-contain rounded-xl bg-black" />
                    )}
                    {files.length > 1 && (
                      <span className="absolute top-2 end-2 rounded-full bg-black/75 px-2 py-0.5 text-xs font-semibold text-white">1/{files.length}</span>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}

      {!posts ? (
        <p className="text-xs text-slate-400">Loading...</p>
      ) : posts.length === 0 ? (
        <p className="text-xs text-slate-400">No post yet.</p>
      ) : (
        <ul className="space-y-2">
          {posts.map((post) => (
            <li key={post.id} className="p-3 rounded-xl bg-slate-900/70 border border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p dir="auto" className="text-sm font-semibold text-white truncate">
                  {post.title}
                </p>
                <p className="text-xs text-slate-400">
                  {post.pinned ? "Pinned - " : ""}
                  {post.authorName ? `Coach ${post.authorName}` : "AQA"} - {post.status === "published" ? `published ${formatDate(post.publishedAt)}` : `updated ${formatDate(post.updatedAt)}`}
                  {post.notifiedAt ? " - notified" : ""}
                  {post.status === "published" ? ` - likes: ${post.likes}, comments: ${post.comments}` : ""}
                  {post.media.length ? ` - photos and videos: ${post.media.length}` : ""}
                  {post.audience !== "all" ? " - not in the feed (older post for one group)" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${STATUS_STYLE[post.status] ?? STATUS_STYLE.draft}`}>
                  {post.status}
                </span>
                <Button variant="secondary" size="sm" onClick={() => startEdit(post)}>
                  Edit
                </Button>
                {post.status === "published" && (
                  <Button variant="secondary" size="sm" onClick={() => void archive(post.id)}>
                    Archive
                  </Button>
                )}
                {post.status === "draft" && (
                  <Button variant="danger" size="sm" onClick={() => setDeletingId(post.id)}>
                    Delete draft
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      </div>

      <ConfirmModal
        isOpen={deletingId !== null}
        isDanger
        title="Delete this draft?"
        message="The draft is removed for good. It was never published."
        confirmLabel="Delete draft"
        onCancel={() => setDeletingId(null)}
        onConfirm={() => {
          if (deletingId) void removeDraft(deletingId);
          setDeletingId(null);
        }}
      />
    </div>
  );
}
