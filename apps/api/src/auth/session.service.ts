import { Injectable, Logger } from '@nestjs/common';
import { Response } from 'express';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { withUser } from '../prisma/context';
import { getEnv } from '../config/env';

export interface ActiveSession {
  id: string; // tokenHash
  userId: string;
  expiresAt: Date;
  lastSeenAt: Date;
  userAgent?: string | null;
  ip?: string | null;
}

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  public static readonly COOKIE_NAME = 'crm_session';
  public static readonly SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  private static readonly SLIDE_THRESHOLD_MS = 6 * 24 * 60 * 60 * 1000; // Slide if < 6 days remaining
  private static readonly TOUCH_THROTTLE_MS = 5 * 60 * 1000; // Update at most once per 5 min

  constructor(private readonly prisma: PrismaService) {}

  generateToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async createSession(
    userId: string,
    metadata?: { userAgent?: string; ip?: string },
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = this.generateToken();
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + SessionService.SESSION_TTL_MS);

    await withUser(this.prisma, { userId }, async (tx) => {
      await tx.session.create({
        data: {
          id: tokenHash,
          userId,
          expiresAt,
          userAgent: metadata?.userAgent,
          ip: metadata?.ip,
        },
      });
    });

    return { token, expiresAt };
  }

  async findSession(rawToken: string): Promise<ActiveSession | null> {
    if (!rawToken || rawToken.trim() === '') {
      return null;
    }

    const tokenHash = this.hashToken(rawToken);

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        user_id: string;
        expires_at: Date;
        last_seen_at: Date;
        user_agent: string | null;
        ip: string | null;
      }>
    >`
      SELECT * FROM auth_find_session(${tokenHash});
    `;

    if (!rows || rows.length === 0) {
      return null;
    }

    const row = rows[0]!;
    return {
      id: row.id,
      userId: row.user_id,
      expiresAt: new Date(row.expires_at),
      lastSeenAt: new Date(row.last_seen_at),
      userAgent: row.user_agent,
      ip: row.ip,
    };
  }

  /**
   * Slides the session expiry in Postgres when the remaining lifetime drops
   * below SLIDE_THRESHOLD_MS and the last touch was more than TOUCH_THROTTLE_MS
   * ago.
   *
   * Returns `true` if the session was actually slid so the caller can re-issue
   * the browser cookie with the refreshed Max-Age, preventing the cookie from
   * expiring before the server-side session does.
   */
  async touchSessionIfNeeded(session: ActiveSession): Promise<boolean> {
    const now = Date.now();
    const lastSeenTime = session.lastSeenAt.getTime();
    const remainingTime = session.expiresAt.getTime() - now;

    // Slide expiry if below threshold and last seen > 5 minutes ago
    if (
      remainingTime < SessionService.SLIDE_THRESHOLD_MS &&
      now - lastSeenTime > SessionService.TOUCH_THROTTLE_MS
    ) {
      const newExpiresAt = new Date(now + SessionService.SESSION_TTL_MS);
      try {
        await withUser(this.prisma, { userId: session.userId }, async (tx) => {
          await tx.session.update({
            where: { id: session.id },
            data: {
              expiresAt: newExpiresAt,
              lastSeenAt: new Date(now),
            },
          });
        });
        return true; // session was slid; caller should re-issue cookie
      } catch (err) {
        this.logger.warn(`Failed to slide session expiry for ${session.id}: ${err}`);
      }
    }
    return false;
  }

  async deleteSession(rawToken: string, userId: string): Promise<void> {
    const tokenHash = this.hashToken(rawToken);
    try {
      await withUser(this.prisma, { userId }, async (tx) => {
        await tx.session.deleteMany({
          where: { id: tokenHash, userId },
        });
      });
    } catch (err) {
      this.logger.warn(`Failed to delete session ${tokenHash}: ${err}`);
    }
  }

  setSessionCookie(res: Response, token: string): void {
    const env = getEnv();
    res.cookie(SessionService.COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
      maxAge: SessionService.SESSION_TTL_MS,
    });
  }

  clearSessionCookie(res: Response): void {
    const env = getEnv();
    res.clearCookie(SessionService.COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
    });
  }
}
