import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { RateLimitService } from '../../common/services/rate-limit.service';

@Injectable()
export class RegisterRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimitService: RateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';

    await this.rateLimitService.checkRateLimit({
      key: `register:ip:${ip}`,
      limit: 5,
      windowSeconds: 60,
      message: 'Too many registration attempts. Please try again later.',
    });

    return true;
  }
}

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimitService: RateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const email = req.body?.email ? String(req.body.email).toLowerCase().trim() : null;

    // 1. Rate limit per IP (e.g., 10 attempts per minute)
    await this.rateLimitService.checkRateLimit({
      key: `login:ip:${ip}`,
      limit: 10,
      windowSeconds: 60,
      message: 'Too many login attempts from this IP. Please try again later.',
    });

    // 2. Rate limit per email (e.g., 5 attempts per minute)
    if (email) {
      await this.rateLimitService.checkRateLimit({
        key: `login:email:${email}`,
        limit: 5,
        windowSeconds: 60,
        message: 'Too many login attempts for this account. Please try again later.',
      });
    }

    return true;
  }
}
