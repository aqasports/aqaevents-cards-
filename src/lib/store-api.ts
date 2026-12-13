/**
 * Calls from this ERP to the AQA Store server. Off unless STORE_API_URL and STORE_API_KEY are set.
 * Server code only: the key must never reach the browser or a log.
 * No emojis, Western Arabic numerals only.
 */

import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";

export const STORE_TIMEOUT_MS = 8000;
/** A photo on a slow line, or a product with many sizes: give it longer. */
export const STORE_SLOW_TIMEOUT_MS = 25_000;

/** The store did not answer: off, too slow, or broken. */
export class StoreUnavailable extends Error {}

/** The store answered and said no. `code` is its own word, for example "unknown_sku". */
export class StoreRefused extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    /** The fields it names, as for a setting it cannot take. */
    readonly keys?: string[]
  ) {
    super(code);
  }
}

export function storeConfigured(): boolean {
  return Boolean(process.env.STORE_API_URL && process.env.STORE_API_KEY);
}

export function storeNotConnected(): NextResponse {
  return NextResponse.json({ error: "store not connected" }, { status: 503 });
}

/** What an ERP route answers when the store refused or did not answer. */
export function storeFailure(err: unknown, label: string): NextResponse {
  // A refused key is not the signed-in person's fault: 401 here would read as signed out.
  if (err instanceof StoreRefused && err.status !== 401 && err.status !== 403) {
    return NextResponse.json({ error: err.code, keys: err.keys }, { status: err.status });
  }
  logger.error(`${label} error:`, err);
  return NextResponse.json({ error: "store unavailable" }, { status: 502 });
}

/** A store id. The key opens the whole store admin, so an id must never change the path it is put in. */
export const STORE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** `init.signal` lets several calls share one time limit. */
export async function storeFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!storeConfigured()) throw new StoreUnavailable("store not connected");

  let res: Response;
  try {
    res = await fetch(`${process.env.STORE_API_URL!.replace(/\/+$/, "")}${path}`, {
      ...init,
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(STORE_TIMEOUT_MS),
      headers: {
        Authorization: `Basic ${Buffer.from(`${process.env.STORE_API_KEY}:`).toString("base64")}`,
        // A file upload: fetch writes its own type, with the boundary.
        ...(!(init.body instanceof FormData) && { "Content-Type": "application/json" }),
        ...init.headers,
      },
    });
    if (res.ok) return (await res.json()) as T;
  } catch (cause) {
    throw new StoreUnavailable("store unavailable", { cause });
  }

  if (res.status >= 500) throw new StoreUnavailable(`store answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { message?: string; keys?: string[] } | null;
  throw new StoreRefused(body?.message || String(res.status), res.status, body?.keys);
}
