import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  feedCommentResponseSchema,
  feedCommentsResponseSchema,
  feedLikeResponseSchema,
  feedPageSchema,
  feedPostResponseSchema,
  type FeedComment,
  type FeedCommentsPage,
  type FeedPost,
} from "../contract/feed-contract";
import { failureOf, request } from "./host";

/**
 * The AQA feed in memory, shared by the feed, a post's page and the full-screen player, so a like
 * shows everywhere at once. Loaded when a screen is shown (2-minute gate), on pull-to-refresh and
 * when a push arrives. No polling.
 */
export type Failure = "offline" | "limit" | "gone" | "media" | "error";
/** "mine": the coach's own posts. */
export type FeedList = "all" | "mine";

interface ListState {
  ids: string[] | null;
  cursor: string | null;
  loading: boolean;
  failure: Failure | null;
  /** When the server last answered; 0 while the posts shown are the copy saved on the phone. */
  at: number;
}
interface State {
  posts: Record<string, FeedPost>;
  lists: Record<FeedList, ListState>;
}

const REFRESH_MIN_MS = 120_000;
const SAVED_KEY = "aqa_feed_v1";
const emptyList: ListState = { ids: null, cursor: null, loading: false, failure: null, at: 0 };
const emptyState: State = { posts: {}, lists: { all: emptyList, mine: emptyList } };

let state = emptyState;
// Changes when the user signs out: an answer that arrives later is thrown away.
let session = 0;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}
const setList = (name: FeedList, patch: Partial<ListState>) =>
  set({ lists: { ...state.lists, [name]: { ...state.lists[name], ...patch } } });
const keep = (posts: FeedPost[]) => ({ ...state.posts, ...Object.fromEntries(posts.map((p) => [p.id, p])) });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useFeed(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export function resetFeed(): void {
  session += 1;
  likeTurn.clear();
  set(emptyState);
  void AsyncStorage.removeItem(SAVED_KEY).catch(() => {});
}

/** The last first page, so the feed opens at once and without network. */
async function readSaved(): Promise<void> {
  const at = session;
  try {
    const saved = feedPageSchema.parse(JSON.parse((await AsyncStorage.getItem(SAVED_KEY)) ?? "null"));
    if (at !== session || state.lists.all.ids) return;
    set({ posts: { ...Object.fromEntries(saved.posts.map((p) => [p.id, p])), ...state.posts } });
    setList("all", { ids: saved.posts.map((p) => p.id) });
  } catch {
    // Nothing saved, or saved by another version.
  }
}

async function loadPage(name: FeedList, cursor: string | null): Promise<void> {
  const at = session;
  setList(name, { loading: true, failure: null });
  try {
    const query = [name === "mine" ? "mine=1" : "", cursor ? `cursor=${encodeURIComponent(cursor)}` : ""].filter(Boolean).join("&");
    const page = feedPageSchema.parse(await request(`/feed${query ? `?${query}` : ""}`));
    if (at !== session) return;
    const before = cursor ? (state.lists[name].ids ?? []) : [];
    const ids = [...before, ...page.posts.map((p) => p.id).filter((id) => !before.includes(id))];
    set({ posts: keep(page.posts) });
    setList(name, { ids, cursor: page.nextCursor, loading: false, at: Date.now() });
    if (name === "all" && !cursor) await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(page)).catch(() => {});
  } catch (err) {
    if (at === session) setList(name, { loading: false, failure: failureOf(err) });
  }
}

/** First page. Without `force`, at most once every 2 minutes. Answers what went wrong, if anything. */
export async function loadFeed(name: FeedList, force = false): Promise<Failure | null> {
  const list = state.lists[name];
  if (list.loading || (!force && list.ids && Date.now() - list.at < REFRESH_MIN_MS)) return null;
  if (name === "all" && !list.ids) void readSaved();
  await loadPage(name, null);
  return state.lists[name].failure;
}

/** A new post was announced: fetched now only if the feed is already on this phone. */
export function feedChanged(): void {
  if (state.lists.all.ids) void loadFeed("all", true);
}

export async function loadMore(name: FeedList): Promise<void> {
  const list = state.lists[name];
  if (list.loading || list.failure || !list.cursor) return;
  await loadPage(name, list.cursor);
}

/** The next page after a failed one, asked for by the reader. */
export async function retryMore(name: FeedList): Promise<void> {
  const { cursor, loading } = state.lists[name];
  if (!loading) await loadPage(name, cursor);
}

/** Opened from a notification: the post may not be in the feed yet. */
export async function loadPost(id: string): Promise<void> {
  const at = session;
  const { post } = feedPostResponseSchema.parse(await request(`/feed/${encodeURIComponent(id)}`));
  if (at === session) set({ posts: keep([post]) });
}

/** A post just published goes first, after the pinned ones. */
export function addPost(post: FeedPost): void {
  const place = (ids: string[] | null, posts: Record<string, FeedPost>) => {
    if (!ids) return ids;
    const others = ids.filter((id) => id !== post.id);
    const at = others.findIndex((id) => !posts[id]?.pinned);
    return at < 0 ? [...others, post.id] : [...others.slice(0, at), post.id, ...others.slice(at)];
  };
  const posts = keep([post]);
  const { all, mine } = state.lists;
  set({
    posts,
    lists: { all: { ...all, ids: place(all.ids, posts) }, mine: { ...mine, ids: place(mine.ids, posts) } },
  });
}

export async function removePost(id: string): Promise<void> {
  await request(`/feed/${encodeURIComponent(id)}/remove`, { method: "POST", body: {} });
  const without = (list: ListState) => ({ ...list, ids: list.ids?.filter((x) => x !== id) ?? null });
  const { [id]: _gone, ...posts } = state.posts;
  set({ posts, lists: { all: without(state.lists.all), mine: without(state.lists.mine) } });
}

const patchPost = (id: string, change: (post: FeedPost) => FeedPost) => {
  const post = state.posts[id];
  if (post) set({ posts: { ...state.posts, [id]: change(post) } });
};

const likeTurn = new Map<string, number>();

/** Shows at once; the server's count replaces it, or the old state comes back if it refused. */
export async function toggleLike(id: string): Promise<void> {
  const before = state.posts[id];
  if (!before) return;
  const at = session;
  const turn = (likeTurn.get(id) ?? 0) + 1;
  likeTurn.set(id, turn);
  const liked = !before.liked;
  patchPost(id, (p) => ({ ...p, liked, likes: Math.max(0, p.likes + (liked ? 1 : -1)) }));
  const isLast = () => at === session && likeTurn.get(id) === turn;
  try {
    const answer = feedLikeResponseSchema.parse(
      await request(`/feed/${encodeURIComponent(id)}/like`, { method: "POST", body: { liked } })
    );
    if (isLast()) patchPost(id, (p) => ({ ...p, ...answer }));
  } catch (err) {
    if (isLast()) patchPost(id, (p) => ({ ...p, liked: before.liked, likes: before.likes }));
    throw err;
  }
}

// Comments: kept by the post's page, only the count lives here.

export async function getComments(postId: string, cursor: string | null): Promise<FeedCommentsPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return feedCommentsResponseSchema.parse(await request(`/feed/${encodeURIComponent(postId)}/comments${query}`));
}

export async function sendComment(postId: string, id: string, body: string): Promise<FeedComment> {
  const { comment } = feedCommentResponseSchema.parse(
    await request(`/feed/${encodeURIComponent(postId)}/comments`, { method: "POST", body: { id, body } })
  );
  patchPost(postId, (p) => ({ ...p, comments: p.comments + 1 }));
  return comment;
}

export async function removeComment(postId: string, id: string): Promise<void> {
  await request(`/feed/comments/${encodeURIComponent(id)}/remove`, { method: "POST", body: {} });
  patchPost(postId, (p) => ({ ...p, comments: Math.max(0, p.comments - 1) }));
}

export async function reportComment(id: string): Promise<void> {
  await request(`/feed/comments/${encodeURIComponent(id)}/report`, { method: "POST", body: {} });
}
