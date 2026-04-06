import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import type { DbClient } from '@analytics/db';
import { users, sessions } from '@analytics/db';
import { eq, and, gt } from 'drizzle-orm';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface JwtPayload {
  userId: string;
  organizationId: string;
  role: string;
  sessionId: string;
}

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_DAYS = 30;

function getJwtSecret(): string {
  const secret = process.env['JWT_SECRET'];
  if (!secret) throw new Error('JWT_SECRET environment variable is required');
  return secret;
}

/**
 * Hashes a password using argon2id (OWASP recommended).
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

/**
 * Verifies a password using a constant-time comparison.
 * NEVER returns different errors for wrong password vs missing user —
 * both should take the same time (anti-timing-attack).
 */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}

/**
 * Creates a signed JWT access token.
 */
export function createAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: ACCESS_TOKEN_TTL });
}

/**
 * Verifies and decodes a JWT access token.
 */
export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, getJwtSecret()) as JwtPayload;
}

/**
 * Generates a cryptographically secure refresh token and returns its hash.
 */
export async function generateRefreshToken(): Promise<{
  raw: string;
  hash: string;
}> {
  const raw = crypto.randomBytes(64).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}

export class AuthService {
  constructor(private readonly db: DbClient) {}

  /**
   * Authenticates a user and returns a token pair.
   * TIMING SAFE: performs argon2 verification even for missing users (dummy hash).
   */
  async login(
    email: string,
    password: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TokenPair> {
    const user = await this.db.query.users.findFirst({
      where: eq(users.email, email),
    });

    // Always run argon2 — constant-time guarantee prevents user enumeration.
    // Even for non-existent users, a hash is provided so timing is consistent.
    let valid = false;
    if (user?.passwordHash) {
      try {
        valid = await verifyPassword(user.passwordHash, password);
      } catch {
        // Malformed hash (shouldn't happen) — treat as invalid
        valid = false;
      }
    } else {
      // Perform a dummy argon2 operation to keep timing constant
      // (prevents oracle attacks that detect missing users by response time)
      try {
        await argon2.hash(password, { type: argon2.argon2id, timeCost: 3, memoryCost: 65536 });
      } catch {
        // ignore
      }
    }

    if (!user || !valid || user.deletedAt !== null) {
      throw new Error('INVALID_CREDENTIALS');
    }

    const { raw: refreshToken, hash: refreshTokenHash } = await generateRefreshToken();

    const [session] = await this.db
      .insert(sessions)
      .values({
        userId: user.id,
        refreshTokenHash,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 86_400_000),
        ipAddress,
        userAgent,
      })
      .returning({ id: sessions.id });

    if (!session) throw new Error('Failed to create session');

    const payload: JwtPayload = {
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      sessionId: session.id,
    };

    return {
      accessToken: createAccessToken(payload),
      refreshToken,
    };
  }

  /**
   * Exchanges a refresh token for a new access token.
   * Refresh tokens are one-time-use — revoked after use.
   */
  async refresh(refreshToken: string): Promise<{ accessToken: string }> {
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    const session = await this.db.query.sessions.findFirst({
      where: and(
        eq(sessions.refreshTokenHash, tokenHash),
        gt(sessions.expiresAt, new Date()),
      ),
    });

    if (!session || session.revokedAt !== null) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    const user = await this.db.query.users.findFirst({
      where: eq(users.id, session.userId),
    });

    if (!user) throw new Error('INVALID_REFRESH_TOKEN');

    // Revoke the used refresh token (one-time-use)
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, session.id));

    const payload: JwtPayload = {
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      sessionId: session.id,
    };

    return { accessToken: createAccessToken(payload) };
  }

  /**
   * Revokes a session by refresh token hash.
   */
  async logout(refreshToken: string): Promise<void> {
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.refreshTokenHash, tokenHash));
  }
}
