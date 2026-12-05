import crypto from "node:crypto";

/**
 * Hash a refresh token with SHA-256.
 * Only the hash is stored in the database, never the raw token.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
