"use client";

import { useRef, useState } from "react";
import { Alert, Button, Input, ModalShell, Select, Textarea } from "@/components/admin/ui";
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_SIZES,
  inferArticleCategory,
  slugifyArticleCode,
  trimSlugEdges,
  type EquipmentCategory,
} from "@/lib/swim-equipment-utils";
import {
  afterStale,
  afterUnrecorded,
  fitWithin,
  joiningArticle,
  LANGS,
  newColour,
  photoProblem,
  SHOP_CATEGORIES,
  toBody,
  type ArticleInfo,
  type Draft,
  type DraftColour,
  type ShopProduct,
} from "./product-input";
import type { ProductData } from "./ProductsDesk";
import { productError, type StoreKey, type StoreLang } from "./store-labels";
import { post } from "./store-post";

type L = (key: StoreKey, values?: Record<string, string | number>) => string;
type Message = { tone: "danger" | "warning"; text: string };
type Change = (colour: DraftColour) => Partial<DraftColour>;

const FLAGS = [
  ["published", "fPublished"],
  ["featured", "fFeatured"],
  ["is_new", "fIsNew"],
  ["no_member_discount", "fNoDiscount"],
] as const;

/** At most 1600 px and JPEG, so a phone photo goes through on a slow line. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  // A see-through PNG would turn black as JPEG.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no photo"))), "image/jpeg", 0.85)
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] px-3 text-sm">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function ProductForm({
  initial,
  articles,
  lang,
  l,
  reload,
  onClose,
  onSaved,
}: {
  initial: Draft;
  articles: ArticleInfo[];
  lang: StoreLang;
  l: L;
  reload: () => Promise<ProductData | null>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  // A second tap can arrive before the button is greyed out.
  const working = useRef(false);

  const patch = (changes: Partial<Draft>) => setDraft((d) => ({ ...d, ...changes }));
  const patchColour = (key: string, change: Change) =>
    setDraft((d) => ({ ...d, colours: d.colours.map((c) => (c.key === key ? { ...c, ...change(c) } : c)) }));
  const fail = (text: string) => setMessage({ tone: "danger", text });

  const save = async () => {
    if (working.current) return;
    const built = toBody(draft, articles);
    if ("error" in built) return fail(l(built.error, built.values));
    working.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const url = draft.id ? `/api/admin/store/products/${draft.id}` : "/api/admin/store/products";
      const result = await post(url, built.body);
      if ("data" in result) {
        if (result.data.recorded) return onSaved();
        setDraft(afterUnrecorded(draft, result.data.product as ShopProduct));
        fail(l("fSavedNotInErp"));
        await reload();
      } else if (result.error === "stale" && draft.id) {
        const fresh = (await reload())?.products.find((p) => p.id === draft.id);
        if (!fresh) return fail(l("fStaleUnread"));
        setDraft(afterStale(draft, fresh));
        setMessage({ tone: "warning", text: l(fresh.colours.length ? "fStaleReloaded" : "fStaleKept") });
      } else {
        // A new product that "already exists" may be the one just saved: the list shows it.
        if (result.error === "code_taken") await reload();
        fail(productError(lang, result.error));
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const addPhotos = async (key: string, files: File[]) => {
    setMessage(null);
    for (const file of files) {
      const problem = photoProblem(file);
      if (problem) {
        fail(`${file.name}: ${l(problem)}`);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const data = new FormData();
        data.append("file", await shrink(file), "photo.jpg");
        const res = await fetch("/api/admin/store/uploads", { method: "POST", body: data });
        const answer = await res.json().catch(() => null);
        if (res.ok && answer?.url) patchColour(key, (c) => ({ photos: [...c.photos, answer.url] }));
        else if (answer?.error && answer.error !== "store unavailable") fail(productError(lang, answer.error));
        else fail(l("fPhotoFailed"));
      } catch {
        fail(l("fPhotoFailed"));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const removed = draft.had.filter((code) => !draft.colours.some((c) => c.code === code));

  return (
    <ModalShell
      title={l(draft.id ? "fEditTitle" : "fNewTitle")}
      closeLabel={l("close")}
      onClose={onClose}
      busy={busy}
      maxWidth="max-w-2xl"
      footer={
        <>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={onClose}>{l("close")}</Button>
            <Button className="flex-1" loading={busy} disabled={uploading > 0} onClick={() => void save()}>
              {l(uploading ? "fUploading" : "fSave")}
            </Button>
          </div>
        </>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
        {LANGS.map((code) => (
          // French is the product's own text; the others are only needed when they differ.
          <details key={code} open={code === "fr"} className="rounded-lg border border-[var(--border)] p-3">
            <summary className="cursor-pointer font-semibold text-[var(--foreground)]">{l(`fLang_${code}`)}</summary>
            <div className="mt-3 space-y-3" dir={code === "ar" ? "rtl" : "ltr"}>
              {(["title", "subtitle", "description"] as const).map((field) => {
                const props = {
                  label: l(field === "title" ? "fTitle" : field === "subtitle" ? "fSubtitle" : "fDescription"),
                  value: draft.texts[code][field],
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    patch({ texts: { ...draft.texts, [code]: { ...draft.texts[code], [field]: e.target.value } } }),
                };
                return field === "description" ? <Textarea key={field} {...props} /> : <Input key={field} {...props} />;
              })}
            </div>
          </details>
        ))}

        <Input label={l("fBrand")} maxLength={100} value={draft.brand} onChange={(e) => patch({ brand: e.target.value })} />

        <div>
          <p className="mb-1.5 font-medium text-[var(--foreground)]">{l("fCategories")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SHOP_CATEGORIES.map((category) => (
              <Check
                key={category}
                label={l(`cat_${category}`)}
                checked={draft.categories.includes(category)}
                onChange={(on) =>
                  patch({ categories: on ? [...draft.categories, category] : draft.categories.filter((c) => c !== category) })
                }
              />
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {FLAGS.map(([flag, label]) => (
            <Check key={flag} label={l(label)} checked={draft[flag]} onChange={(on) => patch({ [flag]: on })} />
          ))}
        </div>

        {draft.colours.map((colour, i) => (
          <ColourFields
            key={colour.key}
            draft={draft}
            colour={colour}
            number={i + 1}
            articles={articles}
            l={l}
            onChange={(change) => patchColour(colour.key, change)}
            onRemove={() => patch({ colours: draft.colours.filter((c) => c.key !== colour.key) })}
            onPhotos={(files) => void addPhotos(colour.key, files)}
            onBadSize={() => fail(l("perr_size"))}
          />
        ))}
        {removed.length > 0 && <Alert tone="warning">{l("fRemoved", { codes: removed.join(", ") })}</Alert>}
        {/* A product without colour names cannot be given a second colour. */}
        {draft.named !== false && (
          <Button variant="secondary" className="w-full" onClick={() => patch({ colours: [...draft.colours, newColour()] })}>
            {l("fAddColour")}
          </Button>
        )}
      </fieldset>
    </ModalShell>
  );
}

function ColourFields({
  draft,
  colour,
  number,
  articles,
  l,
  onChange,
  onRemove,
  onPhotos,
  onBadSize,
}: {
  draft: Draft;
  colour: DraftColour;
  number: number;
  articles: ArticleInfo[];
  l: L;
  onChange: (change: Change) => void;
  onRemove: () => void;
  onPhotos: (files: File[]) => void;
  onBadSize: () => void;
}) {
  const [other, setOther] = useState("");
  const code = trimSlugEdges(colour.code);
  const article = articles.find((a) => a.code === code);
  const joining = joiningArticle(draft, colour, articles);
  const text = (field: "nameFr" | "nameAr" | "nameEn" | "price" | "cost") => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange(() => ({ [field]: e.target.value }));
  const has = (size: string) => colour.sizes.some((s) => s.size.toLowerCase() === size.toLowerCase());
  const addSize = (typed: string) => {
    const size = typed.trim();
    if (!size) return;
    if (size.includes("/") || has(size)) return onBadSize();
    onChange((c) => ({ sizes: [...c.sizes, { size, stock: "" }] }));
    setOther("");
  };

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border-strong)] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold text-[var(--foreground)]">{l("fColour", { n: number })}</p>
        {draft.colours.length > 1 && <Button variant="ghost" onClick={onRemove}>{l("fRemoveColour")}</Button>}
      </div>

      {draft.named !== false && (
        <>
          <Input
            label={l("fColourName")}
            hint={draft.named === null && draft.colours.length === 1 ? l("fColourNameHint") : undefined}
            dir="ltr"
            value={colour.nameFr}
            onChange={text("nameFr")}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input label={l("fColourNameAr")} dir="rtl" value={colour.nameAr} onChange={text("nameAr")} />
            <Input label={l("fColourNameEn")} dir="ltr" value={colour.nameEn} onChange={text("nameEn")} />
          </div>
        </>
      )}
      <Input
        label={l("fCode")}
        hint={colour.saved ? undefined : l("fCodeHint")}
        dir="ltr"
        autoCapitalize="none"
        maxLength={60}
        disabled={colour.saved}
        value={colour.code}
        onChange={(e) => onChange(() => ({ code: slugifyArticleCode(e.target.value) }))}
      />
      <div className="grid grid-cols-2 gap-2">
        <Input label={l("fPrice")} dir="ltr" inputMode="numeric" value={colour.price} onChange={text("price")} />
        <Input
          label={l("fCost")}
          dir="ltr"
          inputMode="numeric"
          value={colour.cost ?? (article ? String(article.cost) : "")}
          onChange={text("cost")}
        />
      </div>
      <Select
        label={l("fErpCategory")}
        value={colour.category ?? article?.category ?? inferArticleCategory(code)}
        onChange={(e) => onChange(() => ({ category: e.target.value as EquipmentCategory }))}
      >
        {EQUIPMENT_CATEGORIES.map((category) => (
          <option key={category} value={category}>{l(`ecat_${category}`)}</option>
        ))}
      </Select>

      <div className="space-y-2">
        <p className="font-medium text-[var(--foreground)]">{l("fPhotos")}</p>
        {colour.photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {colour.photos.map((url, i) => (
              <li key={url} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="aspect-square w-full rounded-lg border border-[var(--border)] object-cover" />
                {i > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onClick={() => onChange((c) => ({ photos: [url, ...c.photos.filter((p) => p !== url)] }))}
                  >
                    {l("fMakeFirst")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => onChange((c) => ({ photos: c.photos.filter((p) => p !== url) }))}
                >
                  {l("fRemovePhoto")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] px-3 font-semibold text-[var(--foreground)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--primary)]">
          {l("fAddPhotos")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            multiple
            className="sr-only"
            onChange={(e) => {
              // The list empties with the field, so it is copied first.
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              onPhotos(files);
            }}
          />
        </label>
      </div>

      <div className="space-y-2">
        <p className="font-medium text-[var(--foreground)]">{l("fSizes")}</p>
        {colour.sizes.map(({ size, stock }) => (
          <div key={size} className="flex items-center gap-2">
            <bdi className="min-w-0 flex-1 break-all font-semibold">{size}</bdi>
            {draft.shopSkus.includes(`${code}/${size}`) ? (
              <span className="text-xs text-[var(--muted)]">{l("fInShop")}</span>
            ) : (
              <input
                aria-label={l("fCount", { size })}
                placeholder={l("fCount", { size })}
                dir="ltr"
                inputMode="numeric"
                value={stock}
                onChange={(e) =>
                  onChange((c) => ({ sizes: c.sizes.map((s) => (s.size === size ? { size, stock: e.target.value } : s)) }))
                }
                className="min-h-[44px] w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
              />
            )}
            <button
              type="button"
              aria-label={l("fRemoveSize", { size })}
              onClick={() => onChange((c) => ({ sizes: c.sizes.filter((s) => s.size !== size) }))}
              className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-[var(--border)] font-bold text-[var(--muted)]"
            >
              X
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-1.5" dir="ltr">
          {EQUIPMENT_SIZES.filter((size) => !has(size)).map((size) => (
            <Button key={size} variant="secondary" size="sm" onClick={() => addSize(size)}>+ {size}</Button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label={l("fOtherSize")}
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addSize(other);
              }}
            />
          </div>
          <Button variant="secondary" onClick={() => addSize(other)}>{l("fAddSize")}</Button>
        </div>
      </div>

      {joining && (
        <Alert tone="warning">
          <p>{l("fJoins", { name: joining.name, n: joining.stockQty ?? "-" })}</p>
          {!joining.active && <p className="mt-1">{l("fJoinsOff")}</p>}
        </Alert>
      )}
    </div>
  );
}
