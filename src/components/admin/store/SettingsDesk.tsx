"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, SectionTitle, SkeletonCard, Textarea } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";
import { fitPhoto } from "./fit-photo";
import { LANGS, photoProblem, type ShopProduct } from "./product-input";
import { SaveBar, type Message } from "./SaveBar";
import { settingsToSend, TEXT_SETTINGS, type ShopSettings } from "./settings-input";
import { productError, storeError, storeLabel, type StoreKey } from "./store-labels";
import { post } from "./store-post";

// What the shop shows that is not a product. Staff look; only the super admin changes.

const TEXT_LABELS: Record<(typeof TEXT_SETTINGS)[number], StoreKey> = {
  announcement: "sAnnouncement",
  hero_title: "sHeroTitle",
  hero_text: "sHeroText",
  returns: "sReturns",
  seller: "sSeller",
};
const SINGLE_LABELS: Record<string, StoreKey> = {
  hero_image_url: "sHeroPhoto",
  size_guide_image_url: "sSizeGuide",
  whatsapp: "sWhatsapp",
  pixel_id: "sPixel",
  member_discount_percent: "sDiscount",
};

export function SettingsDesk({ canEdit }: { canEdit: boolean }) {
  const { locale: lang, dir } = useTranslations();
  const l = (key: StoreKey, values?: Record<string, string | number>) => storeLabel(lang, key, values);

  const [saved, setSaved] = useState<ShopSettings | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [featured, setFeatured] = useState<string[]>([]);
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  // A second tap can arrive before the button is greyed out.
  const working = useRef(false);

  const show = (answer: ShopSettings) => {
    setSaved(answer);
    setTyped(answer.settings);
    setFeatured(answer.featured_product_ids);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const [settings, list] = await Promise.all(
        ["/api/admin/store/settings", "/api/admin/store/products"].map(async (url) => {
          const res = await fetch(url, { cache: "no-store" });
          return { ok: res.ok, body: await res.json().catch(() => null) };
        })
      );
      if (settings.ok && list.ok && settings.body && list.body) {
        show(settings.body);
        setProducts(list.body.products);
        setProblem(null);
      } else setProblem(String(settings.body?.error ?? list.body?.error ?? "store unavailable"));
    } catch {
      setProblem("store unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (problem === "store not connected") {
    return <EmptyState title={l("notConnected")} description={l("notConnectedHint")} />;
  }

  const changes = saved ? settingsToSend(saved, typed, featured) : {};
  const set = (key: string, value: string) => {
    setMessage(null);
    setTyped((now) => ({ ...now, [key]: value }));
  };
  /** A refused key in the words of its field. */
  const keyName = (key: string) => {
    if (SINGLE_LABELS[key]) return l(SINGLE_LABELS[key]);
    const [, name, code] = /^(.+)_(fr|ar|en)$/.exec(key) ?? [];
    const label = TEXT_LABELS[name as keyof typeof TEXT_LABELS];
    return label ? `${l(label)} (${code.toUpperCase()})` : key;
  };

  const save = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const answer = await post("/api/admin/store/settings", changes);
      if ("data" in answer) {
        show(answer.data as unknown as ShopSettings);
        setMessage({ tone: "success", text: l("sSaved") });
      } else if (answer.keys?.length) {
        setMessage({ tone: "danger", text: l("sRefused", { names: answer.keys.map(keyName).join(", ") }) });
      } else {
        setMessage({ tone: "danger", text: answer.error === "store unavailable" ? l("serr_unavailable") : storeError(lang, answer.error) });
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const addPhoto = async (key: string, file: File) => {
    setMessage(null);
    const refused = photoProblem(file);
    if (refused) return setMessage({ tone: "danger", text: `${file.name}: ${l(refused)}` });
    setUploading(true);
    try {
      const data = new FormData();
      data.append("file", await fitPhoto(file), "photo.jpg");
      const res = await fetch("/api/admin/store/uploads", { method: "POST", body: data });
      const answer = await res.json().catch(() => null);
      if (res.ok && answer?.url) set(key, answer.url);
      else {
        const known = answer?.error && answer.error !== "store unavailable";
        setMessage({ tone: "danger", text: known ? productError(lang, answer.error) : l("fPhotoFailed") });
      }
    } catch {
      setMessage({ tone: "danger", text: l("fPhotoFailed") });
    } finally {
      setUploading(false);
    }
  };

  const photo = (key: string, hint?: StoreKey) => (
    <Card className="space-y-2 text-sm">
      <SectionTitle>{l(SINGLE_LABELS[key])}</SectionTitle>
      {hint && <p className="text-xs text-[var(--muted)]">{l(hint)}</p>}
      {typed[key] && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={typed[key]} alt="" className="max-h-48 rounded-lg border border-[var(--border)] object-contain" />
          {canEdit && (
            <Button variant="ghost" onClick={() => set(key, "")}>{l("fRemovePhoto")}</Button>
          )}
        </>
      )}
      {canEdit && (
        <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] px-3 font-semibold text-[var(--foreground)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--primary)]">
          {l(uploading ? "fUploading" : "sAddPhoto")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void addPhoto(key, file);
            }}
          />
        </label>
      )}
    </Card>
  );

  const single = (key: string, hint?: StoreKey) => (
    <Input
      label={l(SINGLE_LABELS[key])}
      hint={hint && l(hint)}
      dir="ltr"
      inputMode="numeric"
      value={typed[key] ?? ""}
      onChange={(e) => set(key, e.target.value)}
    />
  );

  return (
    <div dir={dir}>
      <PageHeader
        title={l("sTitle")}
        description={l("sSubtitle")}
        action={
          <Button variant="secondary" loading={loading} onClick={() => void load()}>
            {l("refresh")}
          </Button>
        }
      />

      <div className="mb-3 space-y-2">
        {problem && (
          <Alert tone="warning">{problem === "store unavailable" ? l("shopDown") : storeError(lang, problem)}</Alert>
        )}
        {!canEdit && <p className="text-xs text-[var(--muted)]">{l("ownerOnly")}</p>}
      </div>

      {saved === null && loading && <SkeletonCard rows={4} />}
      {saved && (
        <>
          <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-3">
            <Card className="space-y-3 text-sm">
              {single("member_discount_percent", "sDiscountHint")}
              {single("whatsapp")}
              {single("pixel_id")}
            </Card>

            {TEXT_SETTINGS.map((name) => {
              const Field = name === "announcement" || name === "hero_title" ? Input : Textarea;
              return (
                <Card key={name} className="space-y-3 text-sm">
                  <SectionTitle>{l(TEXT_LABELS[name])}</SectionTitle>
                  {LANGS.map((code) => (
                    <div key={code} dir={code === "ar" ? "rtl" : "ltr"}>
                      <Field
                        label={l(`fLang_${code}`)}
                        value={typed[`${name}_${code}`] ?? ""}
                        onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                          set(`${name}_${code}`, e.target.value)
                        }
                      />
                    </div>
                  ))}
                </Card>
              );
            })}

            {photo("hero_image_url", "sHeroHint")}
            {photo("size_guide_image_url")}

            <Card className="space-y-2 text-sm">
              <SectionTitle>{l("sFeatured")}</SectionTitle>
              <p className="text-xs text-[var(--muted)]">{l("sFeaturedHint")}</p>
              {products.length === 0 && <p>{l("pEmpty")}</p>}
              <div className="grid gap-2 sm:grid-cols-2">
                {products.map((product) => (
                  <label key={product.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] px-3">
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0"
                      checked={featured.includes(product.id)}
                      onChange={(e) => {
                        setMessage(null);
                        setFeatured((now) => (e.target.checked ? [...now, product.id] : now.filter((id) => id !== product.id)));
                      }}
                    />
                    <span className="min-w-0 break-words">
                      <bdi>{product.texts[lang]?.title || product.texts.fr.title}</bdi>
                      {!product.published && <span className="ms-2 text-xs text-[var(--muted)]">{l("pHidden")}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </Card>
          </fieldset>
          {canEdit && (
            <SaveBar
              message={message}
              label={l("fSave")}
              busy={busy}
              disabled={uploading || Object.keys(changes).length === 0}
              onSave={() => void save()}
            />
          )}
        </>
      )}
    </div>
  );
}
