import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { SessionService, ActiveSession } from '../session.service';
import { PrismaService } from '../../prisma/prisma.service';
import { withUser } from '../../prisma/context';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
  session: ActiveSession;
  sessionToken: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly sessionService: SessionService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.[SessionService.COOKIE_NAME] as string | undefined;

    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.sessionService.findSession(token);
    if (!session) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    // Slide session if near expiry
    await this.sessionService.touchSessionIfNeeded(session);

    // Fetch user details under withUser context
    const user = await withUser(
      this.prisma,
      { userId: session.userId },
      async (tx) => {
        return tx.user.findUnique({
          where: { id: session.userId },
        });
      },
    );

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    request.user = {
      id: user.id,
      email: user.email,
      name: user.name,
    };
    request.session = session;
    request.sessionToken = token;

    return true;
  }
}
