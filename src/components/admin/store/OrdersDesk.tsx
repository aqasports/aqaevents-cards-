"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, EmptyState, Input, ModalShell, PageHeader, Select, SkeletonCard } from "@/components/admin/ui";
import { formatDate, useTranslations } from "@/lib/i18n";
import { shareAmount } from "@/lib/sale-money";
import type { StoreAction, StoreOrderView } from "@/lib/store-orders";
import { formatDA, STORE_ORDER_STATES, type OrderState } from "@/lib/swim-equipment-utils";
import { COURIER_NAMES, useCouriers, type Couriers } from "./couriers";
import { dayInput, moneyAt, parseDinars, phoneLinks } from "./order-input";
import { storeError, storeLabel, type StoreKey, type StoreLang } from "./store-labels";
import { post } from "./store-post";

// Online orders, phone first. The store says which buttons an order has; the ERP sends nothing by itself.

type L = (key: StoreKey, values?: Record<string, string | number>) => string;
type Notice = { tone: "success" | "danger"; text: string };
type Dialog = { order: StoreOrderView; action: StoreAction } | "money" | null;

const LINK_BUTTON =
  "inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--primary)]";

const numbers = (orders: Array<{ number: number | null }>) => orders.map((o) => `#${o.number}`).join(", ");

export function OrdersDesk() {
  const { locale: lang, dir } = useTranslations();
  const l: L = (key, values) => storeLabel(lang, key, values);

  const [orders, setOrders] = useState<StoreOrderView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<OrderState>("placed");
  const [ticked, setTicked] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const couriers = useCouriers();
  // A second tap can arrive before the buttons are greyed out.
  const working = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/store/orders", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setOrders(data.orders);
        setProblem(null);
      } else {
        setProblem(String(data?.error ?? "store unavailable"));
      }
    } catch {
      setProblem("store unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** One request at a time, then the list is read again once. */
  const run = async (job: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setDialogError(null);
    try {
      await job();
      await load();
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const act = (order: StoreOrderView, action: StoreAction | "record", extra: Record<string, unknown> = {}) =>
    run(async () => {
      const result = await post(`/api/admin/store/orders/${order.order_id}`, { action, ...extra });
      const n = String(order.number);
      if ("error" in result) {
        const text = storeError(lang, result.error);
        if (action === "record") setNotice({ tone: "danger", text: `${l("orderNumber", { n })}: ${text}` });
        else setDialogError(text);
        return;
      }
      setDialog(null);
      if (result.data.recorded) {
        setNotice({ tone: "success", text: l(action === "record" ? "sentDone" : "done", { n }) });
      } else {
        setNotice({ tone: "danger", text: l(action === "record" ? "recordFailed" : "doneNotRecorded", { n }) });
        // Show the order where it is now, with its "Send again" button.
        if (result.data.state) setTab(result.data.state as OrderState);
      }
    });

  const sendMoney = (picked: StoreOrderView[], amount: number | null, day: string) =>
    run(async () => {
      const result = await post("/api/admin/store/orders/money", {
        at: moneyAt(day),
        amount,
        ids: picked.map((o) => o.order_id),
      });
      if ("error" in result) {
        setDialogError(storeError(lang, result.error));
        return;
      }
      setDialog(null);
      setTicked([]);
      const missed = result.data.notRecorded as Array<number | string>;
      setNotice(
        missed.length
          ? { tone: "danger", text: l("moneyNotRecorded", { orders: missed.map((n) => `#${n}`).join(", ") }) }
          : { tone: "success", text: l("moneyDone") }
      );
    });

  // Staff press it: nothing asks the couriers by itself. One order at a time, then the list is read once.
  const trackAll = (list: StoreOrderView[]) =>
    run(async () => {
      let failed = 0;
      for (const order of list) {
        const result = await post(`/api/admin/store/orders/${order.order_id}`, { action: "track" });
        if ("error" in result) failed += 1;
      }
      setNotice({ tone: failed ? "danger" : "success", text: l("trackAllDone", { n: list.length - failed, failed }) });
    });

  const open = (next: Dialog) => {
    setDialogError(null);
    setDialog(next);
  };

  // An order that can no longer take money drops out of the ticked ones.
  const picked = (orders ?? []).filter((o) => ticked.includes(o.order_id) && o.actions.includes("money"));
  const shown = (orders ?? []).filter((o) => o.state === tab);
  const tracked = shown.filter((o) => o.actions.includes("track"));

  if (problem === "store not connected") {
    return <EmptyState title={l("notConnected")} description={l("notConnectedHint")} />;
  }

  return (
    <div dir={dir} className={picked.length ? "pb-36" : ""}>
      <PageHeader
        title={l("title")}
        description={l("subtitle")}
        action={
          <Button variant="secondary" loading={loading} disabled={busy} onClick={() => void load()}>
            {l("refresh")}
          </Button>
        }
      />

      {problem && (
        <div className="mb-3">
          <Alert tone="warning">{problem === "store unavailable" ? l("shopDown") : storeError(lang, problem)}</Alert>
        </div>
      )}

      {orders === null && loading && <SkeletonCard rows={4} />}

      {orders && (
        <>
          <div className="mb-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {STORE_ORDER_STATES.map((state) => (
              <button
                key={state}
                type="button"
                aria-pressed={tab === state}
                onClick={() => setTab(state)}
                className={`min-h-[44px] rounded-lg border px-2 py-1.5 text-xs font-bold cursor-pointer ${
                  tab === state
                    ? "border-[var(--accent)]/40 bg-[var(--primary-light)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                }`}
              >
                {l(`tab_${state}`)} <span className="tabular-nums">({orders.filter((o) => o.state === state).length})</span>
              </button>
            ))}
          </div>

          {tracked.length > 1 && (
            <Button variant="secondary" className="mb-3 w-full" disabled={busy} onClick={() => void trackAll(tracked)}>
              {l("trackAll")}
            </Button>
          )}

          {shown.length === 0 ? (
            <EmptyState title={l("empty")} />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {shown.map((order) => (
                <OrderCard
                  key={order.order_id}
                  order={order}
                  lang={lang}
                  l={l}
                  busy={busy}
                  ticked={ticked.includes(order.order_id)}
                  onTick={(on) =>
                    setTicked((ids) => (on ? [...ids, order.order_id] : ids.filter((id) => id !== order.order_id)))
                  }
                  onAction={(action) => open({ order, action })}
                  onSendAgain={() => void act(order, "record")}
                />
              ))}
            </div>
          )}
        </>
      )}

      {picked.length > 0 && (
        <div className="fixed start-3 end-3 z-30 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] rounded-xl border border-[var(--accent)]/30 bg-[var(--surface)] p-3 shadow-2xl lg:bottom-4 lg:start-auto lg:end-8 lg:w-96">
          <p className="mb-2 text-sm font-semibold text-[var(--foreground)]">
            {l("ticked", { n: picked.length })} - {l("tickedItems", { amount: formatDA(picked.reduce((s, o) => s + (o.totals.items ?? 0), 0)) })}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setTicked([])}>
              {l("untick")}
            </Button>
            <Button className="flex-1" disabled={busy} onClick={() => open("money")}>
              {l("recordMoney")}
            </Button>
          </div>
        </div>
      )}

      {notice && (
        <div className="fixed start-3 end-3 top-16 z-[45] rounded-lg bg-[var(--surface)] shadow-2xl lg:top-4 lg:start-auto lg:end-8 lg:w-96">
          <Alert tone={notice.tone}>
            <div className="flex items-start justify-between gap-3">
              <span>{notice.text}</span>
              <button type="button" aria-label={l("close")} onClick={() => setNotice(null)} className="h-8 w-8 shrink-0 cursor-pointer font-bold">
                X
              </button>
            </div>
          </Alert>
        </div>
      )}

      {dialog === "money" && (
        <MoneyDialog
          // Other orders than the ones the amount was typed for: it is typed again.
          key={picked.map((o) => o.order_id).join()}
          orders={picked}
          lang={lang}
          l={l}
          busy={busy}
          error={dialogError}
          onClose={() => open(null)}
          onSend={(amount, day) => void sendMoney(picked, amount, day)}
        />
      )}
      {dialog && dialog !== "money" && (
        <ActionDialog
          {...dialog}
          l={l}
          busy={busy}
          error={dialogError}
          onClose={() => open(null)}
          couriers={couriers}
          onRun={(extra) => void act(dialog.order, dialog.action, extra)}
        />
      )}
    </div>
  );
}

function OrderCard({
  order,
  lang,
  l,
  busy,
  ticked,
  onTick,
  onAction,
  onSendAgain,
}: {
  order: StoreOrderView;
  lang: StoreLang;
  l: L;
  busy: boolean;
  ticked: boolean;
  onTick: (on: boolean) => void;
  onAction: (action: StoreAction) => void;
  onSendAgain: () => void;
}) {
  const { customer, delivery, totals, received, returned } = order;
  const links = phoneLinks(customer.phone);
  const when = (value: string) => formatDate(value, lang, true);
  const wilaya = delivery.wilaya && `${String(delivery.wilaya.number).padStart(2, "0")} ${delivery.wilaya.name}`;
  const method = delivery.method === "home" || delivery.method === "desk" ? l(`delivery_${delivery.method}`) : null;
  const history = [
    ["h_placed", order.placed_at],
    ["h_confirmed", order.history.confirmed_at],
    ["h_shipped", order.history.shipped_at],
    ["h_delivered", order.history.delivered_at],
    ["h_returned", returned?.at],
    ["h_canceled", order.history.canceled_at],
  ] as const;
  const money = (amount: number | null) => <bdi dir="ltr">{amount === null ? "-" : formatDA(amount)}</bdi>;

  return (
    <Card className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-[var(--foreground)]">{l("orderNumber", { n: String(order.number) })}</h3>
        <bdi dir="ltr" className="text-xs text-[var(--muted)]">{when(order.placed_at)}</bdi>
      </div>

      {(order.member || Boolean(order.warnings?.length)) && (
        <div className="flex flex-wrap gap-1.5">
          {order.member && <Badge tone="success">{l("member")}</Badge>}
          {order.warnings?.map((warning) => (
            <Badge key={warning} tone="warning">{l(`warn_${warning}`)}</Badge>
          ))}
        </div>
      )}

      <div className="space-y-1">
        <p className="font-semibold text-[var(--foreground)]"><bdi>{customer.first_name}</bdi></p>
        <p><bdi dir="ltr" className="font-mono">{customer.phone}</bdi></p>
        <p className="text-[var(--muted)]">
          {[wilaya, delivery.commune, method].filter(Boolean).map((part, i) => (
            <span key={i}>{i > 0 && " - "}<bdi>{part}</bdi></span>
          ))}
        </p>
        {delivery.address && <p className="text-[var(--muted)] break-words"><bdi>{delivery.address}</bdi></p>}
        {delivery.office && (
          <p className="text-[var(--muted)] break-words">{l("officeLine", { name: delivery.office.name })}</p>
        )}
      </div>

      <div className="flex gap-2">
        {links.tel && <a href={links.tel} className={LINK_BUTTON}>{l("call")}</a>}
        {links.whatsapp && (
          <a href={links.whatsapp} target="_blank" rel="noopener noreferrer" className={LINK_BUTTON}>{l("whatsapp")}</a>
        )}
      </div>
      {!links.whatsapp && <p className="text-xs text-[var(--warning-text)]">{l("notMobile")}</p>}

      {order.note && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
          <p className="text-xs font-semibold text-[var(--muted)]">{l("note")}</p>
          <p className="whitespace-pre-line break-words"><bdi>{order.note}</bdi></p>
        </div>
      )}

      <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {order.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-medium text-[var(--foreground)] break-words"><bdi>{item.title}</bdi></p>
              <p className="text-xs text-[var(--muted)] break-all">
                <bdi>{item.variant}</bdi> - <bdi dir="ltr">{item.sku}</bdi>
              </p>
              {order.unmatched.includes(item.sku || item.title || "unknown") && (
                <Badge tone="danger" size="sm">{l("noArticle")}</Badge>
              )}
            </div>
            <div dir="ltr" className="shrink-0 text-end tabular-nums">
              <p>{item.quantity} x {formatDA(item.unit_price)}</p>
              {item.list_unit_price !== null && item.list_unit_price > item.unit_price && (
                <p className="text-xs text-[var(--muted)] line-through">{formatDA(item.list_unit_price)}</p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <dl className="space-y-0.5 tabular-nums">
        <div className="flex justify-between"><dt className="text-[var(--muted)]">{l("itemsTotal")}</dt><dd>{money(totals.items)}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--muted)]">{l("deliveryPrice")}</dt><dd>{money(totals.delivery)}</dd></div>
        <div className="flex justify-between font-bold"><dt>{l("total")}</dt><dd>{money(totals.total)}</dd></div>
      </dl>

      {order.member_discount !== null && (
        <p className="text-[var(--success-text)]">{l("discountGiven", { percent: order.member_discount })}</p>
      )}
      {order.tracking_number && (
        <p className="break-all">{l("tracking")}: <bdi dir="ltr" className="font-mono">{order.tracking_number}</bdi></p>
      )}
      {order.courier && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>
            {l("courierStatus", {
              courier: COURIER_NAMES[order.courier.id] ?? order.courier.id,
              status: order.courier.status_text || "-",
            })}
          </p>
          <a className={LINK_BUTTON} href={`/api/admin/store/orders/${order.order_id}/label`} target="_blank" rel="noreferrer">
            {l("printLabel")}
          </a>
        </div>
      )}
      {order.state === "shipped" && order.courier?.status === "returning" && (
        <Alert tone="warning">{l("comingBack")}</Alert>
      )}
      {received ? (
        <p className="font-semibold text-[var(--success-text)]">
          {l("moneyReceived", { amount: formatDA(received.amount), date: formatDate(received.at, lang) })}
        </p>
      ) : (
        (order.state === "shipped" || order.state === "delivered") && (
          <p className="text-[var(--warning-text)]">{l("moneyMissing")}</p>
        )
      )}
      {returned && <p>{l("returnFeeLine", { amount: formatDA(returned.fee) })}</p>}

      <div className="text-xs text-[var(--muted)]">
        <p className="font-semibold">{l("history")}</p>
        {history.map(
          ([key, at]) =>
            at && (
              <p key={key} className="flex justify-between gap-2">
                <span>{l(key)}</span>
                <bdi dir="ltr">{when(at)}</bdi>
              </p>
            )
        )}
      </div>

      {order.state === "returned" && order.noRows && <Alert tone="warning">{l("feeNotCounted")}</Alert>}
      {order.sync && (
        <Alert tone="danger">
          <p className="mb-2 break-words">{l(`sync_${order.sync}`, { skus: order.unmatched.join(", ") })}</p>
          <Button variant="secondary" disabled={busy} onClick={onSendAgain}>{l("sendAgain")}</Button>
        </Alert>
      )}

      {order.actions.includes("money") && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] px-3 font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={ticked} onChange={(e) => onTick(e.target.checked)} />
          {l("tick")}
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        {order.actions.map(
          (action) =>
            action !== "money" && (
              <Button
                key={action}
                className="flex-1"
                variant={action === "cancel" ? "ghost" : action === "return" || action === "discount" ? "secondary" : "primary"}
                disabled={busy}
                onClick={() => onAction(action)}
              >
                {l(action === "return" && order.state === "returned" ? "act_returnFee" : `act_${action}`)}
              </Button>
            )
        )}
      </div>
    </Card>
  );
}

function ActionDialog({
  order,
  action,
  l,
  busy,
  error,
  onClose,
  onRun,
  couriers,
}: {
  order: StoreOrderView;
  action: StoreAction;
  l: L;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onRun: (extra: Record<string, unknown>) => void;
  couriers: Couriers | null;
}) {
  const [tracking, setTracking] = useState("");
  // null: not chosen yet, so the main courier when it has keys. "": by hand.
  const [chosen, setChosen] = useState<string | null>(null);
  const [commune, setCommune] = useState("");
  // Starts empty: no fee is guessed. A returned order shows the fee already recorded.
  const [fee, setFee] = useState(order.returned ? String(order.returned.fee) : "");
  const feeValue = parseDinars(fee);
  const key = action === "return" && order.state === "returned" ? "returnFee" : action;
  const ready = couriers?.couriers.filter((courier) => courier.ready) ?? [];
  const courier = chosen ?? ready.find((found) => found.id === couriers?.main)?.id ?? "";

  return (
    <ModalShell
      title={`${l(`act_${key}`)} - #${order.number}`}
      closeLabel={l("close")}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={onClose}>{l("close")}</Button>
            <Button
              variant={action === "cancel" ? "danger" : "primary"}
              className="flex-1"
              loading={busy}
              disabled={action === "return" && feeValue === null}
              onClick={() =>
                onRun(
                  action === "ship"
                    ? courier
                      ? { courier, commune }
                      : { tracking_number: tracking }
                    : action === "return"
                      ? { fee: feeValue }
                      : {}
                )
              }
            >
              {l(`act_${key}`)}
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-[var(--muted)]">{l(`ask_${key}`)}</p>
        {action === "discount" && !order.member && <Alert tone="warning">{l("notMember")}</Alert>}
        {action === "ship" && ready.length > 0 && (
          <Select label={l("courier")} value={courier} onChange={(e) => setChosen(e.target.value)}>
            {ready.map((found) => (
              <option key={found.id} value={found.id}>{COURIER_NAMES[found.id] ?? found.id}</option>
            ))}
            <option value="">{l("byHand")}</option>
          </Select>
        )}
        {action === "ship" && !courier && (
          <Input label={l("trackingOptional")} dir="ltr" maxLength={100} value={tracking} onChange={(e) => setTracking(e.target.value)} />
        )}
        {action === "ship" && courier && (commune || error === l("err_courier_commune")) && (
          <Input label={l("courierCommune")} maxLength={100} value={commune} onChange={(e) => setCommune(e.target.value)} />
        )}
        {action === "return" && (
          <Input label={l("returnFeeInput")} hint={l("returnFeeHint")} dir="ltr" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} />
        )}
      </div>
    </ModalShell>
  );
}

/** The courier's money for the ticked orders: typed, then checked, then sent. */
function MoneyDialog({
  orders,
  lang,
  l,
  busy,
  error,
  onClose,
  onSend,
}: {
  orders: StoreOrderView[];
  lang: StoreLang;
  l: L;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSend: (amount: number | null, day: string) => void;
}) {
  const [step, setStep] = useState<"type" | "record" | "remove">("type");
  const [typed, setTyped] = useState("");
  const [today] = useState(() => dayInput(new Date()));
  const [day, setDay] = useState(today);
  const amount = parseDinars(typed);
  // Money is not received in the future.
  const dayOk = day !== "" && day <= today;
  const n = orders.length;
  const withMoney = orders.filter((o) => o.received).length;
  const noArticle = orders.filter((o) => o.unmatched.length > 0);
  const totalsKnown = orders.every((o) => o.totals.items !== null);
  // The same sharing the server does, so staff see each order's part before saying yes.
  const shares = shareAmount(amount ?? 0, orders.map((o) => o.totals.items ?? 0));

  return (
    <ModalShell
      title={l("recordMoney")}
      closeLabel={l("close")}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={step === "type" ? onClose : () => setStep("type")}>
              {l(step === "type" ? "close" : "back")}
            </Button>
            {step === "type" ? (
              <Button className="flex-1" disabled={amount === null || !dayOk || !totalsKnown || n === 0} onClick={() => setStep("record")}>
                {l("continue")}
              </Button>
            ) : (
              <Button
                variant={step === "remove" ? "danger" : "primary"}
                className="flex-1"
                loading={busy}
                disabled={n === 0}
                // Taking money off stores no date, but the request wants one.
                onClick={() => onSend(step === "remove" ? null : amount, dayOk ? day : today)}
              >
                {l(step === "remove" ? "confirmRemove" : "confirmRecord")}
              </Button>
            )}
          </div>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {step === "type" && (
          <>
            <p className="text-[var(--muted)]">{l("ticked", { n })} - <bdi dir="ltr">{numbers(orders)}</bdi></p>
            <Input label={l("amountInput")} dir="ltr" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <Input label={l("dateInput")} type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
            {!totalsKnown && <Alert tone="danger">{l("err_no_total")}</Alert>}
            {withMoney > 0 && (
              <Button variant="ghost" onClick={() => setStep("remove")}>{l("removeMoney")}</Button>
            )}
          </>
        )}
        {step === "record" && amount !== null && (
          <>
            <p className="text-base font-bold text-[var(--foreground)]">
              {l("checkMoney", { amount: formatDA(amount), date: formatDate(moneyAt(day), lang), n })}
            </p>
            <ul className="space-y-0.5 tabular-nums">
              {orders.map((o, i) => (
                <li key={o.order_id} className="flex justify-between gap-3">
                  <bdi dir="ltr">#{o.number}</bdi>
                  <bdi dir="ltr">{formatDA(shares[i])}</bdi>
                </li>
              ))}
            </ul>
            {withMoney > 0 && <Alert tone="warning">{l("willReplace", { n: withMoney })}</Alert>}
            {noArticle.length > 0 && <Alert tone="warning">{l("moneyNoSales", { orders: numbers(noArticle) })}</Alert>}
          </>
        )}
        {step === "remove" && (
          <p className="text-base font-bold text-[var(--foreground)]">{l("checkRemove", { n })}</p>
        )}
      </div>
    </ModalShell>
  );
}
