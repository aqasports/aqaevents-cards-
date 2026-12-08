/**
 * Calls from this ERP to the AQA Store server. Off unless STORE_API_URL and STORE_API_KEY are set.
 * Server code only: the key must never reach the browser or a log.
 * No emojis, Western Arabic numerals only.
 */

export const STORE_TIMEOUT_MS = 8000;

/** The store did not answer: off, too slow, or broken. */
export class StoreUnavailable extends Error {}

/** The store answered and said no. `code` is its own word, for example "unknown_sku". */
export class StoreRefused extends Error {
  constructor(
    readonly code: string,
    readonly status: number
  ) {
    super(code);
  }
}

export function storeConfigured(): boolean {
  return Boolean(process.env.STORE_API_URL && process.env.STORE_API_KEY);
}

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
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
    if (res.ok) return (await res.json()) as T;
  } catch (cause) {
    throw new StoreUnavailable("store unavailable", { cause });
  }

  if (res.status >= 500) throw new StoreUnavailable(`store answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  throw new StoreRefused(body?.message || String(res.status), res.status);
}
