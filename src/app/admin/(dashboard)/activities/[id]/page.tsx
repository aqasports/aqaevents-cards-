"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { formatDate, useLocale } from "@/lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Select,
  Textarea,
  EmptyState,
  ConfirmModal,
} from "@/components/admin/ui";

// ─── Types ────────────────────────────────────────────────────────────────────

type Client = { id: string; fullName: string; balance: number };

type Redemption = {
  id: string;
  clientId: string;
  redeemedAt: string;
  creditsUsed: number;
  client: { id: string; fullName: string; phone: string | null; email: string | null };
  checkIns?: Array<{ id: string; scannedAt: string; status: string }> | null;
};

type SessionExpense = {
  id: string;
  activityExpenseId: string;
  quantity: number;
  amount: number;
  createdAt: string;
  activityExpense: ActivityExpense;
};

type EventSession = {
  id: string;
  sessionDate: string;
  location: string | null;
  capacity: number | null;
  active: boolean;
  clubId?: string | null;
  club?: { id: string; name: string } | null;
  coachId?: string | null;
  coach?: { id: string; name: string } | null;
  redemptions: Redemption[];
  sessionExpenses: SessionExpense[];
  waitlists?: Array<{ id: string; position: number; status: string; createdAt?: string; client?: { fullName: string } }>;
};

type ActivityExpense = {
  id: string;
  name: string;
  amount: number;
  notes: string | null;
  createdAt: string;
};

type GalleryItem = {
  type: "image" | "video";
  url: string;
  caption?: string;
};

type EquipmentItem = {
  name: string;
  type: "provided" | "rent" | "buy";
  price?: number;
  notes?: string;
};

type ActivityDetail = {
  id: string;
  name: string;
  description: string | null;
  creditCost: number;
  imageUrl: string | null;
  places: string | null;
  duration: string | null;
  gallery: string | null;
  equipment: string | null;
  active: boolean;
  eventType: string;
  requiresCheck: boolean;
  clubId?: string | null;
  club?: { id: string; name: string } | null;
  sessions: EventSession[];
  expenses: ActivityExpense[];
  _count: { redemptions: number };
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getActivityImage(nameStr: string, imageUrl: string | null): string {
  if (imageUrl) return imageUrl;
  const name = nameStr.toLowerCase();
  if (name.includes("kayak")) return "https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=1200&q=80";
  if (name.includes("climb")) return "https://images.unsplash.com/photo-1522163182402-834f871fd851?auto=format&fit=crop&w=1200&q=80";
  if (name.includes("bike") || name.includes("biking")) return "https://images.unsplash.com/photo-1484156818044-c040038b0719?auto=format&fit=crop&w=1200&q=80";
  if (name.includes("hik") || name.includes("walk")) return "https://images.unsplash.com/photo-1551632811-561732d1e306?auto=format&fit=crop&w=1200&q=80";
  if (name.includes("paddle") || name.includes("board")) return "https://images.unsplash.com/photo-1517178351167-452c9bad7ad0?auto=format&fit=crop&w=1200&q=80";
  if (name.includes("trail") || name.includes("travers")) return "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1200&q=80";
  return "https://images.unsplash.com/photo-1501854140801-50d01698950b?auto=format&fit=crop&w=1200&q=80";
}

function parseGallery(raw: string | null): GalleryItem[] {
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

function parseEquipment(raw: string | null): EquipmentItem[] {
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

function toInputDateTime(d: string | null | undefined): string {
  if (!d) return "";
  const date = new Date(d);
  const pad = (num: number) => String(num).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ─── Edit Session Modal ────────────────────────────────────────────────────────

function EditSessionModal({
  session,
  clubs,
  coaches,
  predefinedPlaces,
  onClose,
  onSaved,
}: {
  session: EventSession;
  clubs: any[];
  coaches: any[];
  predefinedPlaces: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [sessionDate, setSessionDate] = useState(toInputDateTime(session.sessionDate));
  const [location, setLocation] = useState(session.location ?? "");
  const [capacity, setCapacity] = useState(session.capacity !== null ? String(session.capacity) : "");
  const [clubId, setClubId] = useState(session.clubId ?? "");
  const [coachId, setCoachId] = useState(session.coachId ?? "");
  const [active, setActive] = useState(session.active);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Track initial values so we only send fields the user actually changed
  const initialCoachId = session.coachId ?? "";
  const initialClubId = session.clubId ?? "";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!sessionDate) {
      setError("Please select a date and time.");
      return;
    }

    setSaving(true);
    try {
      // Build payload with only the fields the user actually modified
      // This prevents stale cached JS from accidentally wiping coach/club assignments
      const payload: Record<string, unknown> = {
        sessionDate: new Date(sessionDate).toISOString(),
        location: location.trim() || null,
        capacity: capacity ? parseInt(capacity) : null,
        active,
      };

      // Only include coachId if the user actually changed the coach selection
      if (coachId !== initialCoachId) {
        payload.coachId = coachId || null;
      }

      // Only include clubId if the user actually changed the club selection
      if (clubId !== initialClubId) {
        payload.clubId = clubId || null;
      }

      const res = await fetch(`/api/admin/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      setSaving(false);
      if (res.ok) {
        onSaved();
        onClose();
      } else {
        const data = await res.json();
        setError(data.error ?? "Failed to update event.");
      }
    } catch (err) {
      console.error(err);
      setError("Network error. Please try again.");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
          <h2 className="text-lg font-bold text-[var(--foreground)]">Edit Event</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)] font-bold"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}

          <Input
            label="Date & Time"
            type="datetime-local"
            value={sessionDate}
            onChange={(e) => setSessionDate(e.target.value)}
            required
          />

          <div className="space-y-1.5">
            <Input
              label="Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Oued Fès"
            />
            {predefinedPlaces.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                <span className="text-[10px] text-[var(--muted)] font-medium self-center">Quick Select:</span>
                {predefinedPlaces.map((place, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setLocation(place)}
                    className="text-[10px] bg-[var(--surface-2)] hover:bg-[var(--border)] text-[var(--foreground)] px-2 py-0.5 rounded transition"
                  >
                    {place}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Select
            label="Assigned Coach / Instructor"
            value={coachId}
            onChange={(e) => setCoachId(e.target.value)}
          >
            <option value="">— Select Coach / Instructor —</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          <Select
            label="Partner Club"
            value={clubId}
            onChange={(e) => setClubId(e.target.value)}
          >
            <option value="">— Select Partner Club —</option>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          <Input
            label="Capacity"
            type="number"
            min={1}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            placeholder="e.g. 12"
          />

          <Select
            label="Event Status"
            value={active ? "true" : "false"}
            onChange={(e) => setActive(e.target.value === "true")}
          >
            <option value="true">Active / Past</option>
            <option value="false">Cancelled</option>
          </Select>

          <div className="flex gap-3 pt-4 border-t border-[var(--border)]">
            <Button
              type="submit"
              className="flex-1"
              loading={saving}
            >
              Save Changes
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Image Edit Modal ─────────────────────────────────────────────────────────

function ImageEditModal({
  activityId,
  current,
  onClose,
  onSaved,
}: { activityId: string; current: string | null; onClose: () => void; onSaved: () => void }) {
  const [url, setUrl] = useState(current ?? "");
  const [preview, setPreview] = useState(current ?? "");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    await fetch(`/api/admin/activities/${activityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageUrl: url.trim() || null }),
    });
    setSaving(false);
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <h3 className="font-bold text-[var(--foreground)]">Edit Cover Image</h3>
          <button onClick={onClose} aria-label="Close" className="h-7 w-7 flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-5 space-y-4">
          {preview && (
            <div className="h-44 rounded-xl overflow-hidden bg-[var(--surface-2)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="preview" className="w-full h-full object-cover" onError={() => setPreview("")} />
            </div>
          )}
          <input
            type="url"
            placeholder="https://images.unsplash.com/…"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setPreview(e.target.value); }}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
          />
          <p className="text-[11px] text-[var(--muted)]">Paste any direct image URL (Unsplash, Imgur, etc.)</p>
          <div className="flex gap-3">
            <button onClick={onClose} className="flex-1 rounded-xl border border-[var(--border)] py-2.5 text-sm font-semibold text-[var(--muted)] hover:bg-[var(--surface-2)]">Cancel</button>
            <button onClick={save} disabled={saving} className="flex-1 rounded-xl bg-[var(--primary)] py-2.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60">
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Gallery Manager ──────────────────────────────────────────────────────────

function GalleryManager({
  activityId,
  gallery,
  onSaved,
}: { activityId: string; gallery: GalleryItem[]; onSaved: () => void }) {
  const [items, setItems] = useState<GalleryItem[]>(gallery);
  const [newUrl, setNewUrl] = useState("");
  const [newType, setNewType] = useState<"image" | "video">("image");
  const [newCaption, setNewCaption] = useState("");
  const [saving, setSaving] = useState(false);
  const [lightbox, setLightbox] = useState<GalleryItem | null>(null);

  async function saveGallery(updated: GalleryItem[]) {
    setSaving(true);
    await fetch(`/api/admin/activities/${activityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gallery: JSON.stringify(updated) }),
    });
    setSaving(false);
    onSaved();
  }

  function addItem() {
    if (!newUrl.trim()) return;
    const updated = [...items, { type: newType, url: newUrl.trim(), caption: newCaption.trim() || undefined }];
    setItems(updated);
    saveGallery(updated);
    setNewUrl("");
    setNewCaption("");
  }

  function removeItem(idx: number) {
    const updated = items.filter((_, i) => i !== idx);
    setItems(updated);
    saveGallery(updated);
  }

  return (
    <div className="space-y-4">
      {/* Add form */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
        <p className="text-xs font-bold text-[var(--muted)] uppercase tracking-wide">Add Media</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setNewType("image")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${newType === "image" ? "bg-[var(--primary)] text-white" : "border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface)]"}`}
          >
            <span className="flex items-center justify-center gap-1.5">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75a1.5 1.5 0 00-1.5 1.5v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
              </svg>
              Image
            </span>
          </button>
          <button
            type="button"
            onClick={() => setNewType("video")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${newType === "video" ? "bg-purple-600 text-white" : "border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface)]"}`}
          >
            <span className="flex items-center justify-center gap-1.5">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 20.25h12A2.25 2.25 0 0020.25 18V6A2.25 2.25 0 0018 3.75H6A2.25 2.25 0 003.75 6v12A2.25 2.25 0 006 20.25z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.25 9.75L16.5 12l-2.25 2.25V9.75z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 9.75h3.75m-3.75 4.5h3.75" />
              </svg>
              Video
            </span>
          </button>
        </div>
        <input
          type="url"
          placeholder={newType === "image" ? "https://images.unsplash.com/…" : "https://youtube.com/embed/… or direct .mp4"}
          value={newUrl}
          onChange={(e) => setNewUrl(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
        />
        <input
          type="text"
          placeholder="Caption (optional)"
          value={newCaption}
          onChange={(e) => setNewCaption(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
        />
        <button
          onClick={addItem}
          disabled={!newUrl.trim() || saving}
          className="w-full rounded-lg bg-[var(--primary)] py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50 transition"
        >
          {saving ? "Saving…" : "Add to Gallery"}
        </button>
      </div>

      {/* Gallery grid */}
      {items.length === 0 ? (
        <p className="text-center text-sm text-[var(--muted)] py-6 italic">No gallery items yet. Add images or videos above.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {items.map((item, idx) => (
            <div key={idx} className="group relative aspect-square rounded-xl overflow-hidden bg-[var(--surface-2)] cursor-pointer" onClick={() => setLightbox(item)}>
              {item.type === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.url} alt={item.caption ?? ""} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-slate-800 text-white">
                  <svg className="h-8 w-8 text-slate-400 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 20.25h12A2.25 2.25 0 0020.25 18V6A2.25 2.25 0 0018 3.75H6A2.25 2.25 0 003.75 6v12A2.25 2.25 0 006 20.25z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.25 9.75L16.5 12l-2.25 2.25V9.75z" />
                  </svg>
                  <span className="text-[10px] font-medium px-2 text-center line-clamp-2">{item.caption || "Video"}</span>
                </div>
              )}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition flex items-center justify-center">
                <button
                  type="button"
                  aria-label="Remove item"
                  onClick={(e) => { e.stopPropagation(); removeItem(idx); }}
                  className="opacity-0 group-hover:opacity-100 transition rounded-full bg-red-600 text-white h-7 w-7 flex items-center justify-center text-sm font-bold shadow-lg"
                >
                  ×
                </button>
              </div>
              {item.caption && (
                <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-2 py-1 text-[10px] text-white truncate">{item.caption}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Lightbox */}
      {lightbox && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4" onClick={() => setLightbox(null)}>
          <button type="button" aria-label="Close" className="absolute top-4 end-4 text-white text-3xl font-bold hover:text-slate-300">×</button>
          {lightbox.type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={lightbox.url} alt={lightbox.caption ?? ""} className="max-w-full max-h-full rounded-xl object-contain" />
          ) : (
            <iframe src={lightbox.url} className="w-full max-w-3xl aspect-video rounded-xl" allowFullScreen />
          )}
          {lightbox.caption && <p className="absolute bottom-6 text-white text-sm font-medium">{lightbox.caption}</p>}
        </div>
      )}
    </div>
  );
}

// ─── Equipment Manager ────────────────────────────────────────────────────────

function EquipmentManager({
  activityId,
  equipment,
  onSaved,
}: { activityId: string; equipment: EquipmentItem[]; onSaved: () => void }) {
  const [items, setItems] = useState<EquipmentItem[]>(equipment);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"provided" | "rent" | "buy">("provided");
  const [newPrice, setNewPrice] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function saveEquipment(updated: EquipmentItem[]) {
    setSaving(true);
    await fetch(`/api/admin/activities/${activityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ equipment: JSON.stringify(updated) }),
    });
    setSaving(false);
    onSaved();
  }

  function addItem() {
    if (!newName.trim()) return;
    const item: EquipmentItem = {
      name: newName.trim(),
      type: newType,
      price: newPrice ? parseFloat(newPrice) : undefined,
      notes: newNotes.trim() || undefined,
    };
    const updated = [...items, item];
    setItems(updated);
    saveEquipment(updated);
    setNewName("");
    setNewPrice("");
    setNewNotes("");
  }

  function removeItem(idx: number) {
    const updated = items.filter((_, i) => i !== idx);
    setItems(updated);
    saveEquipment(updated);
  }

  const typeConfig = {
    provided: {
      label: "Provided",
      color: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
      icon: (
        <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      )
    },
    rent: {
      label: "Rent",
      color: "bg-amber-500/15 text-amber-400 border-amber-500/30",
      icon: (
        <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
        </svg>
      )
    },
    buy: {
      label: "Buy",
      color: "bg-blue-500/15 text-blue-400 border-blue-500/30",
      icon: (
        <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 00-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 00-16.536-1.84M7.5 14.25L5.106 5.272M6 20.25a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm12.75 0a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
        </svg>
      )
    },
  };

  return (
    <div className="space-y-4">
      {/* Add form */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
        <p className="text-xs font-bold text-[var(--muted)] uppercase tracking-wide">Add Equipment</p>

        <div className="grid grid-cols-3 gap-2">
          {(["provided", "rent", "buy"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setNewType(t)}
              className={`rounded-lg py-1.5 text-xs font-semibold border transition ${
                newType === t ? typeConfig[t].color : "border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface)]"
              }`}
            >
              <span className="flex items-center justify-center gap-1.5">
                {typeConfig[t].icon} {typeConfig[t].label}
              </span>
            </button>
          ))}
        </div>

        <input
          type="text"
          placeholder="Equipment name (e.g. Life jacket, Paddle, Helmet)"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
        />

        {(newType === "rent" || newType === "buy") && (
          <input
            type="number"
            placeholder="Price (DA) — optional"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
          />
        )}

        <input
          type="text"
          placeholder="Notes (optional)"
          value={newNotes}
          onChange={(e) => setNewNotes(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
        />

        <button
          onClick={addItem}
          disabled={!newName.trim() || saving}
          className="w-full rounded-lg bg-[var(--primary)] py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50 transition"
        >
          {saving ? "Saving…" : "Add Equipment"}
        </button>
      </div>

      {/* Equipment list */}
      {items.length === 0 ? (
        <p className="text-center text-sm text-[var(--muted)] py-4 italic">No equipment listed yet.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item, idx) => {
            const cfg = typeConfig[item.type];
            return (
              <div key={idx} className={`flex items-center justify-between rounded-xl border px-4 py-3 ${cfg.color}`}>
                <div className="flex items-center gap-3">
                  <span className="text-base">{cfg.icon}</span>
                  <div>
                    <p className="font-semibold text-sm">{item.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] font-bold uppercase tracking-wide opacity-70">{cfg.label}</span>
                      {item.price && <span className="text-[11px] font-bold">{item.price.toLocaleString()} DA</span>}
                      {item.notes && <span className="text-[11px] opacity-70">· {item.notes}</span>}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Remove equipment"
                  onClick={() => removeItem(idx)}
                  className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-black/10 text-current font-bold transition"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const DAYS_OF_WEEK = [
  { label: "Sun", value: 0 },
  { label: "Mon", value: 1 },
  { label: "Tue", value: 2 },
  { label: "Wed", value: 3 },
  { label: "Thu", value: 4 },
  { label: "Fri", value: 5 },
  { label: "Sat", value: 6 },
];

function getNextFourDates(selectedDays: number[], timeStr: string): Date[] {
  const dates: Date[] = [];
  const [hours, minutes] = timeStr.split(":").map(Number);
  const current = new Date();
  let safetyCounter = 0;
  while (dates.length < 4 && safetyCounter < 100) {
    safetyCounter++;
    const day = current.getDay();
    if (selectedDays.includes(day)) {
      const candidateDate = new Date(current);
      candidateDate.setHours(hours, minutes, 0, 0);
      if (candidateDate > new Date()) {
        dates.push(candidateDate);
      }
    }
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

// ─── Main Detail Page ─────────────────────────────────────────────────────────

import { useCreditRate } from "@/lib/use-credit-rate";

export default function ActivityDetailPage() {
  const isSuperAdmin = useSession().data?.user?.role === "super_admin";
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const creditRate = useCreditRate();
  const [activity, setActivity] = useState<ActivityDetail | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"events" | "history" | "expenses" | "gallery" | "equipment">("events");
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const { locale } = useLocale();
  const [showImageEdit, setShowImageEdit] = useState(false);

  // Bulk session auto-generate states
  const [scheduleMode, setScheduleMode] = useState<"single" | "bulk" | "series">("single");
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [bulkTime, setBulkTime] = useState("10:00");
  const [bulkLocation, setBulkLocation] = useState("");
  const [bulkCustomLocation, setBulkCustomLocation] = useState("");
  const [bulkCapacity, setBulkCapacity] = useState("");
  const [bulkClubId, setBulkClubId] = useState("");
  const [bulkCoachId, setBulkCoachId] = useState("");

  // Event form states
  const [submittingEvent, setSubmittingEvent] = useState(false);
  const [submittingExpense, setSubmittingExpense] = useState(false);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [selectedClientForEvent, setSelectedClientForEvent] = useState<{ [eventId: string]: string }>({});
  const [searchQueryForEvent, setSearchQueryForEvent] = useState<{ [eventId: string]: string }>({});
  const [showEventDropdown, setShowEventDropdown] = useState<{ [eventId: string]: boolean }>({});
  const [registeringEventId, setRegisteringEventId] = useState<string | null>(null);
  const [refundingRedemptionId, setRefundingRedemptionId] = useState<string | null>(null);
  const [bulkRefundingSessionId, setBulkRefundingSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [editingSession, setEditingSession] = useState<EventSession | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [deletingActivity, setDeletingActivity] = useState(false);

  // Session Expense form states
  const [selectedExpenseTemplate, setSelectedExpenseTemplate] = useState<{ [sessionId: string]: string }>({});
  const [expenseQuantity, setExpenseQuantity] = useState<{ [sessionId: string]: string }>({});
  const [expenseOverrideAmount, setExpenseOverrideAmount] = useState<{ [sessionId: string]: string }>({});
  const [addingExpenseForSession, setAddingExpenseForSession] = useState<{ [sessionId: string]: boolean }>({});
  const [deletingSessionExpenseId, setDeletingSessionExpenseId] = useState<string | null>(null);

  // Session Expense inline editing states
  const [editingSessionExpenseId, setEditingSessionExpenseId] = useState<string | null>(null);
  const [editingSessionExpenseQty, setEditingSessionExpenseQty] = useState<string>("");
  const [editingSessionExpenseAmount, setEditingSessionExpenseAmount] = useState<string>("");
  const [savingSessionExpenseId, setSavingSessionExpenseId] = useState<string | null>(null);

  // Clubs and Check-ins states
  const [clubs, setClubs] = useState<any[]>([]);
  const [sessionCheckIns, setSessionCheckIns] = useState<{ [sessionId: string]: any[] }>({});

  // Confirm Modal state
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    isDanger?: boolean;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const triggerConfirm = (title: string, message: string, onConfirm: () => void, isDanger = false) => {
    setConfirmConfig({ isOpen: true, title, message, onConfirm, isDanger });
  };

  // Inline edit state
  const [editingField, setEditingField] = useState<null | "name" | "description" | "places" | "duration" | "creditCost">(null);
  const editRef = useRef<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(null);

  const loadActivityData = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/activities/${params.id}`);
      if (!res.ok) throw new Error("Failed to load activity details.");
      const data = await res.json();
      setActivity(data);
    } catch (err) {
      console.error(err);
      setMessage({ text: "Error loading activity details.", tone: "danger" });
    }
  }, [params.id]);

  const loadClients = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/clients");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          data.sort((a: any, b: any) => a.fullName.localeCompare(b.fullName));
        }
        setClients(data);
      }
    } catch (err) { console.error(err); }
  }, []);

  const [coaches, setCoaches] = useState<any[]>([]);

  const loadCoaches = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/coaches");
      if (res.ok) setCoaches(await res.json());
    } catch (err) { console.error(err); }
  }, []);

  const loadClubs = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/clubs");
      if (res.ok) setClubs(await res.json());
    } catch (err) { console.error(err); }
  }, []);

  const loadSessionCheckIns = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/checkins`);
      if (res.ok) {
        const data = await res.json();
        setSessionCheckIns((p) => ({ ...p, [sessionId]: data }));
      }
    } catch (err) {
      console.error("Failed to load session check-ins:", err);
    }
  }, []);



  const toggleExpandEvent = useCallback((sessionId: string) => {
    if (expandedEventId === sessionId) {
      setExpandedEventId(null);
    } else {
      setExpandedEventId(sessionId);
      const session = activity?.sessions.find((s: any) => s.id === sessionId);
      if (session?.clubId) {
        loadSessionCheckIns(sessionId);
      }
    }
  }, [expandedEventId, activity?.sessions, loadSessionCheckIns]);


  useEffect(() => {
    Promise.all([loadActivityData(), loadClients(), loadClubs(), loadCoaches()]).then(() => setLoading(false));
  }, [loadActivityData, loadClients, loadClubs, loadCoaches]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (!target.closest("[class*='event-search-container']")) setShowEventDropdown({});
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // ── Inline field editing ───────────────────────────────────────────────────
  async function saveField(field: string, value: string | number) {
    // Optimistic UI state update so the change appears instant
    setActivity((prev) => (prev ? { ...prev, [field]: value } : null));
    setEditingField(null);

    try {
      const res = await fetch(`/api/admin/activities/${params.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error();
      await loadActivityData();
    } catch {
      setMessage({ text: "Failed to update field.", tone: "danger" });
      await loadActivityData(); // Revert to actual server state on error
    }
  }

  // ── Event handlers ─────────────────────────────────────────────────────────
  async function handleScheduleEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittingEvent(true);
    setMessage(null);
    const fd = new FormData(event.currentTarget);
    try {
      const res = await fetch("/api/admin/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityId: params.id,
          sessionDate: new Date(fd.get("sessionDate") as string).toISOString(),
          location: (fd.get("location") as string) || (fd.get("customLocation") as string) || undefined,
          capacity: fd.get("capacity") ? Number(fd.get("capacity")) : undefined,
          clubId: (fd.get("clubId") as string) || undefined,
          coachId: (fd.get("coachId") as string) || undefined,
        }),
      });
      if (res.ok) {
        setMessage({ text: "Event scheduled successfully.", tone: "success" });
        (event.target as HTMLFormElement).reset();
        await loadActivityData();
      } else {
        setMessage({ text: "Failed to schedule event.", tone: "danger" });
      }
    } finally { setSubmittingEvent(false); }
  }

  async function handleScheduleBulkEvents(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedDays.length === 0) {
      setMessage({ text: "Please select at least one day of the week.", tone: "danger" });
      return;
    }
    if (!bulkTime) {
      setMessage({ text: "Please specify the time.", tone: "danger" });
      return;
    }

    setSubmittingEvent(true);
    setMessage(null);

    const actualLocation = bulkLocation || bulkCustomLocation || undefined;
    const actualCapacity = bulkCapacity ? Number(bulkCapacity) : undefined;
    const actualClubId = bulkClubId || undefined;
    const actualCoachId = bulkCoachId || undefined;

    const dates = getNextFourDates(selectedDays, bulkTime);
    if (dates.length < 4) {
      setMessage({ text: "Failed to calculate 4 future dates.", tone: "danger" });
      setSubmittingEvent(false);
      return;
    }

    try {
      let successCount = 0;
      for (const d of dates) {
        const res = await fetch("/api/admin/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityId: params.id,
            sessionDate: d.toISOString(),
            location: actualLocation,
            capacity: actualCapacity,
            clubId: actualClubId,
            coachId: actualCoachId,
          }),
        });
        if (res.ok) {
          successCount++;
        }
      }

      if (successCount === 4) {
        setMessage({ text: "Successfully scheduled 4 upcoming events.", tone: "success" });
        setSelectedDays([]);
        setBulkTime("10:00");
        setBulkLocation("");
        setBulkCustomLocation("");
        setBulkCapacity("");
        setBulkClubId("");
        setBulkCoachId("");
        await loadActivityData();
      } else if (successCount > 0) {
        setMessage({ text: `Scheduled ${successCount} of 4 events successfully.`, tone: "success" });
        setSelectedDays([]);
        setBulkTime("10:00");
        setBulkLocation("");
        setBulkCustomLocation("");
        setBulkCapacity("");
        setBulkClubId("");
        setBulkCoachId("");
        await loadActivityData();
      } else {
        setMessage({ text: "Failed to schedule events.", tone: "danger" });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "An error occurred while generating events.", tone: "danger" });
    } finally {
      setSubmittingEvent(false);
    }
  }

  async function handleUpdateSessionClub(sessionId: string, clubId: string | null) {
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubId }),
      });
      if (res.ok) {
        setMessage({ text: "Session partner club updated.", tone: "success" });
        await loadActivityData();
      } else {
        setMessage({ text: "Failed to update session partner club.", tone: "danger" });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Failed to update session partner club.", tone: "danger" });
    }
  }

  async function handleDeleteEvent(sessionId: string, attendeeCount: number) {
    const msg = attendeeCount > 0
      ? `Cancel this event? All ${attendeeCount} registered client(s) will be automatically refunded their credits.`
      : "Cancel this event? No clients are registered.";
    triggerConfirm(
      "Cancel Event",
      msg,
      async () => {
        setDeletingSessionId(sessionId);
        try {
          const res = await fetch(`/api/admin/sessions/${sessionId}`, { method: "DELETE" });
          if (res.ok) {
            const refundMsg = attendeeCount > 0
              ? `Event cancelled. ${attendeeCount} client(s) refunded.`
              : "Event cancelled successfully.";
            setMessage({ text: refundMsg, tone: "success" });
            await Promise.all([loadActivityData(), loadClients()]);
          } else { setMessage({ text: "Failed to cancel event.", tone: "danger" }); }
        } finally { setDeletingSessionId(null); }
      },
      true
    );
  }

  async function handleBulkRefundSession(sessionId: string, attendeeCount: number) {
    triggerConfirm(
      "Refund All Clients",
      `Refund all ${attendeeCount} client(s) for this event? Their credits will be restored. This cannot be undone.`,
      async () => {
        setBulkRefundingSessionId(sessionId);
        try {
          const res = await fetch(`/api/admin/sessions/${sessionId}/refund-all`, { method: "POST" });
          const data = await res.json();
          if (res.ok) {
            setMessage({ text: `${data.refunded} client(s) refunded, ${data.totalCreditsRestored} credit(s) restored.`, tone: "success" });
            await Promise.all([loadActivityData(), loadClients()]);
          } else { setMessage({ text: data.error || "Failed to refund all clients.", tone: "danger" }); }
        } finally { setBulkRefundingSessionId(null); }
      },
      true
    );
  }

  async function handleHardDeleteEvent(sessionId: string, registrationCount: number) {
    const msg = registrationCount > 0 
      ? `WARNING: This event has ${registrationCount} registration(s). Permanently deleting it will unlink their event history, but keep client credits intact. Are you absolutely sure you want to permanently erase it?`
      : "Permanently delete this event from the database? This cannot be undone.";

    triggerConfirm(
      "Permanently Delete Event",
      msg,
      async () => {
        setDeletingSessionId(sessionId);
        try {
          const res = await fetch(`/api/admin/sessions/${sessionId}?hard=true`, { method: "DELETE" });
          if (res.ok) {
            setMessage({ text: "Event permanently deleted.", tone: "success" });
            await loadActivityData();
          } else {
            setMessage({ text: "Failed to permanently delete event.", tone: "danger" });
          }
        } finally {
          setDeletingSessionId(null);
        }
      },
      true // isDanger
    );
  }

  async function handleAddSessionExpense(sessionId: string) {
    const activityExpenseId = selectedExpenseTemplate[sessionId];
    const qtyStr = expenseQuantity[sessionId] || "1";
    const quantity = parseFloat(qtyStr);
    const amountStr = expenseOverrideAmount[sessionId] || "";
    const amount = amountStr ? parseInt(amountStr) : undefined;

    if (!activityExpenseId) return;

    setAddingExpenseForSession((p) => ({ ...p, [sessionId]: true }));
    setMessage(null);

    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityExpenseId,
          quantity: isNaN(quantity) ? 1 : quantity,
          amount,
        }),
      });

      if (res.ok) {
        setMessage({ text: "Session expense added successfully.", tone: "success" });
        setSelectedExpenseTemplate((p) => ({ ...p, [sessionId]: "" }));
        setExpenseQuantity((p) => ({ ...p, [sessionId]: "1" }));
        setExpenseOverrideAmount((p) => ({ ...p, [sessionId]: "" }));
        await loadActivityData();
      } else {
        const errData = await res.json();
        setMessage({ text: errData.error || "Failed to add session expense.", tone: "danger" });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Failed to add session expense.", tone: "danger" });
    } finally {
      setAddingExpenseForSession((p) => ({ ...p, [sessionId]: false }));
    }
  }

  async function handleDeleteSessionExpense(sessionId: string, sessionExpenseId: string) {
    setDeletingSessionExpenseId(sessionExpenseId);
    setMessage(null);

    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/expenses/${sessionExpenseId}`, {
        method: "DELETE",
      });

      if (res.ok) {
        setMessage({ text: "Session expense removed successfully.", tone: "success" });
        await loadActivityData();
      } else {
        setMessage({ text: "Failed to remove session expense.", tone: "danger" });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Failed to remove session expense.", tone: "danger" });
    } finally {
      setDeletingSessionExpenseId(null);
    }
  }

  function startEditSessionExpense(exp: any) {
    setEditingSessionExpenseId(exp.id);
    setEditingSessionExpenseQty(exp.quantity.toString());
    setEditingSessionExpenseAmount(exp.amount.toString());
  }

  function cancelEditSessionExpense() {
    setEditingSessionExpenseId(null);
    setEditingSessionExpenseQty("");
    setEditingSessionExpenseAmount("");
  }

  async function handleUpdateSessionExpense(sessionId: string, sessionExpenseId: string) {
    const qty = parseFloat(editingSessionExpenseQty);
    const amount = parseInt(editingSessionExpenseAmount);

    if (isNaN(qty) || qty <= 0) {
      setMessage({ text: "Quantity must be a positive number.", tone: "danger" });
      return;
    }
    if (isNaN(amount) || amount < 0) {
      setMessage({ text: "Total cost must be a non-negative number.", tone: "danger" });
      return;
    }

    setSavingSessionExpenseId(sessionExpenseId);
    setMessage(null);

    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/expenses/${sessionExpenseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quantity: qty,
          amount: amount,
        }),
      });

      if (res.ok) {
        setMessage({ text: "Session expense updated successfully.", tone: "success" });
        cancelEditSessionExpense();
        await loadActivityData();
      } else {
        const errData = await res.json();
        setMessage({ text: errData.error || "Failed to update session expense.", tone: "danger" });
      }
    } catch (err) {
      console.error(err);
      setMessage({ text: "Failed to update session expense.", tone: "danger" });
    } finally {
      setSavingSessionExpenseId(null);
    }
  }

  async function handleRegisterClient(eventId: string) {
    const clientId = selectedClientForEvent[eventId];
    if (!clientId) return;
    setRegisteringEventId(eventId);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/redemptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, activityId: params.id, sessionId: eventId, notes: `Event registration at ${activity?.name}` }),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ text: "Client registered and credits deducted.", tone: "success" });
        setSelectedClientForEvent((prev) => ({ ...prev, [eventId]: "" }));
        setSearchQueryForEvent((prev) => ({ ...prev, [eventId]: "" }));
        await Promise.all([loadActivityData(), loadClients()]);
      } else { setMessage({ text: data.error || "Failed to register client.", tone: "danger" }); }
    } finally { setRegisteringEventId(null); }
  }

  async function handleRefundClient(redemptionId: string) {
    triggerConfirm(
      "Refund Registration",
      "Refund this registration? Credits will be returned.",
      async () => {
        setRefundingRedemptionId(redemptionId);
        try {
          const res = await fetch(`/api/admin/redemptions/${redemptionId}`, { method: "DELETE" });
          if (res.ok) {
            setMessage({ text: "Registration refunded.", tone: "success" });
            await Promise.all([loadActivityData(), loadClients()]);
          } else { setMessage({ text: "Failed to refund.", tone: "danger" }); }
        } finally { setRefundingRedemptionId(null); }
      }
    );
  }

  async function handleAddExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittingExpense(true);
    const fd = new FormData(event.currentTarget);
    try {
      const res = await fetch("/api/admin/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityId: params.id,
          name: fd.get("name"),
          amount: Number(fd.get("amount")),
          notes: fd.get("notes") || undefined,
        }),
      });
      if (res.ok) {
        setMessage({ text: "Expense recorded.", tone: "success" });
        (event.target as HTMLFormElement).reset();
        await loadActivityData();
      } else { setMessage({ text: "Failed to record expense.", tone: "danger" }); }
    } finally { setSubmittingExpense(false); }
  }

  async function handleDeleteExpense(expenseId: string) {
    triggerConfirm(
      "Delete Expense",
      "Delete this expense record?",
      async () => {
        setDeletingExpenseId(expenseId);
        try {
          const res = await fetch(`/api/admin/expenses/${expenseId}`, { method: "DELETE" });
          if (res.ok) {
            setMessage({ text: "Expense deleted.", tone: "success" });
            await loadActivityData();
          } else {
            setMessage({ text: "Failed to delete expense.", tone: "danger" });
          }
        } finally {
          setDeletingExpenseId(null);
        }
      },
      true // isDanger
    );
  }

  async function handleDeleteActivity() {
    triggerConfirm(
      "Delete Activity",
      "WARNING: Deleting this activity will permanently erase all associated events, client registrations, expenses, and redemptions!\n\nCredits used by clients for this activity will be automatically refunded.\n\nAre you absolutely sure you want to proceed?",
      async () => {
        setDeletingActivity(true);
        setMessage(null);
        try {
          const res = await fetch(`/api/admin/activities/${params.id}`, {
            method: "DELETE",
          });
          if (res.ok) {
            router.push("/admin/activities");
          } else {
            const data = await res.json();
            setMessage({ text: data.error || "Failed to delete activity.", tone: "danger" });
            setDeletingActivity(false);
          }
        } catch (err) {
          console.error(err);
          setMessage({ text: "An error occurred while deleting the activity.", tone: "danger" });
          setDeletingActivity(false);
        }
      },
      true // isDanger
    );
  }

  // ── Loading ────────────────────────────────────────────────────────────────
  if (loading || !activity) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--primary)]" />
          <p className="text-sm text-[var(--muted)]">Loading details…</p>
        </div>
      </div>
    );
  }

  const now = new Date();
  const limitTime = new Date(now.getTime() - 10 * 60 * 60 * 1000);
  const upcomingSessions = activity.sessions.filter((s) => s.active && new Date(s.sessionDate) >= limitTime);
  const pastAndCancelledSessions = activity.sessions.filter((s) => !s.active || new Date(s.sessionDate) < limitTime);
  const totalExpenses = activity.sessions.reduce((sum, s) => sum + (s.sessionExpenses?.reduce((sSum, exp) => sSum + exp.amount, 0) || 0), 0);
  const totalRevenue = activity._count.redemptions * activity.creditCost * creditRate;
  const netProfit = totalRevenue - totalExpenses;
  const margin = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;
  const predefinedPlaces = activity.places ? activity.places.split(",").map((p) => p.trim()) : [];
  const galleryItems = parseGallery(activity.gallery);
  const equipmentItems = parseEquipment(activity.equipment);

  const TABS = [
    { key: "events", label: `Events (${upcomingSessions.length})` },
    { key: "history", label: `History (${pastAndCancelledSessions.length})` },
    { key: "gallery", label: `Gallery (${galleryItems.length})` },
    { key: "equipment", label: `Equipment (${equipmentItems.length})` },
    { key: "expenses", label: `Expenses (${activity.expenses.length})` },
  ] as const;

  return (
    <div className="animate-fade-in space-y-6">
      {/* ── Hero Banner ─────────────────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] shadow-md">
        <div className="h-72 w-full relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={getActivityImage(activity.name, activity.imageUrl)}
            alt={activity.name}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/30 to-transparent flex items-end p-6">
            <div className="text-white flex-1">
              {/* Inline editable name */}
              {editingField === "name" ? (
                <div className="flex items-center gap-2 mb-2">
                  <input
                    ref={editRef as React.RefObject<HTMLInputElement>}
                    defaultValue={activity.name}
                    className="bg-white/20 text-white text-2xl font-black rounded-lg px-3 py-1 focus:outline-none focus:ring-2 focus:ring-white/50 w-full max-w-xs"
                    onKeyDown={(e) => { if (e.key === "Enter") saveField("name", e.currentTarget.value); if (e.key === "Escape") setEditingField(null); }}
                  />
                  <button onClick={() => saveField("name", (editRef.current as HTMLInputElement)?.value ?? "")} className="bg-white text-slate-900 rounded-lg px-3 py-1 text-sm font-bold">Save</button>
                  <button onClick={() => setEditingField(null)} className="text-white/70 hover:text-white text-sm">Cancel</button>
                </div>
              ) : (
                <div className="flex items-center gap-3 group mb-1">
                  <h1 className="text-3xl font-black">{activity.name}</h1>
                  <button onClick={() => { setEditingField("name"); }} className="opacity-0 group-hover:opacity-100 transition bg-white/20 hover:bg-white/40 rounded-lg p-1.5">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                  </button>
                </div>
              )}

              {/* Price + Duration badges */}
              <div className="flex flex-wrap gap-2 mt-2 mb-3">
                <span className="inline-flex items-center rounded-full bg-blue-600 px-3 py-1 text-sm font-bold text-white shadow">
                  {activity.creditCost} credit{activity.creditCost > 1 ? "s" : ""} · {(activity.creditCost * creditRate).toLocaleString()} DA
                </span>
                {activity.duration && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-sm font-semibold text-white">
                    <svg className="h-3.5 w-3.5 text-white/80 mr-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    {activity.duration}
                  </span>
                )}
                <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${activity.active ? "bg-emerald-500 text-white" : "bg-slate-500 text-white"}`}>
                  ● {activity.active ? "Active" : "Disabled"}
                </span>
                <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
                  (activity.eventType === "whatsapp" || activity.eventType === "variable") ? "bg-amber-500 text-white" : "bg-blue-500 text-white"
                }`}>
                  ● {(activity.eventType === "whatsapp" || activity.eventType === "variable") ? "Variable (announced via WhatsApp group)" : "Fixed (e.g., each Sunday)"}
                </span>
              </div>
 
              {/* Description */}
              {activity.description && (
                <p className="text-sm text-slate-200 max-w-2xl">{activity.description}</p>
              )}
 
              {/* Places */}
              {activity.places && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {predefinedPlaces.map((place, idx) => (
                    <span key={idx} className="inline-flex items-center bg-white/20 text-white rounded-full px-2.5 py-0.5 text-xs font-medium">
                      <svg className="h-3 w-3 text-white/80 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                      {place}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Top controls */}
          <div className="absolute top-4 left-4 flex items-center gap-2">
            <Link href="/admin/activities" className="inline-flex items-center rounded-lg bg-white/90 hover:bg-white text-slate-900 px-3 py-1.5 text-xs font-semibold shadow-sm transition">
              ← Back
            </Link>
          </div>
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <Link href={`/admin/activities/${activity.id}/edit`} className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-800 px-3 py-1.5 text-xs font-semibold shadow-sm transition">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
              </svg>
              Edit Details
            </Link>
            <button
              onClick={() => setShowImageEdit(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-800 px-3 py-1.5 text-xs font-semibold shadow-sm transition"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
              </svg>
              Edit Cover
            </button>
            <button
              onClick={handleDeleteActivity}
              disabled={deletingActivity}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-xs font-bold shadow-sm transition disabled:opacity-60"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              {deletingActivity ? "Deleting…" : "Delete Activity"}
            </button>
          </div>
        </div>
      </div>

      {/* ── KPI Stats ──────────────────────────────────────────────── */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-5">
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Price / Session</p>
          <p className="mt-2 text-xl md:text-2xl font-black text-[var(--primary)]">{(activity.creditCost * creditRate).toLocaleString()} DZD</p>
          <p className="text-xs text-[var(--muted)] mt-1">{activity.creditCost} credit{activity.creditCost > 1 ? "s" : ""} × {creditRate.toLocaleString()} DZD</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Attendance</p>
          <p className="mt-2 text-xl md:text-2xl font-black text-indigo-400">{activity._count.redemptions.toLocaleString()} claims</p>
          <p className="text-xs text-[var(--muted)] mt-1">Total check-ins</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Revenue</p>
          <p className="mt-2 text-xl md:text-2xl font-black text-[var(--success)]">{totalRevenue.toLocaleString()} DZD</p>
          <p className="text-xs text-[var(--muted)] mt-1">From redemptions</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Expenses</p>
          <p className="mt-2 text-xl md:text-2xl font-black text-[var(--danger)]">{totalExpenses.toLocaleString()} DZD</p>
          <p className="text-xs text-[var(--muted)] mt-1">Operational costs</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Net P&L</p>
          <p className={`mt-2 text-xl md:text-2xl font-black ${netProfit >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"}`}>
            {netProfit.toLocaleString()} DZD
          </p>
          <p className="text-xs text-[var(--muted)] mt-1 font-bold">
            {netProfit >= 0 ? "+" : ""}{margin}% Margin
          </p>
        </Card>
      </div>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {/* ── Tabs ───────────────────────────────────────────────────── */}
      <div className="flex border-b border-[var(--border)] bg-[var(--surface)] rounded-t-xl px-2 overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-5 py-3.5 text-sm font-bold border-b-2 whitespace-nowrap transition-all ${
              activeTab === tab.key
                ? "border-[var(--primary)] text-[var(--primary)]"
                : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Events Tab ─────────────────────────────────────────────── */}
      {activeTab === "events" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Upcoming Events</h2>
            {/* Upcoming Events */}
            {upcomingSessions.length === 0 ? (
              <Card>
                <EmptyState
                  title="No events scheduled"
                  description="Schedule an event using the scheduler panel."
                  icon={<svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>}
                />
              </Card>
            ) : (
              upcomingSessions.map((session) => (
                <div key={session.id} className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)] ${expandedEventId === session.id ? "" : "overflow-hidden"}`}>
                  <div onClick={() => toggleExpandEvent(session.id)} className={`p-4 flex items-center justify-between cursor-pointer hover:bg-[var(--surface-2)] transition ${expandedEventId === session.id ? "rounded-t-xl" : "rounded-xl"}`}>
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-light)] text-[var(--primary)]">
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                      </div>
                      <div>
                        <p className="font-bold">{formatDate(session.sessionDate, locale, true)}</p>
                        <p className="text-xs text-[var(--muted)] mt-0.5 flex items-center gap-1">
                          <svg className="h-3.5 w-3.5 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          {session.location || "Unspecified"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {session.coach && <Badge tone="primary">Coach: {session.coach.name}</Badge>}
                      <Badge tone="default">{session.redemptions.length} attendee{session.redemptions.length === 1 ? "" : "s"}</Badge>
                      {session.capacity && <span className="text-xs text-[var(--muted)]">Cap: {session.capacity}</span>}
                      <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setEditingSession(session); }} className="text-[var(--primary)] hover:opacity-80 font-bold">
                        Edit
                      </Button>
                      {isSuperAdmin && (
                        <Button variant="ghost" size="sm" loading={deletingSessionId === session.id} onClick={(e) => { e.stopPropagation(); handleDeleteEvent(session.id, session.redemptions.length); }} className="text-red-400 hover:text-red-300 font-bold">
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                  {expandedEventId === session.id && (
                    <div className="border-t border-[var(--border)] bg-[var(--surface-2)]/50 p-4 space-y-4">
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-3">Add Client</h4>
                        <div className="flex flex-col sm:flex-row gap-3">
                          <div className={`relative event-search-container-${session.id} flex-1 z-30`}>
                            <input
                              type="text"
                              placeholder="Type client name…"
                              value={searchQueryForEvent[session.id] || ""}
                              onChange={(e) => { setSearchQueryForEvent((p) => ({ ...p, [session.id]: e.target.value })); setShowEventDropdown((p) => ({ ...p, [session.id]: true })); if (!e.target.value) setSelectedClientForEvent((p) => ({ ...p, [session.id]: "" })); }}
                              onFocus={() => setShowEventDropdown((p) => ({ ...p, [session.id]: true }))}
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                            />
                            {showEventDropdown[session.id] && (
                              <div className="absolute left-0 right-0 z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                                {(() => {
                                  const q = (searchQueryForEvent[session.id] || "").toLowerCase();
                                  const matching = q ? clients.filter((c) => c.fullName.toLowerCase().split(/\s+/).some((p) => p.startsWith(q))) : clients;
                                  if (matching.length === 0) return <p className="p-3 text-xs text-[var(--muted)] text-center">No clients match</p>;
                                  return matching.map((c) => (
                                    <button key={c.id} type="button"
                                      onClick={() => { setSelectedClientForEvent((p) => ({ ...p, [session.id]: c.id })); setSearchQueryForEvent((p) => ({ ...p, [session.id]: c.fullName })); setShowEventDropdown((p) => ({ ...p, [session.id]: false })); }}
                                      className="w-full px-3 py-2.5 text-start text-xs hover:bg-[var(--surface-2)] transition flex items-center justify-between border-b border-[var(--border)] last:border-0"
                                    >
                                      <span className="font-bold">{c.fullName}</span>
                                      <Badge tone={c.balance === 0 ? "danger" : c.balance <= 2 ? "warning" : "success"} size="sm">{c.balance} credits</Badge>
                                    </button>
                                  ));
                                })()}
                              </div>
                            )}
                          </div>
                          <Button onClick={() => handleRegisterClient(session.id)} loading={registeringEventId === session.id} disabled={!selectedClientForEvent[session.id]} className="shrink-0">
                            Register
                          </Button>
                        </div>
                      </div>

                      {session.clubId && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                              Club Check-ins ({sessionCheckIns[session.id]?.length || 0}) — {session.club?.name}
                            </h4>
                            <button
                              type="button"
                              onClick={() => loadSessionCheckIns(session.id)}
                              className="text-[10px] font-bold text-[var(--primary)] hover:opacity-80 uppercase tracking-wider"
                            >
                              Refresh
                            </button>
                          </div>
                          {(!sessionCheckIns[session.id] || sessionCheckIns[session.id].length === 0) ? (
                            <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg">
                              No check-ins recorded yet.
                            </p>
                          ) : (
                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden max-h-36 overflow-y-auto">
                              {sessionCheckIns[session.id].map((ci) => (
                                <li key={ci.id} className="flex items-center justify-between px-2.5 py-1.5 text-xs hover:bg-[var(--surface-2)]/50">
                                  <div>
                                    <p className="font-bold text-[var(--foreground)]">{ci.client?.fullName || "Unknown Client"}</p>
                                  </div>
                                  <div className="text-end">
                                    <span className="text-[var(--muted)] font-medium">
                                      {new Date(ci.checkedAt).toLocaleTimeString("fr-DZ", { hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      <div>

                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Attendees ({session.redemptions.length})</h4>
                          {session.redemptions.length > 0 && (
                            <Button
                              variant="danger"
                              size="sm"
                              loading={bulkRefundingSessionId === session.id}
                              onClick={() => handleBulkRefundSession(session.id, session.redemptions.length)}
                            >
                              Refund All ({session.redemptions.length})
                            </Button>
                          )}
                        </div>
                        {session.redemptions.length === 0 ? (
                          <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg">No clients registered.</p>
                        ) : (
                          <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden">
                            {[...session.redemptions].sort((a, b) => a.client.fullName.localeCompare(b.client.fullName)).map((red) => (
                              <li key={red.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                                <div>
                                  <p className="font-bold flex items-center gap-1.5">
                                    {red.client.fullName}
                                    {red.creditsUsed === 0.7 && (
                                      <span className="text-[10px] bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)] rounded px-1.5 py-0.5 font-semibold">Kid</span>
                                    )}
                                  </p>
                                  <p className="text-[10px] text-[var(--muted)] mt-0.5 flex items-center flex-wrap gap-2">
                                    {red.client.phone && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <svg className="h-3 w-3 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                                        </svg>
                                        {red.client.phone}
                                      </span>
                                    )}
                                    {red.client.email && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <svg className="h-3 w-3 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                        </svg>
                                        {red.client.email}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="text-[var(--muted)] text-xs">
                                    {red.checkIns && red.checkIns.length > 0 ? (
                                      <>Checked in: {formatDate(red.checkIns[0].scannedAt, locale, true)}</>
                                    ) : (
                                      <>Event: {formatDate(session.sessionDate, locale, true)}</>
                                    )}
                                  </span>
                                  <Button variant="danger" size="sm" loading={refundingRedemptionId === red.id} onClick={() => handleRefundClient(red.id)}>Refund</Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Event Expenses Section */}
                      <div className="pt-4 border-t border-[var(--border)]">
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Event Expenses</h4>
                          <span className="text-xs font-semibold text-[var(--foreground)]">
                            Total: {session.sessionExpenses?.reduce((sum, exp) => sum + exp.amount, 0).toLocaleString("fr-DZ")} DA
                          </span>
                        </div>

                        {/* List of current expenses for this session */}
                        {!session.sessionExpenses || session.sessionExpenses.length === 0 ? (
                          <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg mb-3">
                            No expenses recorded for this event.
                          </p>
                        ) : (
                          <div className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--surface)] mb-3">
                            <table className="w-full text-start border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-semibold text-[var(--muted)]">
                                  <th className="px-3 py-2">Item</th>
                                  <th className="px-3 py-2 text-end">Unit Price</th>
                                  <th className="px-3 py-2 text-center">Qty</th>
                                  <th className="px-3 py-2 text-end">Total</th>
                                  <th className="px-3 py-2 text-end">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border)]">
                                {session.sessionExpenses.map((exp) => {
                                  const isEditing = editingSessionExpenseId === exp.id;
                                  return (
                                    <tr key={exp.id} className="hover:bg-[var(--surface-2)]/50">
                                      <td className="px-3 py-2 font-medium text-[var(--foreground)]">{exp.activityExpense.name}</td>
                                      <td className="px-3 py-2 text-end text-[var(--muted)]">
                                        {exp.activityExpense.amount > 0 ? `${exp.activityExpense.amount.toLocaleString()} DA` : "Variable"}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {isEditing ? (
                                          <input
                                            type="number"
                                            min="0.01"
                                            step="any"
                                            value={editingSessionExpenseQty}
                                            onChange={(e) => {
                                              const newQty = e.target.value;
                                              setEditingSessionExpenseQty(newQty);
                                              if (exp.activityExpense.amount > 0) {
                                                const parsedQty = parseFloat(newQty);
                                                if (!isNaN(parsedQty)) {
                                                  setEditingSessionExpenseAmount(Math.round(parsedQty * exp.activityExpense.amount).toString());
                                                }
                                              }
                                            }}
                                            className="w-16 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-1.5 py-1 text-xs text-center focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
                                          />
                                        ) : (
                                          <span className="text-[var(--muted)]">{exp.quantity}</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-end">
                                        {isEditing ? (
                                          <input
                                            type="number"
                                            min="0"
                                            value={editingSessionExpenseAmount}
                                            onChange={(e) => setEditingSessionExpenseAmount(e.target.value)}
                                            className="w-24 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-1.5 py-1 text-xs text-end focus:outline-none focus:ring-1 focus:ring-[var(--primary)] font-semibold"
                                          />
                                        ) : (
                                          <span className="font-semibold text-[var(--foreground)]">{exp.amount.toLocaleString()} DA</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-end">
                                        {isEditing ? (
                                          <div className="flex justify-end gap-2">
                                            <button
                                              type="button"
                                              disabled={savingSessionExpenseId === exp.id}
                                              onClick={() => handleUpdateSessionExpense(session.id, exp.id)}
                                              className="text-emerald-400 hover:text-emerald-300 font-semibold disabled:opacity-50"
                                            >
                                              {savingSessionExpenseId === exp.id ? "Saving..." : "Save"}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={cancelEditSessionExpense}
                                              className="text-[var(--muted)] hover:text-[var(--foreground)] font-semibold"
                                            >
                                              Cancel
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="flex justify-end gap-2">
                                            <button
                                              type="button"
                                              onClick={() => startEditSessionExpense(exp)}
                                              className="text-[var(--primary)] hover:opacity-80 font-semibold"
                                            >
                                              Edit
                                            </button>
                                            <button
                                              type="button"
                                              disabled={deletingSessionExpenseId === exp.id}
                                              onClick={() => handleDeleteSessionExpense(session.id, exp.id)}
                                              className="text-red-400 hover:text-red-300 font-semibold disabled:opacity-50"
                                            >
                                              Delete
                                            </button>
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Session Waitlist Queue Section (Prompt 22) */}
                        <div className="pt-3 border-t border-[var(--border)]">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Waitlist Queue</h4>
                            <span className="text-xs text-[var(--muted)]">
                              {session.waitlists?.length || 0} queued
                            </span>
                          </div>
                          {!session.waitlists || session.waitlists.length === 0 ? (
                            <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg">
                              No clients on waitlist for this session.
                            </p>
                          ) : (
                            <div className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--surface)]">
                              <table className="w-full text-start text-xs">
                                <thead>
                                  <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-semibold text-[var(--muted)]">
                                    <th className="px-3 py-2">Pos</th>
                                    <th className="px-3 py-2">Client</th>
                                    <th className="px-3 py-2">Requested At</th>
                                    <th className="px-3 py-2 text-end">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border)]">
                                  {session.waitlists.map((w: any, wIdx: number) => (
                                    <tr key={w.id || wIdx}>
                                      <td className="px-3 py-2 font-bold font-mono text-[var(--primary)]">#{w.position || wIdx + 1}</td>
                                      <td className="px-3 py-2 font-medium">{w.client?.fullName || "Client"}</td>
                                      <td className="px-3 py-2 text-[var(--muted)]">{new Date(w.createdAt || Date.now()).toLocaleDateString()}</td>
                                      <td className="px-3 py-2 text-end">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400">
                                          {w.status || "WAITING"}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>

                        {/* Add expense to session form */}
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                          <h5 className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] mb-2">Record New Event Expense</h5>
                          {activity.expenses.length === 0 ? (
                            <p className="text-xs text-[var(--muted)]">
                              Please add expense templates in the Expenses tab first.
                            </p>
                          ) : (
                            <div className="flex flex-col md:flex-row gap-3 items-end">
                              <div className="flex-1 w-full">
                                <label className="block text-[10px] text-[var(--muted)] mb-1">Expense Element</label>
                                <select
                                  value={selectedExpenseTemplate[session.id] || ""}
                                  onChange={(e) => {
                                    setSelectedExpenseTemplate((p) => ({ ...p, [session.id]: e.target.value }));
                                    setExpenseOverrideAmount((p) => ({ ...p, [session.id]: "" }));
                                  }}
                                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--primary)]"
                                >
                                  <option value="">Select template...</option>
                                  {activity.expenses.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.name} ({t.amount > 0 ? `${t.amount.toLocaleString()} DA` : "Variable"})
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="w-20 shrink-0">
                                <label className="block text-[10px] text-[var(--muted)] mb-1">Quantity</label>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={expenseQuantity[session.id] || "1"}
                                  onChange={(e) => setExpenseQuantity((p) => ({ ...p, [session.id]: e.target.value }))}
                                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--primary)] text-center"
                                />
                              </div>

                              {(() => {
                                const selectedId = selectedExpenseTemplate[session.id];
                                const selectedTpl = activity.expenses.find((e) => e.id === selectedId);
                                const isVariable = selectedTpl && selectedTpl.amount === 0;
                                if (isVariable) {
                                  return (
                                    <div className="w-28 shrink-0">
                                      <label className="block text-[10px] text-[var(--muted)] mb-1">Total Cost (DA)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        placeholder="Enter cost..."
                                        value={expenseOverrideAmount[session.id] || ""}
                                        onChange={(e) => setExpenseOverrideAmount((p) => ({ ...p, [session.id]: e.target.value }))}
                                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--primary)]"
                                      />
                                    </div>
                                  );
                                }
                                return null;
                              })()}

                              <Button
                                size="sm"
                                onClick={() => handleAddSessionExpense(session.id)}
                                loading={addingExpenseForSession[session.id]}
                                disabled={!selectedExpenseTemplate[session.id]}
                              >
                                Add Expense
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}

            {/* Past & Cancelled Events (summary in Events tab) */}
            {pastAndCancelledSessions.length > 0 && (
              <div className="mt-6 pt-4 border-t border-[var(--border)]">
                <p className="text-xs text-[var(--muted)] font-semibold">
                  {pastAndCancelledSessions.length} past / cancelled event{pastAndCancelledSessions.length !== 1 ? "s" : ""} — view full history in the{" "}
                  <button className="underline text-[var(--primary)]" onClick={() => setActiveTab("history")}>History tab</button>.
                </p>
              </div>
            )}
          </div>

          {/* Schedule panel */}
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Schedule Event</h2>
            <Card>
              {activity?.eventType !== "whatsapp" && activity?.eventType !== "variable" && (
                <div className="flex border-b border-[var(--border)] mb-4">
                  <button
                    type="button"
                    onClick={() => setScheduleMode("single")}
                    className={`flex-1 pb-2.5 text-xs font-bold uppercase tracking-wider text-center border-b-2 transition-colors ${
                      scheduleMode === "single"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Single Event
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode("bulk")}
                    className={`flex-1 pb-2.5 text-xs font-bold uppercase tracking-wider text-center border-b-2 transition-colors ${
                      scheduleMode === "bulk"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Auto 4 Events
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode("series")}
                    className={`flex-1 pb-2.5 text-xs font-bold uppercase tracking-wider text-center border-b-2 transition-colors ${
                      scheduleMode === "series"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Recurring Series
                  </button>
                </div>
              )}

              {scheduleMode === "single" ? (
                <form onSubmit={handleScheduleEvent} className="space-y-4">
                  <Input label="Date & Time" name="sessionDate" type="datetime-local" required />
                  {predefinedPlaces.length > 0 ? (
                    <Select label="Location" name="location" defaultValue="">
                      <option value="">Select predefined place…</option>
                      {predefinedPlaces.map((place, idx) => <option key={idx} value={place}>{place}</option>)}
                    </Select>
                  ) : (
                    <Input label="Location" name="location" placeholder="e.g. Oued Fès" required />
                  )}
                  {predefinedPlaces.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-[var(--muted)] block">Or custom location</span>
                      <input type="text" name="customLocation" placeholder="e.g. Sebou River" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]" onChange={(e) => { const sel = document.getElementsByName("location")[0] as HTMLSelectElement; if (sel && e.target.value) sel.value = ""; }} />
                    </div>
                  )}
                  {activity?.requiresCheck && (
                    <Select label="Partner Club (Optional)" name="clubId" defaultValue="">
                      <option value="">— Select Partner Club —</option>
                      {clubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Select label="Assigned Coach / Instructor (Optional)" name="coachId" defaultValue="">
                    <option value="">— Select Coach —</option>
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  <Input label="Capacity" name="capacity" type="number" min={1} placeholder="e.g. 12" />
                  <Button type="submit" className="w-full" loading={submittingEvent}>Schedule Event</Button>
                </form>
              ) : scheduleMode === "bulk" ? (
                <form onSubmit={handleScheduleBulkEvents} className="space-y-4">
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wide block">Days of the Week</span>
                    <div className="flex flex-wrap gap-2">
                      {DAYS_OF_WEEK.map((day) => {
                        const isSelected = selectedDays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            onClick={() => {
                              if (isSelected) {
                                setSelectedDays(selectedDays.filter((d) => d !== day.value));
                              } else {
                                setSelectedDays([...selectedDays, day.value]);
                              }
                            }}
                            className={`flex-1 min-w-[50px] py-1.5 px-2 rounded-lg text-xs font-bold text-center border transition-all ${
                              isSelected
                                ? "bg-[var(--primary)] border-[var(--primary)] text-white"
                                : "bg-[var(--surface)] border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-2)]"
                            }`}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Input
                    label="Event Time"
                    type="time"
                    value={bulkTime}
                    onChange={(e) => setBulkTime(e.target.value)}
                    required
                  />

                  {predefinedPlaces.length > 0 ? (
                    <Select
                      label="Location"
                      value={bulkLocation}
                      onChange={(e) => {
                        setBulkLocation(e.target.value);
                        if (e.target.value) setBulkCustomLocation("");
                      }}
                    >
                      <option value="">Select predefined place…</option>
                      {predefinedPlaces.map((place, idx) => <option key={idx} value={place}>{place}</option>)}
                    </Select>
                  ) : (
                    <Input
                      label="Location"
                      value={bulkLocation}
                      onChange={(e) => setBulkLocation(e.target.value)}
                      placeholder="e.g. Oued Fès"
                      required
                    />
                  )}
                  {predefinedPlaces.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-[var(--muted)] block">Or custom location</span>
                      <input
                        type="text"
                        value={bulkCustomLocation}
                        placeholder="e.g. Sebou River"
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                        onChange={(e) => {
                          setBulkCustomLocation(e.target.value);
                          if (e.target.value) setBulkLocation("");
                        }}
                      />
                    </div>
                  )}
                  {activity?.requiresCheck && (
                    <Select
                      label="Partner Club (Optional)"
                      value={bulkClubId}
                      onChange={(e) => setBulkClubId(e.target.value)}
                    >
                      <option value="">— Select Partner Club —</option>
                      {clubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Select
                    label="Assigned Coach / Instructor (Optional)"
                    value={bulkCoachId}
                    onChange={(e) => setBulkCoachId(e.target.value)}
                  >
                    <option value="">— Select Coach / Instructor —</option>
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Capacity"
                    type="number"
                    min={1}
                    value={bulkCapacity}
                    onChange={(e) => setBulkCapacity(e.target.value)}
                    placeholder="e.g. 12"
                  />
                  <Button type="submit" className="w-full" loading={submittingEvent}>Generate & Schedule 4 Events</Button>
                </form>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSubmittingEvent(true);
                    const formData = new FormData(e.currentTarget);
                    try {
                      const res = await fetch(`/api/admin/activities/${activity.id}/series`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          activityId: activity.id,
                          startDate: formData.get("startDate"),
                          repeatIntervalWeeks: Number(formData.get("repeatIntervalWeeks")) || 1,
                          count: Number(formData.get("count")) || 10,
                          location: formData.get("location") || null,
                          capacity: formData.get("capacity") ? Number(formData.get("capacity")) : null,
                          coachId: (formData.get("coachId") as string) || null,
                          clubId: (formData.get("clubId") as string) || null,
                        }),
                      });
                      if (res.ok) {
                        const data = await res.json();
                        setMessage({ text: `Successfully generated recurring series of ${data.sessionsCount} sessions.`, tone: "success" });
                        loadActivityData();
                      } else {
                        const data = await res.json();
                        setMessage({ text: data.error || "Failed to generate series.", tone: "danger" });
                      }
                    } catch {
                      setMessage({ text: "Network error generating series.", tone: "danger" });
                    } finally {
                      setSubmittingEvent(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <Input label="Series Start Date & Time" name="startDate" type="datetime-local" required />
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[var(--muted)] uppercase">Repeat Frequency</label>
                    <select name="repeatIntervalWeeks" className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-xs font-semibold">
                      <option value="1">Every Week (Weekly)</option>
                      <option value="2">Every 2 Weeks (Bi-Weekly)</option>
                      <option value="4">Every 4 Weeks (Monthly)</option>
                    </select>
                  </div>
                  <Input label="Number of Sessions to Generate" name="count" type="number" defaultValue={10} min={1} max={52} required />
                  <Input label="Location" name="location" placeholder="e.g. Club Nautique" />
                  <Input label="Capacity Limit" name="capacity" type="number" placeholder="Optional capacity limit" />
                  <Select label="Assigned Coach / Instructor (Optional)" name="coachId" defaultValue="">
                    <option value="">-- Select Coach / Instructor --</option>
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  {activity?.requiresCheck && (
                    <Select label="Partner Club (Optional)" name="clubId" defaultValue="">
                      <option value="">-- Select Partner Club --</option>
                      {clubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Button type="submit" className="w-full" loading={submittingEvent}>Generate Recurring Series</Button>
                </form>
              )}
            </Card>

            {/* Price reference mini-card */}
            <Card>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-2">Price Reference</p>
              <div className="rounded-xl bg-[var(--primary-light)] border border-[var(--primary)]/20 px-4 py-3">
                <p className="text-2xl font-extrabold text-[var(--primary)]">{(activity.creditCost * creditRate).toLocaleString()} DZD</p>
                <p className="text-xs text-[var(--muted)] mt-0.5">{activity.creditCost} credit{activity.creditCost > 1 ? "s" : ""} × {creditRate.toLocaleString()} DZD/credit</p>
              </div>
              {activity.duration && (
                <div className="mt-2 flex items-center gap-2 text-sm text-[var(--muted)]">
                  <svg className="h-4 w-4 text-[var(--muted)] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="font-semibold text-[var(--foreground)]">{activity.duration}</span>
                </div>
              )}
              <div className="mt-2 flex items-center gap-2 text-sm text-[var(--muted)]">
                <svg className="h-4 w-4 text-[var(--muted)] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span className="font-semibold text-[var(--foreground)]">
                  {(activity.eventType === "whatsapp" || activity.eventType === "variable") ? "Variable (announced via WhatsApp group)" : "Fixed (e.g., each Sunday)"}
                </span>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ── History Tab ─────────────────────────────────────────────── */}
      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Event History</h2>
            <span className="text-xs text-[var(--muted)] font-semibold">{pastAndCancelledSessions.length} event{pastAndCancelledSessions.length !== 1 ? "s" : ""}</span>
          </div>
          {pastAndCancelledSessions.length === 0 ? (
            <Card>
              <EmptyState
                title="No past events"
                description="Past and cancelled events will appear here after they occur."
                icon={
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                }
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {pastAndCancelledSessions.map((session) => (
                <div key={session.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-sm)]">
                  {/* Session header */}
                  <div
                    onClick={() => toggleExpandEvent(session.id)}
                    className="p-4 flex items-center justify-between cursor-pointer hover:bg-[var(--surface-2)] transition"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        session.active ? "bg-[var(--surface-2)] text-[var(--muted)]" : "bg-red-500/15 text-red-400"
                      }`}>
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                      </div>
                      <div>
                        <p className="font-bold text-[var(--foreground)]">{formatDate(session.sessionDate, locale, true)}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs text-[var(--muted)] flex items-center gap-1">
                            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                            {session.location || "Unspecified"}
                          </span>
                          <Badge tone={session.active ? "default" : "danger"} size="sm">
                            {session.active ? "Past" : "Cancelled"}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone={session.redemptions.length > 0 ? "default" : "warning"}>
                        {session.redemptions.length} attendee{session.redemptions.length === 1 ? "" : "s"}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingSession(session);
                        }}
                        className="text-[var(--primary)] hover:opacity-80 font-bold"
                      >
                        Edit
                      </Button>
                      <svg className={`h-4 w-4 text-[var(--muted)] transition-transform ${expandedEventId === session.id ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>

                  {/* Expanded attendee list */}
                  {expandedEventId === session.id && (
                    <div className="border-t border-[var(--border)] bg-[var(--surface-2)]/50 p-4 space-y-4">

                      {/* Add Client to past event */}
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-3">Add Client</h4>
                        <div className="flex flex-col sm:flex-row gap-3">
                          <div className={`relative event-search-container-${session.id} flex-1 z-30`}>
                            <input
                              type="text"
                              placeholder="Type client name…"
                              value={searchQueryForEvent[session.id] || ""}
                              onChange={(e) => { setSearchQueryForEvent((p) => ({ ...p, [session.id]: e.target.value })); setShowEventDropdown((p) => ({ ...p, [session.id]: true })); if (!e.target.value) setSelectedClientForEvent((p) => ({ ...p, [session.id]: "" })); }}
                              onFocus={() => setShowEventDropdown((p) => ({ ...p, [session.id]: true }))}
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                            />
                            {showEventDropdown[session.id] && (
                              <div className="absolute left-0 right-0 z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                                {(() => {
                                  const q = (searchQueryForEvent[session.id] || "").toLowerCase();
                                  const matching = q ? clients.filter((c) => c.fullName.toLowerCase().split(/\s+/).some((p) => p.startsWith(q))) : clients;
                                  if (matching.length === 0) return <p className="p-3 text-xs text-[var(--muted)] text-center">No clients match</p>;
                                  return matching.map((c) => (
                                    <button key={c.id} type="button"
                                      onClick={() => { setSelectedClientForEvent((p) => ({ ...p, [session.id]: c.id })); setSearchQueryForEvent((p) => ({ ...p, [session.id]: c.fullName })); setShowEventDropdown((p) => ({ ...p, [session.id]: false })); }}
                                      className="w-full px-3 py-2.5 text-start text-xs hover:bg-[var(--surface-2)] transition flex items-center justify-between border-b border-[var(--border)] last:border-0"
                                    >
                                      <span className="font-bold">{c.fullName}</span>
                                      <Badge tone={c.balance === 0 ? "danger" : c.balance <= 2 ? "warning" : "success"} size="sm">{c.balance} credits</Badge>
                                    </button>
                                  ));
                                })()}
                              </div>
                            )}
                          </div>
                          <Button onClick={() => handleRegisterClient(session.id)} loading={registeringEventId === session.id} disabled={!selectedClientForEvent[session.id]} className="shrink-0">
                            Register
                          </Button>
                        </div>
                      </div>

                      {session.clubId && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                              Club Check-ins ({sessionCheckIns[session.id]?.length || 0}) — {session.club?.name}
                            </h4>
                            <button
                              type="button"
                              onClick={() => loadSessionCheckIns(session.id)}
                              className="text-[10px] font-bold text-[var(--primary)] hover:opacity-80 uppercase tracking-wider"
                            >
                              Refresh
                            </button>
                          </div>
                          {(!sessionCheckIns[session.id] || sessionCheckIns[session.id].length === 0) ? (
                            <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg">
                              No check-ins recorded yet.
                            </p>
                          ) : (
                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden max-h-36 overflow-y-auto">
                              {sessionCheckIns[session.id].map((ci) => (
                                <li key={ci.id} className="flex items-center justify-between px-2.5 py-1.5 text-xs hover:bg-[var(--surface-2)]/50">
                                  <div>
                                    <p className="font-bold text-[var(--foreground)]">{ci.client?.fullName || "Unknown Client"}</p>
                                  </div>
                                  <div className="text-end">
                                    <span className="text-[var(--muted)] font-medium">
                                      {new Date(ci.checkedAt).toLocaleTimeString("fr-DZ", { hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {/* Attendees */}
                      <div>

                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Attendees ({session.redemptions.length})</h4>
                        </div>
                        {session.redemptions.length === 0 ? (
                          <p className="text-xs text-[var(--muted)] italic p-2 border border-dashed border-[var(--border)] rounded-lg">No clients were registered.</p>
                        ) : (
                          <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden">
                            {[...session.redemptions].sort((a, b) => a.client.fullName.localeCompare(b.client.fullName)).map((red) => (
                              <li key={red.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                                <div>
                                  <p className="font-bold flex items-center gap-1.5">
                                    {red.client.fullName}
                                    {red.creditsUsed === 0.7 && (
                                      <span className="text-[10px] bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)] rounded px-1.5 py-0.5 font-semibold">Kid</span>
                                    )}
                                  </p>
                                  <p className="text-[10px] text-[var(--muted)] mt-0.5 flex items-center flex-wrap gap-2">
                                    {red.client.phone && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <svg className="h-3 w-3 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                                        </svg>
                                        {red.client.phone}
                                      </span>
                                    )}
                                    {red.client.email && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <svg className="h-3 w-3 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                        </svg>
                                        {red.client.email}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="text-[var(--muted)] text-xs tabular-nums">
                                    {red.checkIns && red.checkIns.length > 0 ? (
                                      <>Checked in: {formatDate(red.checkIns[0].scannedAt, locale, true)}</>
                                    ) : (
                                      <>Event: {formatDate(session.sessionDate, locale, true)}</>
                                    )}
                                  </span>
                                  <Button variant="danger" size="sm" loading={refundingRedemptionId === red.id} onClick={() => handleRefundClient(red.id)}>Remove</Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Permanently delete */}
                      {isSuperAdmin && (
                        <div className="flex justify-end">
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={deletingSessionId === session.id}
                            onClick={() => handleHardDeleteEvent(session.id, session.redemptions.length)}
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/15 font-bold"
                          >
                            <span className="flex items-center gap-1">
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                              Erase Permanently
                            </span>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Gallery Tab ─────────────────────────────────────────────── */}
      {activeTab === "gallery" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div>
            <h2 className="text-lg font-bold mb-4">Photo & Video Gallery</h2>
            <GalleryManager activityId={params.id} gallery={galleryItems} onSaved={loadActivityData} />
          </div>
          <div>
            <h2 className="text-lg font-bold mb-4">Tips</h2>
            <Card>
              <ul className="space-y-2.5 text-sm text-[var(--muted)]">
                {[
                  "Use Unsplash links for high quality photos",
                  "For videos, use YouTube embed URLs (youtube.com/embed/…)",
                  "Add captions to describe each media item",
                  "Click any image to open fullscreen lightbox",
                  "Click × on an item to remove it",
                ].map((tip, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[var(--primary)] mt-0.5 shrink-0">•</span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}

      {/* ── Equipment Tab ───────────────────────────────────────────── */}
      {activeTab === "equipment" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div>
            <h2 className="text-lg font-bold mb-4">Equipment List</h2>
            <EquipmentManager activityId={params.id} equipment={equipmentItems} onSaved={loadActivityData} />
          </div>
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Equipment Types</h2>
            <Card>
              <div className="space-y-3 text-sm">
                {[
                  {
                    icon: (
                      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ),
                    label: "Provided",
                    desc: "Included in the activity price. Client does not pay extra.",
                    color: "text-emerald-400"
                  },
                  {
                    icon: (
                      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
                      </svg>
                    ),
                    label: "Rent",
                    desc: "Client can rent this item on-site. Set the rental price.",
                    color: "text-amber-400"
                  },
                  {
                    icon: (
                      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 00-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 00-16.536-1.84M7.5 14.25L5.106 5.272M6 20.25a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm12.75 0a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
                      </svg>
                    ),
                    label: "Buy",
                    desc: "Client must purchase. Available at location or bring their own.",
                    color: "text-[var(--primary)]"
                  },
                ].map((t) => (
                  <div key={t.label} className="flex items-start gap-3">
                    <span className={`mt-0.5 ${t.color}`}>{t.icon}</span>
                    <div>
                      <p className={`font-semibold text-sm ${t.color}`}>{t.label}</p>
                      <p className="text-xs text-[var(--muted)] mt-0.5">{t.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-2">Coming Soon</p>
              <p className="text-sm text-[var(--muted)]">Rental booking system and equipment inventory tracking will be available in a future update.</p>
            </Card>
          </div>
        </div>
      )}

      {/* ── Expenses Tab ────────────────────────────────────────────── */}
      {activeTab === "expenses" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Predefined Expense Elements (Templates)</h2>
            <Card padding={false} className="overflow-hidden">
              {activity.expenses.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--muted)]">No predefined expense elements yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-start text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                        <th className="px-5 py-3">Expense Item</th>
                        <th className="px-5 py-3">Unit Cost</th>
                        <th className="px-5 py-3">Notes</th>
                        <th className="px-5 py-3 text-end">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {activity.expenses.map((exp) => (
                        <tr key={exp.id} className="hover:bg-[var(--surface-2)]/50">
                          <td className="px-5 py-3">
                            <p className="font-bold">{exp.name}</p>
                            <p className="text-[10px] text-[var(--muted)]">{formatDate(exp.createdAt, locale)}</p>
                          </td>
                          <td className="px-5 py-3 font-bold tabular-nums text-[var(--foreground)]">
                            {exp.amount > 0 ? `${exp.amount.toLocaleString()} DA` : "Variable"}
                          </td>
                          <td className="px-5 py-3 text-xs text-[var(--muted)] max-w-xs truncate">{exp.notes ?? "—"}</td>
                          <td className="px-5 py-3 text-end">
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteExpense(exp.id)} loading={deletingExpenseId === exp.id} className="text-red-400 hover:text-red-300">Delete</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Create Expense Element</h2>
            <Card>
              <form onSubmit={handleAddExpense} className="space-y-4">
                <Input label="Expense Title / Item" name="name" placeholder="e.g. Boat place, Coach, Water" required />
                <Input label="Unit Cost (DA) - Set 0 for Variable" name="amount" type="number" min={0} placeholder="e.g. 1500 (or 0 for variable)" required />
                <Textarea label="Notes" name="notes" placeholder="Details about this expense element..." />
                <Button type="submit" className="w-full" loading={submittingExpense}>Create Element</Button>
              </form>
            </Card>
          </div>
        </div>
      )}

      {/* Image Edit Modal */}
      {showImageEdit && (
        <ImageEditModal
          activityId={params.id}
          current={activity.imageUrl}
          onClose={() => setShowImageEdit(false)}
          onSaved={loadActivityData}
        />
      )}

      {/* Edit Session Modal */}
      {editingSession && (
        <EditSessionModal
          session={editingSession}
          clubs={clubs}
          coaches={coaches}
          predefinedPlaces={predefinedPlaces}
          onClose={() => setEditingSession(null)}
          onSaved={loadActivityData}
        />
      )}

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.title}
        message={confirmConfig.message}
        isDanger={confirmConfig.isDanger}
        onConfirm={() => {
          confirmConfig.onConfirm();
          setConfirmConfig((prev) => ({ ...prev, isOpen: false }));
        }}
        onCancel={() => setConfirmConfig((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
