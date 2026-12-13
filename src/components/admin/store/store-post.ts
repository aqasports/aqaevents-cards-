/** One POST of the online shop screens: the answer, or the word of what went wrong. */
export async function post(
  url: string,
  body: unknown
): Promise<{ data: Record<string, unknown> } | { error: string; keys?: string[] }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) return { data };
    // No readable answer: it may have been done all the same.
    return { error: String(data?.error ?? "store unavailable"), keys: data?.keys };
  } catch {
    return { error: "store unavailable" };
  }
}
