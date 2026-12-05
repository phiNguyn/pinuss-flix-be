import mongoose, { Schema, Document } from "mongoose";

export interface IRefreshToken extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  /**
   * SHA-256 hash of the current refresh token.
   *
   * There is exactly one refresh token per session. When it is rotated the
   * hash of the new token replaces the old one.
   */
  tokenHash: string;
  /** Expiry of the refresh token - extended on every rotation */
  expiresAt: Date;
  /** TTL field - MongoDB removes the document automatically afterwards */
  deleteAt: Date;
  revokedAt?: Date;
  revokedReason?: string;
  lastUsedAt?: Date;
  userAgent?: string;
  ip?: string;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    deleteAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
    },
    revokedReason: {
      type: String,
    },
    lastUsedAt: {
      type: Date,
    },
    userAgent: {
      type: String,
    },
    ip: {
      type: String,
    },
  },
  {
    timestamps: true,
  },
);

// TTL index -> MongoDB deletes expired documents automatically
refreshTokenSchema.index({ deleteAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model<IRefreshToken>(
  "RefreshToken",
  refreshTokenSchema,
);
