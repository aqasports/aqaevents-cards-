"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, EmptyState, PageHeader, SkeletonCard } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";
import { formatDA, type StockLevel } from "@/lib/swim-equipment-utils";
import { parseDinars } from "./order-input";
import { newDraft, toDraft, unlinkedCodes, type ArticleInfo, type Draft, type ShopProduct } from "./product-input";
import { ProductForm } from "./ProductForm";
import { productError, storeLabel, type StoreKey, type StoreLang } from "./store-labels";
import { post } from "./store-post";

// Online products, phone first. Staff see them and count; only the super admin creates and edits.

type L = (key: StoreKey, values?: Record<string, string | number>) => string;
export interface ProductData {
  products: ShopProduct[];
  articles: ArticleInfo[];
}

export function ProductsDesk({ canEdit }: { canEdit: boolean }) {
  const { locale: lang, dir } = useTranslations();
  const l: L = (key, values) => storeLabel(lang, key, values);

  const [data, setData] = useState<ProductData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async (): Promise<ProductData | null> => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/store/products", { cache: "no-store" });
      const answer = await res.json().catch(() => null);
      if (res.ok && answer) {
        setData(answer);
        setProblem(null);
        return answer;
      }
      setProblem(String(answer?.error ?? "store unavailable"));
    } catch {
      setProblem("store unavailable");
    } finally {
      setLoading(false);
    }
    return null;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counted = (row: StockLevel) =>
    setData(
      (now) =>
        now && {
          ...now,
          products: now.products.map((p) => ({ ...p, stock: p.stock.map((s) => (s.sku === row.sku ? row : s)) })),
        }
    );
  const open = (draft: Draft) => {
    setSaved(false);
    setEditing(draft);
  };
  const close = () => {
    setEditing(null);
    void load();
  };

  if (problem === "store not connected") {
    return <EmptyState title={l("notConnected")} description={l("notConnectedHint")} />;
  }

  return (
    <div dir={dir}>
      <PageHeader
        title={l("pTitle")}
        description={l("pSubtitle")}
        action={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" loading={loading} onClick={() => void load()}>
              {l("refresh")}
            </Button>
            {canEdit && data && (
              <Button className="flex-1" onClick={() => open(newDraft())}>
                {l("pNew")}
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-3 space-y-2">
        {problem && (
          <Alert tone="warning">{problem === "store unavailable" ? l("shopDown") : productError(lang, problem)}</Alert>
        )}
        {saved && <Alert tone="success">{l("fSaved")}</Alert>}
        {data && data.products.length > 0 && <p className="text-xs text-[var(--muted)]">{l("pCountHint")}</p>}
      </div>

      {data === null && loading && <SkeletonCard rows={4} />}
      {data && data.products.length === 0 && <EmptyState title={l("pEmpty")} />}
      {data && (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              articles={data.articles}
              canEdit={canEdit}
              lang={lang}
              l={l}
              onEdit={() => open(toDraft(product))}
              onCounted={counted}
            />
          ))}
        </div>
      )}

      {editing && data && (
        <ProductForm
          initial={editing}
          articles={data.articles}
          lang={lang}
          l={l}
          reload={load}
          onClose={close}
          onSaved={() => {
            setSaved(true);
            close();
          }}
        />
      )}
    </div>
  );
}

function ProductCard({
  product,
  articles,
  canEdit,
  lang,
  l,
  onEdit,
  onCounted,
}: {
  product: ShopProduct;
  articles: ArticleInfo[];
  canEdit: boolean;
  lang: StoreLang;
  l: L;
  onEdit: () => void;
  onCounted: (row: StockLevel) => void;
}) {
  const unlinked = unlinkedCodes(product, articles);
  const title = product.texts[lang]?.title || product.texts.fr.title;
  const photo = product.colours[0]?.photos[0];
  // No colour and no stock: a save stopped halfway, and the form can finish it.
  const editable = product.colours.length > 0 || product.stock.length === 0;
  const row = (sku: string, label: string) => (
    <CountRow
      key={sku}
      sku={sku}
      label={label}
      level={product.stock.find((s) => s.sku === sku)}
      lang={lang}
      l={l}
      onCounted={onCounted}
    />
  );

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex items-start gap-3">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-[var(--border)] object-cover" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="break-words text-base font-bold text-[var(--foreground)]"><bdi>{title}</bdi></h3>
          {product.brand && <p className="text-xs text-[var(--muted)]"><bdi>{product.brand}</bdi></p>}
          <div className="flex flex-wrap gap-1.5">
            {!product.published && <Badge tone="warning">{l("pHidden")}</Badge>}
            {product.no_member_discount && <Badge tone="info">{l("pNoDiscount")}</Badge>}
            {product.featured && <Badge>{l("pFeatured")}</Badge>}
            {product.is_new && <Badge>{l("pIsNew")}</Badge>}
          </div>
        </div>
        {canEdit && editable && (
          <Button variant="secondary" onClick={onEdit}>{l("pEdit")}</Button>
        )}
      </div>

      {product.colours.map((colour) => (
        <div key={colour.code} className="space-y-2 border-t border-[var(--border)] pt-2">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="min-w-0 break-words">
              {colour.name && (
                <bdi className="me-2 font-semibold">{(lang !== "fr" && colour.name[lang]) || colour.name.fr}</bdi>
              )}
              <bdi dir="ltr" className="font-mono text-xs text-[var(--muted)]">{colour.code}</bdi>
            </span>
            <bdi dir="ltr" className="tabular-nums">{formatDA(colour.price)}</bdi>
          </p>
          {unlinked.includes(colour.code) && <Alert tone="warning">{l(canEdit ? "pUnlinked" : "pUnlinkedStaff")}</Alert>}
          {colour.sizes.map(({ size }) => row(`${colour.code}/${size}`, size))}
        </div>
      ))}

      {product.colours.length === 0 && (
        <div className="space-y-2 border-t border-[var(--border)] pt-2">
          <Alert tone="warning">{l(product.stock.length ? "pShopOnly" : "pNoSize")}</Alert>
          {product.stock.map(({ sku }) => row(sku, sku))}
        </div>
      )}
    </Card>
  );
}

/** One size: what the shop counts, and a field to type what is on the shelf. */
function CountRow({
  sku,
  label,
  level,
  lang,
  l,
  onCounted,
}: {
  sku: string;
  label: string;
  level?: StockLevel;
  lang: StoreLang;
  l: L;
  onCounted: (row: StockLevel) => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const count = parseDinars(typed);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (count === null || busy) return;
    setBusy(true);
    setResult(null);
    const answer = await post("/api/admin/store/stock", { sku, count });
    setBusy(false);
    if ("error" in answer) {
      setResult({ ok: false, text: productError(lang, answer.error) });
      return;
    }
    (answer.data.stock as StockLevel[]).forEach(onCounted);
    setTyped("");
    setResult({ ok: true, text: l("pCounted") });
  };

  return (
    <div>
      <form onSubmit={save} className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-all font-semibold text-[var(--foreground)]"><bdi>{label}</bdi></p>
          <p className="text-xs text-[var(--muted)]">
            {level
              ? [l("pShelf", { n: level.stocked }), level.reserved > 0 && l("pPromised", { n: level.reserved })]
                  .filter(Boolean)
                  .join(" - ")
              : l("pNoRecord")}
          </p>
        </div>
        <input
          aria-label={l("pCountField", { sku })}
          dir="ltr"
          inputMode="numeric"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="min-h-[44px] w-16 shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
        />
        <Button type="submit" variant="secondary" className="shrink-0" loading={busy} disabled={count === null}>
          {l("pSaveCount")}
        </Button>
      </form>
      {result && (
        <p role="status" className={`text-xs ${result.ok ? "text-[var(--success-text)]" : "text-[var(--danger-text)]"}`}>
          {result.text}
        </p>
      )}
    </div>
  );
}
