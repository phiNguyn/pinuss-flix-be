import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import fastifyJwt from '@fastify/jwt';
import crypto from 'node:crypto';
import { loadEnv } from '../config/env.js';

const env = loadEnv();

export interface JwtPayload {
  userId: string;
  email: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export async function registerJwt(app: FastifyInstance): Promise<void> {
  await app.register(fastifyJwt, {
    secret: env.JWT_SECRET,
    sign: {
      expiresIn: env.JWT_EXPIRES_IN,
    },
  });
}

/**
 * Generate an access token (JWT, short lived) and a refresh token.
 *
 * The refresh token is signed without an expiry on purpose: its lifetime is
 * managed in the database (`refresh_tokens.expiresAt`), so it can be extended
 * without the token itself expiring.
 *
 * A random `jti` claim is added because `iat` only has second precision -
 * without it two tokens created in the same second would be identical.
 */
export function generateTokens(app: FastifyInstance, payload: JwtPayload): TokenPair {
  const accessToken = app.jwt.sign(payload);
  const refreshToken = app.jwt.sign(
    { ...payload, jti: crypto.randomUUID() },
    { key: env.JWT_REFRESH_SECRET },
  );

  return { accessToken, refreshToken };
}

export function generateAccessToken(app: FastifyInstance, payload: JwtPayload): string {
  return app.jwt.sign(payload);
}

/**
 * Verify a refresh token. Only the signature is checked - the expiry is
 * handled by the database record.
 */
export function verifyRefreshToken(app: FastifyInstance, token: string): JwtPayload {
  return app.jwt.verify(token, { key: env.JWT_REFRESH_SECRET });
}

export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    await request.jwtVerify();
  } catch (err) {
    reply.status(401).send({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
}
