import { RefreshToken, IRefreshToken } from "../models/index.js";
import { hashToken } from "../utils/token.utils.js";
import { loadEnv } from "../config/env.js";

const env = loadEnv();

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

export class RefreshTokenService {
  /**
   * Persist a refresh token (hashed) for a user.
   * One session = one document.
   */
  async persist(
    token: string,
    userId: string,
    meta?: SessionMeta,
  ): Promise<IssuedToken> {
    const now = Date.now();
    const expiresAt = new Date(now + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);

    await RefreshToken.create({
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      // Keep the document a little longer than the token so an expired token
      // can still be renewed instead of forcing the user to log in again.
      deleteAt: new Date(expiresAt.getTime() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
      lastUsedAt: new Date(now),
      userAgent: meta?.userAgent,
      ip: meta?.ip,
    });

    return { token, expiresAt };
  }

  /**
   * Find the session record for a refresh token.
   *
   * An expired token is still accepted: it gets renewed instead of forcing
   * the user to log in again. Only revoked or unknown tokens are rejected.
   */
  async findValid(token: string): Promise<IRefreshToken | null> {
    const record = await RefreshToken.findOne({
      tokenHash: hashToken(token),
    });

    if (!record) return null;
    if (record.revokedAt) return null;

    return record;
  }

  /**
   * Rotate the refresh token: replace the hash of the old token with the hash
   * of the new one and extend the expiry. The document itself is reused.
   */
  async rotate(
    record: IRefreshToken,
    newToken: string,
    meta?: SessionMeta,
  ): Promise<IssuedToken> {
    const now = Date.now();
    const expiresAt = new Date(now + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);

    record.tokenHash = hashToken(newToken);
    record.expiresAt = expiresAt;
    record.deleteAt = new Date(
      expiresAt.getTime() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS,
    );
    record.lastUsedAt = new Date(now);
    if (meta?.userAgent) record.userAgent = meta.userAgent;
    if (meta?.ip) record.ip = meta.ip;

    await record.save();

    return { token: newToken, expiresAt };
  }

  /**
   * Revoke a single session (logout).
   */
  async revoke(token: string, reason = "logout"): Promise<void> {
    await RefreshToken.updateOne(
      { tokenHash: hashToken(token) },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }

  /**
   * Revoke every session of a user (logout from all devices).
   */
  async revokeAll(userId: string, reason = "logout-all"): Promise<void> {
    await RefreshToken.updateMany(
      { userId, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }

  /**
   * List active sessions of a user.
   */
  async listActive(userId: string): Promise<IRefreshToken[]> {
    return RefreshToken.find({
      userId,
      revokedAt: { $exists: false },
    }).sort({ lastUsedAt: -1 });
  }
}

export const refreshTokenService = new RefreshTokenService();
