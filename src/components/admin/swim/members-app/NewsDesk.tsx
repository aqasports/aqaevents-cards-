"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input, Textarea } from "@/components/admin/ui";

interface NewsPostRow {
  id: string;
  title: string;
  body: string;
  titleAr: string | null;
  bodyAr: string | null;
  imageUrl: string | null;
  audience: "all" | "category" | "group" | string;
  audienceValue: string | null;
  status: "draft" | "published" | "archived" | string;
  pinned: boolean;
  publishedAt: string | null;
  notifiedAt: string | null;
  updatedAt: string;
  /** The coach who wrote it in the coach app; null for staff posts. */
  authorName?: string | null;
}

interface GroupRef {
  id: string;
  name: string;
  category: string;
}

interface FormState {
  title: string;
  body: string;
  titleAr: string;
  bodyAr: string;
  imageUrl: string;
  audience: "all" | "category" | "group";
  audienceValue: string;
  pinned: boolean;
  notify: boolean;
}

const EMPTY_FORM: FormState = {
  title: "",
  body: "",
  titleAr: "",
  bodyAr: "",
  imageUrl: "",
  audience: "all",
  audienceValue: "",
  pinned: false,
  notify: true,
};

const CATEGORY_LABELS: Record<string, string> = {
  homme: "Hommes",
  femme: "Femmes",
  enfants: "Enfants",
  apnea: "Apnee",
};

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-800 text-slate-300 border-white/10",
  published: "bg-emerald-950/60 text-emerald-300 border-emerald-500/40",
  archived: "bg-amber-950/60 text-amber-300 border-amber-500/40",
};

function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * AQA news for the members app: write, preview, publish (optional push, sent once), archive.
 * Loads when the tab is opened; no polling.
 */
export function NewsDesk() {
  const [posts, setPosts] = useState<NewsPostRow[] | null>(null);
  const [groups, setGroups] = useState<GroupRef[]>([]);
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
      setGroups(data.groups as GroupRef[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load news");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const startNew = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setNotice(null);
  };

  const startEdit = (post: NewsPostRow) => {
    setEditingId(post.id);
    setForm({
      title: post.title,
      body: post.body,
      titleAr: post.titleAr ?? "",
      bodyAr: post.bodyAr ?? "",
      imageUrl: post.imageUrl ?? "",
      audience: post.audience === "category" || post.audience === "group" ? post.audience : "all",
      audienceValue: post.audienceValue ?? "",
      pinned: post.pinned,
      notify: !post.notifiedAt,
    });
    setNotice(null);
  };

  const editingPost = editingId ? posts?.find((p) => p.id === editingId) ?? null : null;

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
      imageUrl: form.imageUrl,
      audience: form.audience,
      audienceValue: form.audience === "all" ? "" : form.audienceValue,
      pinned: form.pinned,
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
            ? "Published. Members are being notified."
            : "Published."
          : "Saved."
      );
      setEditingId(data.post.id);
      await load();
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

  const audienceLabel = (post: Pick<NewsPostRow, "audience" | "audienceValue">) => {
    if (post.audience === "category") return `Category: ${CATEGORY_LABELS[post.audienceValue ?? ""] ?? post.audienceValue}`;
    if (post.audience === "group") {
      return `Group: ${groups.find((g) => g.id === post.audienceValue)?.name ?? "archived group"}`;
    }
    return "Everyone";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Actualites (members app)</h2>
          <p className="text-xs text-slate-400 mt-1">
            Plain text in French, with an optional Arabic version. Published posts appear in the AQA Swim app.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
          <Button size="sm" onClick={startNew}>
            New post
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">{error}</div>
      )}
      {notice && (
        <div className="p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 text-xs" aria-live="polite">
          {notice}
        </div>
      )}

      {form && (
        <div className="p-4 rounded-2xl bg-slate-900/80 border border-cyan-500/30 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">{editingId ? "Edit post" : "New post"}</h3>
            <Input
              label="Title (French)"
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
            <Input
              label="Image link (optional, https)"
              value={form.imageUrl}
              maxLength={500}
              placeholder="https://"
              onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            />

            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm">
                <span className="mb-1.5 block font-medium text-[var(--foreground)]">Audience</span>
                <select
                  value={form.audience}
                  onChange={(e) =>
                    setForm({ ...form, audience: e.target.value as FormState["audience"], audienceValue: "" })
                  }
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)]"
                >
                  <option value="all">Everyone</option>
                  <option value="category">One category</option>
                  <option value="group">One group</option>
                </select>
              </label>
              {form.audience !== "all" && (
                <label className="block text-sm">
                  <span className="mb-1.5 block font-medium text-[var(--foreground)]">
                    {form.audience === "category" ? "Category" : "Group"}
                  </span>
                  <select
                    value={form.audienceValue}
                    onChange={(e) => setForm({ ...form, audienceValue: e.target.value })}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)]"
                  >
                    <option value="">Choose...</option>
                    {form.audience === "category"
                      ? Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))
                      : groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({CATEGORY_LABELS[g.category] ?? g.category})
                          </option>
                        ))}
                  </select>
                </label>
              )}
            </div>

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
              <p className="text-xs text-slate-400">Members were notified on {formatDate(editingPost.notifiedAt)}. Edits are not notified again.</p>
            ) : (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={form.notify}
                  onChange={(e) => setForm({ ...form, notify: e.target.checked })}
                  className="h-4 w-4 accent-cyan-500"
                />
                Notify members by push when publishing
              </label>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setForm(null)}>
                Close
              </Button>
              {editingPost?.status !== "published" && (
                <Button variant="secondary" size="sm" loading={saving} onClick={() => void submit("save")}>
                  Save draft
                </Button>
              )}
              {editingPost?.status === "published" ? (
                <Button size="sm" loading={saving} onClick={() => void submit("save")}>
                  Save changes
                </Button>
              ) : (
                <Button size="sm" loading={saving} onClick={() => void submit("publish")}>
                  Publish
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
                <p className="text-[11px] uppercase tracking-wide text-cyan-300">{preview.lang === "ar" ? "العربية" : "Francais"}</p>
                {form.imageUrl.startsWith("https://") && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.imageUrl} alt="" className="w-full max-h-48 object-cover rounded-xl" />
                )}
                <p className="text-sm font-bold text-white">{preview.title || "Title"}</p>
                <p className="text-xs text-slate-300 whitespace-pre-wrap">{preview.body || "Text"}</p>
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
                <p className="text-sm font-semibold text-white truncate">
                  {post.pinned ? "[Pinned] " : ""}
                  {post.title}
                </p>
                <p className="text-[11px] text-slate-400">
                  {post.authorName ? `Coach ${post.authorName} - ` : ""}
                  {audienceLabel(post)} - {post.status === "published" ? `published ${formatDate(post.publishedAt)}` : `updated ${formatDate(post.updatedAt)}`}
                  {post.notifiedAt ? " - notified" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_STYLE[post.status] ?? STATUS_STYLE.draft}`}>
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
                  <Button variant="danger" size="sm" onClick={() => void removeDraft(post.id)}>
                    Delete draft
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
