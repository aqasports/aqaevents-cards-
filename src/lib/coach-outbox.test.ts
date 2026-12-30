/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../../coach-mobile/node_modules/@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
    removeItem: async (k: string) => void store.delete(k),
  },
}));

vi.mock("../../coach-mobile/node_modules/expo-constants", () => ({ default: { expoConfig: null } }));
vi.mock("../../coach-mobile/node_modules/expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));

import { CoachApiClient } from "../../coach-mobile/src/api/client";
import { CoachOfflineOutbox, type OutboxMutation } from "../../coach-mobile/src/sync/outbox";
import { feedPublishRequestSchema } from "./feed-contract";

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

describe("coach saves", () => {
  const records = [{ memberId: "m1", status: "present" }];
  const sent: Array<Record<string, any>> = [];
  let answer: () => Promise<Response>;
  const reply = (status: number) => async () => new Response("{}", { status });

  beforeEach(() => {
    sent.length = 0;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return answer();
    });
  });

  it("repeats the same id when an unchanged save is tried again, and a new one otherwise", async () => {
    const client = new CoachApiClient("http://localhost");
    answer = reply(500);
    await expect(client.submitAttendance("s1", { records })).rejects.toThrow();
    answer = reply(200);
    await client.submitAttendance("s1", { records });
    await client.submitAttendance("s1", { records });
    const ids = sent.map((b) => b.clientMutationId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("sends an older waiting save of the session before the new one", async () => {
    const client = new CoachApiClient("http://localhost");
    answer = async () => {
      throw new Error("offline");
    };
    expect((await client.submitAttendance("s1", { records })).mode).toBe("offline");
    const second = { records: [{ memberId: "m1", status: "absent" }] };
    expect((await client.submitAttendance("s1", second)).mode).toBe("offline");
    expect((await client.outbox.getOutbox()).map((m: any) => m.payload.records[0].status)).toEqual(["present", "absent"]);

    sent.length = 0;
    answer = reply(200);
    const third = { records: [{ memberId: "m1", status: "present" }], closeSession: true };
    expect((await client.submitAttendance("s1", third)).mode).toBe("online");
    expect(sent.map((b) => b.records[0].status)).toEqual(["present", "absent", "present"]);
    expect(await client.outbox.getOutbox()).toEqual([]);
  });
});

describe("coach post", () => {
  it("keeps the same id when Publish is pressed again after a lost answer", async () => {
    const client = new CoachApiClient() as any;
    const sent: any[] = [];
    client.request = async (_path: string, options: { body: any }) => {
      sent.push(options.body);
      if (sent.length === 1) throw new Error("connection lost");
      return {
        post: {
          id: options.body.id, author: { kind: "coach", name: "A", photoUrl: null }, title: null, text: "B", titleAr: null, textAr: null,
          media: [], pinned: false, publishedAt: "2026-01-01T00:00:00.000Z", likes: 0, comments: 0, liked: false, mine: true,
        },
      };
    };
    const post = { text: "B", media: [] };
    await expect(client.publishPost(post)).rejects.toThrow("connection lost");
    await client.publishPost(post);
    await client.publishPost(post);
    expect(sent.every((body) => feedPublishRequestSchema.safeParse(body).success)).toBe(true);
    expect(sent[1].id).toBe(sent[0].id);
    // The second one went through: the same text again is a new post.
    expect(sent[2].id).not.toBe(sent[1].id);
  });
});
