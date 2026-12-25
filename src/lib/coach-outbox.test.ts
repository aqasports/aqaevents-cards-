import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../../coach-mobile/node_modules/@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
    removeItem: async (k: string) => void store.delete(k),
  },
}));

import { CoachOfflineOutbox, type OutboxMutation } from "../../coach-mobile/src/sync/outbox";

const item = (id: string, ownerId?: string): OutboxMutation => ({
  id,
  ownerId,
  type: "ATTENDANCE_BATCH",
  method: "PUT",
  path: `/x/${id}`,
  payload: {},
  createdAt: "2026-01-01T00:00:00Z",
});

beforeEach(() => store.clear());

describe("coach offline queue on a shared phone", () => {
  it("sends only the signed-in coach's saves and keeps the others", async () => {
    const outbox = new CoachOfflineOutbox();
    await outbox.enqueue(item("a", "coach-a"));
    await outbox.enqueue(item("b", "coach-b"));
    const sent: string[] = [];
    await outbox.flush(async (m) => {
      sent.push(m.id);
      return { status: 200 };
    }, "coach-b");
    expect(sent).toEqual(["b"]);
    expect((await outbox.getOutbox()).map((m) => m.id)).toEqual(["a"]);
  });

  it("signing out keeps another coach's unsent saves", async () => {
    const outbox = new CoachOfflineOutbox();
    await outbox.enqueue(item("a", "coach-a"));
    await outbox.enqueue(item("b", "coach-b"));
    await outbox.clearAllOnLogout("coach-b");
    expect((await outbox.getOutbox()).map((m) => m.id)).toEqual(["a"]);
  });
});
