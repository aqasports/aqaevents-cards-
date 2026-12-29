import { NextResponse } from "next/server";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { swimAction, swimBatchSchema, type SwimActionName, type SwimBatch } from "@/lib/mcp/swim-actions";
import { ToolInputError } from "@/lib/mcp/tables";
import { prisma } from "@/lib/prisma";
import { runSwimAction } from "./swim-runners";

/** No new change starts after this, so the server answers before its host cuts it off. The page then asks to go on. */
const TIME_LIMIT_MS = 6_000;
const CHANGED = "This record changed since the proposal was made.";

type Item = SwimBatch["items"][number];

async function runItem(name: SwimActionName, item: Item): Promise<NonNullable<Item["result"]>> {
  const { input, describe } = swimAction(name);
  try {
    const plan = await describe(input.parse(item.input));
    if (JSON.stringify(plan.before) !== JSON.stringify(item.before)) return { status: "refused", error: CHANGED };

    const reply = await runSwimAction(name, plan.args);
    if (reply?.ok) return { status: "done" };
    const error = (await reply?.json().catch(() => null))?.error ?? "No reason given";
    // The route checks before it writes, so a 4xx changed nothing. After a 5xx nobody knows.
    return { status: reply && reply.status < 500 ? "refused" : "unconfirmed", error };
  } catch (err) {
    if (err instanceof ToolInputError) return { status: "refused", error: err.message };
    logger.error(`[ai-queue] ${name} failed:`, err);
    return { status: "unconfirmed", error: "The ERP could not finish this change." };
  }
}

/** Carries out an approved list of swimming changes one by one, saving each result as it comes. */
export async function approveSwimBatch(
  queueItem: { id: string; actionType: string; status: string; proposedPayload: string },
  name: SwimActionName,
  adminId: string
) {
  const { id } = queueItem;
  if (queueItem.status !== "pending") {
    return NextResponse.json({ error: `Item is already ${queueItem.status}` }, { status: 400 });
  }
  let batch: SwimBatch;
  try {
    batch = swimBatchSchema.parse(JSON.parse(queueItem.proposedPayload));
  } catch {
    return NextResponse.json({ error: "This proposal is not readable. Reject it and ask for a new one." }, { status: 400 });
  }

  // executedAt stays empty until the end: if the server stops halfway, the page says it was not confirmed.
  const claimed = await prisma.aiActionQueue.updateMany({
    where: { id, status: "pending" },
    data: { status: "approved", reviewedBy: adminId, reviewedAt: new Date(), executedAt: null },
  });
  if (claimed.count === 0) return NextResponse.json({ error: "Item has already been processed" }, { status: 400 });

  const startedAt = Date.now();
  for (const item of batch.items) {
    if (item.result) continue;
    if (Date.now() - startedAt > TIME_LIMIT_MS) break;
    item.result = await runItem(name, item);
    await prisma.aiActionQueue.update({ where: { id }, data: { proposedPayload: JSON.stringify(batch) } });
  }

  const count = (status: string) => batch.items.filter((i) => i.result?.status === status).length;
  const done = count("done");
  const unconfirmed = count("unconfirmed");
  const remaining = batch.items.filter((i) => !i.result).length;
  const errors = batch.items.flatMap((i) => (i.result?.error ? [`${i.summary} ${i.result.error}`] : []));
  const reopen = { status: "pending", reviewedBy: null, reviewedAt: null };

  if (!remaining && !done && !unconfirmed) {
    // Nothing was written: it goes back to waiting, as it was.
    for (const item of batch.items) delete item.result;
    await prisma.aiActionQueue.update({ where: { id }, data: { ...reopen, proposedPayload: JSON.stringify(batch) } });
    return NextResponse.json({ error: `Nothing was changed. ${errors.join(" ")}` }, { status: 409 });
  }

  const updated = await prisma.aiActionQueue.update({
    where: { id },
    data: remaining ? reopen : { executedAt: unconfirmed ? null : new Date() },
  });
  if (!remaining) {
    await logAdminAction(
      adminId,
      "APPROVE_AI_ACTION",
      `Approved AI action ${queueItem.actionType} (Queue ID: ${id})`,
      `${done} done, ${count("refused")} refused, ${unconfirmed} not confirmed`
    );
  }
  return NextResponse.json({ success: true, total: batch.items.length, done, remaining, errors, queueItem: updated });
}
