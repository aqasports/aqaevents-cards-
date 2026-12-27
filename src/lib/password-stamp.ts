import { createHash } from "crypto";

/** Fingerprint of a stored password hash: a session signed in before a reset no longer matches. */
export const passwordStamp = (passwordHash: string) =>
  createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
