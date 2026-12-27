import { createHash, timingSafeEqual } from "crypto";

/**
 * Which app a request comes from, or null when its key is not valid.
 * MCP_KEY_HASHES holds one "name:sha256" pair per app, separated by commas, never the keys themselves.
 */
export function mcpClientFor(authorization: string | null): string | null {
  const key = /^Bearer (\S{32,200})$/i.exec(authorization ?? "")?.[1];
  if (!key) return null;

  const given = createHash("sha256").update(key).digest();
  let client: string | null = null;
  for (const entry of (process.env.MCP_KEY_HASHES ?? "").split(",")) {
    const match = /^\s*([a-z0-9-]{1,40}):([a-f0-9]{64})\s*$/i.exec(entry);
    if (match && timingSafeEqual(given, Buffer.from(match[2], "hex"))) client = match[1];
  }
  return client;
}
