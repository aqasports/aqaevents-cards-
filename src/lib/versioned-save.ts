/**
 * Sends saves of one stored record one after the other, each with the version the screen holds,
 * so that a screen's own quick edits are never refused as out of date.
 */
export function createVersionedSaver(url: string) {
  let version: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  return {
    getVersion: () => version,
    setVersion(next: string | null) {
      version = next;
    },
    save(body: Record<string, unknown>): Promise<"saved" | "stale" | "failed"> {
      const result = queue.then(async () => {
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...body, baseVersion: version }),
          });
          if (res.status === 409) {
            // Nothing more is accepted from this screen until it reloads and calls setVersion.
            version = "out-of-date";
            return "stale" as const;
          }
          if (!res.ok) return "failed" as const;
          version = (await res.json()).version ?? null;
          return "saved" as const;
        } catch {
          return "failed" as const;
        }
      });
      queue = result;
      return result;
    },
  };
}
